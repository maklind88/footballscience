"""Short, manually anchored tracks from a bounded sequence of browser video frames."""
import json
import math
import struct
import sys

import cv2
import numpy as np

from analyze import MIN_JOINT_SCORE, load_model

cv2.setNumThreads(2)


def frame_index(stream, duration):
    frames = []
    while header := stream.read(8):
        ms, size = struct.unpack(">II", header)
        if (ms >= duration or (frames and ms <= frames[-1][0]) or
                not 1 <= size <= 2 * 1024 * 1024 or len(frames) >= 242):
            raise ValueError("Invalid selected frame")
        frames.append((ms, stream.tell(), size))
        stream.seek(size, 1)
    if not frames or frames[0][0] > 125 or duration - frames[-1][0] > 125:
        raise ValueError("Incomplete selection")
    return frames


def read_frame(stream, item):
    _, offset, size = item
    stream.seek(offset)
    encoded = stream.read(size)
    if len(encoded) != size or not encoded.startswith(b"\xff\xd8") or not encoded.endswith(b"\xff\xd9"):
        raise ValueError("Invalid JPEG")
    frame = cv2.imdecode(np.frombuffer(encoded, np.uint8), cv2.IMREAD_COLOR | cv2.IMREAD_IGNORE_ORIENTATION)
    if frame is None or max(frame.shape[:2]) > 1280:
        raise ValueError("Invalid image dimensions")
    return frame


def move(previous, current, box, reference):
    """Forward/backward flow, corroborated by the original appearance. Stop on loss."""
    x, y, w, h = box
    patch = previous[y:y+h, x:x+w]
    corners = cv2.goodFeaturesToTrack(patch, 36, .012, 2)
    if corners is None or len(corners) < 3:
        return None
    corners += np.float32([x, y])
    opts = dict(winSize=(15, 15), maxLevel=3)
    new, ok, _ = cv2.calcOpticalFlowPyrLK(previous, current, corners, None, **opts)
    back, reverse, _ = cv2.calcOpticalFlowPyrLK(current, previous, new, None, **opts)
    good = (ok[:, 0] & reverse[:, 0]).astype(bool) & (np.linalg.norm((back-corners)[:, 0], axis=1) < 1.6)
    shifts = (new-corners)[good, 0]
    if len(shifts) < 3:
        return None
    delta = np.median(shifts, axis=0)
    consensus = np.linalg.norm(shifts-delta, axis=1) < max(2.5, .1*h)
    support = int(consensus.sum()) / len(corners)
    if support < .35 or consensus.sum() < 3 or np.linalg.norm(delta) > 1.25*h:
        return None
    u, v = np.rint([x, y] + np.median(shifts[consensus], axis=0)).astype(int)
    if u < 0 or v < 0 or u+w > current.shape[1] or v+h > current.shape[0]:
        return None
    sample = current[v:v+h, u:u+w]
    similarity = cv2.matchTemplate(sample, reference, cv2.TM_CCOEFF_NORMED)[0, 0]
    recent = cv2.matchTemplate(sample, patch, cv2.TM_CCOEFF_NORMED)[0, 0]
    if similarity < .18 or recent < .4:
        return None
    return (int(u), int(v), w, h), float((support + similarity) / 2)


def observation(model, image, box, index, time, confidence):
    height, width = image.shape[:2]
    x, y, w, h = box
    joints, scores = [], []
    if h >= 28 and w >= 8:
        for joint, (px, py), score in model.estimate(image, [x, y, x+w, y+h]):
            if ((joint == 0 or joint >= 11) and score >= MIN_JOINT_SCORE
                    and x <= px <= x+w and y <= py <= y+h):
                joints.append([joint, round(float(px/width), 6), round(float(py/height), 6)])
                scores.append(float(score))
    if len(joints) < 3:
        return None
    foot = [p for p in joints if p[0] in (27, 28)]
    return dict(frameIndex=index, atMs=time, x=(x+w/2)/width, y=(y+h/2)/height,
                width=w/width, height=h/height, confidence=min(1., sum(scores)/len(scores)),
                identityConfidence=confidence, joints=joints,
                groundX=sum(p[1] for p in foot)/len(foot) if foot else (x+w/2)/width,
                groundY=max(p[2] for p in foot) if foot else (y+h)/height)


def torso(image, point):
    """Use measured shoulders and hips, not the edges of a hand-drawn box."""
    if not point:
        return None
    height, width = image.shape[:2]
    joints = {i: np.array([x*width, y*height]) for i, x, y in point["joints"]}
    shoulders = [joints[i] for i in (11, 12) if i in joints]
    hips = [joints[i] for i in (23, 24) if i in joints]
    if not shoulders or not hips:
        return None
    a, b = np.mean(shoulders, axis=0), np.mean(hips, axis=0)
    size = np.linalg.norm(a-b)
    if size < 6 or size > 120 or b[1]-a[1] < .5*size:
        return None
    center = (a+b)*.5
    x, y = np.rint(center).astype(int)
    radius = max(3, round(size*.45))
    patch = image[y-radius:y+radius, x-radius:x+radius]
    if patch.shape[:2] != (2*radius, 2*radius):
        return None
    return center, size, patch.reshape(-1, 3).astype(np.float32)


def same_colours(pixels, original):
    # An arm or shirt number may cover the centre of a small crop. Require
    # evidence for the original fabric in the surrounding torso as well.
    delta = pixels-original
    distance = np.linalg.norm(delta, axis=1)+.6*np.linalg.norm(np.diff(delta, axis=1), axis=1)
    return np.mean(distance < 110) >= .18


