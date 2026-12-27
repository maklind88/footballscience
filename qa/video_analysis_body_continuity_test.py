"""Regression checks for the single-player Body Motion worker, without model weights."""
import io
import struct
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "desktop/local-video-app/body-motion"))
import selection


class ShirtModel:
    """Report measured shoulders and hips only when the crop contains a shirt."""
    def estimate(self, image, box):
        x, y, right, bottom = box
        crop = image[y:bottom, x:right]
        rows, cols = np.where(np.maximum(crop[:, :, 0], crop[:, :, 2]) > 160)
        if not len(rows):
            return
        cx, cy = x + np.median(cols), y + np.median(rows)
        for joint, dx, dy in ((11, -4, -6), (12, 4, -6), (23, -4, 6), (24, 4, 6)):
            yield joint, (cx + dx, cy + dy), .95


def track(count, anchor=0, hidden=(), changed=(), gap=None, players=1):
    stream = io.BytesIO()
    times = []
    for i in range(count):
        times.append(i * 125 + (70 if gap is not None and i >= gap else 0))
        image = np.full((160, 240, 3), (30, 120, 30), dtype=np.uint8)
        x = 100 + 2 * (i - anchor)
        if i not in hidden:
            colour = (20, 25, 230) if i in changed else (230, 25, 20)
            cv2.rectangle(image, (x-6, 72), (x+6, 88), colour, -1)
        ok, data = cv2.imencode(".jpg", image)
        assert ok
        stream.write(struct.pack(">II", times[-1], len(data)))
        stream.write(data)
    stream.seek(0)
    duration = times[-1] + 125
    box = dict(left=80/240, top=50/160, width=40/240, height=64/160)
    config = dict(duration=duration, start=1000, matchSpan=duration, anchor=times[anchor], boxes=[box]*players)
    return selection.analyze_selection(ShirtModel(), stream, config)


class BodyContinuityTests(unittest.TestCase):
    def test_middle_anchor_tracks_in_both_directions_beyond_two_seconds(self):
        points, = track(41, anchor=20)
        self.assertEqual([p["atMs"] for p in points], [1000 + i * 125 for i in range(41)])
        for p in points:
            expected = 100 + 2 * (p["frameIndex"] - 20)
            self.assertAlmostEqual(p["joints"][0][1] * 240, expected - 4, delta=1)

    def test_short_occlusion_has_no_invented_joints_and_can_resume(self):
        points, = track(10, hidden=(4, 5))
        self.assertEqual([p["frameIndex"] for p in points], [0, 1, 2, 3, 6, 7, 8, 9])

    def test_stop_after_loss_colour_change_or_time_discontinuity(self):
        for options in (dict(hidden=(4, 5, 6)), dict(changed=(4, 5, 6)), dict(gap=4)):
            with self.subTest(options=options):
                points, = track(10, **options)
                self.assertEqual([p["frameIndex"] for p in points], [0, 1, 2, 3])

    def test_two_players_keep_existing_pair_tracker(self):
        with patch.object(selection, "move", return_value=None) as move:
            pair = track(5, players=2)
        self.assertEqual(move.call_count, 2)
        self.assertEqual([len(track) for track in pair], [1, 1])


if __name__ == "__main__":
    unittest.main()
