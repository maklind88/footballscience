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
    for direction in (1, -1):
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