def around(image, center, unit, w, h, shift=0):
    height, width = image.shape[:2]
    x, y = center
    left, top = max(0, round(x-unit*w/2)), max(0, round(y+unit*(shift-h/2)))
    right, bottom = min(width, round(x+unit*w/2)), min(height, round(y+unit*(shift+h/2)))
    return left, top, right-left, bottom-top


def check_pose(model, image, candidate, unit, original, index, when, confidence):
    # Side-on sprints can hide a shoulder at one crop scale. Retry the
    # same candidate, never a different player or an invented skeleton.
    for width, height in ((2.45, 4.8), (2.05, 4.05)):
        box = around(image, candidate, unit, width, height, .65)
        point = observation(model, image, box, index, when, confidence)
        pose = torso(image, point)
        # Turning can move the best match from the chest to a shirt number.
        # Keep the horizontal gate tighter to avoid stepping onto a neighbour.
        if (pose is not None and np.linalg.norm((pose[0]-candidate)/[.58, .9]) <= unit
                and .62*unit < pose[1] < 1.55*unit and same_colours(pose[2], original)):
            return point, pose
    return None


def appearance(pixels):
    # Keep shirt colour stable as a player turns or passes a painted line.
    channels = cv2.cvtColor(pixels, cv2.COLOR_BGR2YCrCb).astype(np.float32)
    channels[:, :, 0] *= .28
    return channels


def follow_body(model, stream, frames, indices, first, anchor, time):
    """Follow a single marked torso. Keep the initial colours as an independent veto."""
    previous = first
    center, unit, original = anchor
    original = np.median(original, axis=0)
    velocity = np.zeros(2)
    misses = 0
    for i in indices:
        image = read_frame(stream, frames[i])
        if image.shape != first.shape:
            raise ValueError("Frame size changed")
        dt = abs(frames[i][0]-frames[i-indices.step][0])
        if dt > 180:
            break
        x, y, w, h = around(previous, center, unit, 1.45, 1.7)
        patch = previous[y:y+h, x:x+w]
        prediction = center+velocity*(misses+1)
        left, top, sw, sh = around(image, prediction, unit, 5+misses, 4+misses)
        if sw < w or sh < h:
            break
        scores = cv2.matchTemplate(appearance(image[top:top+sh, left:left+sw]), appearance(patch), cv2.TM_CCOEFF_NORMED)
        yy, xx = np.indices(scores.shape)
        distance = np.hypot(xx+left-x+center[0]-prediction[0], yy+top-y+center[1]-prediction[1])/unit
        rank = scores-.13*distance
        v, u = np.unravel_index(rank.argmax(), rank.shape)
        confidence = min(1., float(scores[v,u]))
        other = rank[np.hypot(xx-u, yy-v) > unit*.85]
        clear = not other.size or rank[v,u]-other.max() > .075
        candidate = center+[u+left-x, v+top-y]
        result = None
        if clear and confidence >= .42+misses*.07:
            result = check_pose(model, image, candidate, unit, original, i, time(i), confidence)
        if result is None:
            misses += 1
            if misses > 2:
                break
            continue
        point, pose = result
        velocity = .4*velocity+.6*(pose[0]-center)/(misses+1)
        center, unit, previous = pose[0], .82*unit+.18*pose[1], image
        misses = 0
        yield point


def analyze_selection(model, stream, config):
    span = config["duration"]
    frames = frame_index(stream, span)
    selected = min(range(len(frames)), key=lambda i: abs(frames[i][0]-config["anchor"]))
    if abs(frames[selected][0]-config["anchor"]) > 1:
        raise ValueError("Missing marked image")
    first = read_frame(stream, frames[selected])
    gray = cv2.cvtColor(first, cv2.COLOR_BGR2GRAY)
    height, width = gray.shape
    boxes, refs = [], []
    for item in config["boxes"]:
        x, y = math.floor(item["left"]*width), math.floor(item["top"]*height)
        w, h = min(width-x, round(item["width"]*width)), min(height-y, round(item["height"]*height))
        if min(w, h) < 4:
            raise ValueError("Target too small")
        boxes.append((x, y, w, h))
        refs.append(gray[y:y+h, x:x+w].copy())
    def time(i):
        return config["start"] + round(frames[i][0]*config["matchSpan"]/span)
    results = [[observation(model, first, box, selected, time(selected), 1.)] for box in boxes]
    anchor = torso(first, results[0][0]) if len(boxes) == 1 else None
    for direction in (1, -1):
        if anchor is not None:
            indices = range(selected+direction, len(frames) if direction > 0 else -1, direction)
            results[0].extend(follow_body(model, stream, frames, indices, first, anchor, time))
            continue
        previous, active = gray, boxes.copy()
        for i in range(selected+direction, len(frames) if direction > 0 else -1, direction):
            if not any(active) or abs(frames[i][0]-frames[i-direction][0]) > 170:
                break
            frame = read_frame(stream, frames[i])
            current = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            if current.shape != gray.shape:
                raise ValueError("Frame size changed")
            for j, box in enumerate(active):
                moved = move(previous, current, box, refs[j]) if box else None
                if not moved:
                    active[j] = None
                    continue
                active[j], confidence = moved
                results[j].append(observation(model, frame, active[j], i, time(i), confidence))
            previous = current
    return [sorted((p for p in track if p), key=lambda p: p["atMs"]) for track in results]


if __name__ == "__main__":
    with open(sys.argv[2], "rb") as video:
        json.dump(analyze_selection(load_model(sys.argv[1]), video, json.loads(sys.argv[3])), sys.stdout, allow_nan=False)
