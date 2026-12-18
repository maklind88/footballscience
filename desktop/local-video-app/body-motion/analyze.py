"""Read the selected player's SAM observations; emit only supported 2D joints."""
import hashlib
import json
import sys
from pathlib import Path

from body_model import CropBodyModel, cv2

MODEL_SHA256 = '5c0a4bf67953e6d2ac43ce15e77dc9d5d354ae18430a47d2c5963a7bc5683e3c'
MIN_JOINT_SCORE = 0.5


def analyze(model, tracks, frames_dir):
    result = []
    for segment in tracks['segments']:
        for point in segment['points']:
            if point.get('occluded') or point.get('confidence', 0) < .5 or point.get('identityConfidence', 0) < .35:
                continue
            frame = cv2.imread(str(frames_dir / f"{int(point['frameIndex']):06d}.jpg"))
            if frame is None:
                continue
            height, width = frame.shape[:2]
            half_w, half_h = point['width'] / 2, point['height'] / 2
            if half_h * height * 2 < 28 or half_w * width * 2 < 8:
                continue
            x, y = point['x'], point['y']
            left, top = max(0, x - half_w), max(0, y - half_h)
            right, bottom = min(1, x + half_w), min(1, y + half_h)
            joints = []
            for joint, (px, py), score in model.estimate(frame, [left * width, top * height, right * width, bottom * height]):
                nx, ny = px / width, py / height
                if (joint == 0 or joint >= 11) and score >= MIN_JOINT_SCORE and left <= nx <= right and top <= ny <= bottom:
                    joints.append([joint, round(float(nx), 6), round(float(ny), 6)])
            if len(joints) >= 3:
                result.append({'atMs': point['atMs'], 'joints': joints})
    return result


def load_model(path):
    with open(path, 'rb') as model_stream:
        if hashlib.file_digest(model_stream, 'sha256').hexdigest() != MODEL_SHA256:
            raise ValueError('The approved Body17 model is required')
    return CropBodyModel(path)


if __name__ == '__main__':
    model = load_model(sys.argv[1])
    if len(sys.argv) > 2:
        with open(sys.argv[2], encoding='utf-8') as track:
            json.dump(analyze(model, json.load(track), Path(sys.argv[3])), sys.stdout, allow_nan=False)
