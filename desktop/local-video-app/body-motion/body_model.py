"""RTMPose Body17 image-space estimator extracted from the local scene prototype."""
import cv2
import numpy as np
import onnxruntime as ort
from rtmlib.tools.pose_estimation.pre_processings import bbox_xyxy2cs, top_down_affine
from rtmlib.tools.pose_estimation.post_processings import get_simcc_maximum

BODY_IDS = (0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28)
SIZE = (192, 256)


class CropBodyModel:
    def __init__(self, model_file):
        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        options.inter_op_num_threads = 1
        self.session = ort.InferenceSession(model_file, sess_options=options, providers=['CPUExecutionProvider'])
        model_input = self.session.get_inputs()[0]
        if model_input.shape[1:] != [3, 256, 192]:
            raise ValueError('Unexpected Body17 model input')
        self.input_name = model_input.name

    def estimate(self, frame, xyxy):
        center, scale = bbox_xyxy2cs(np.asarray(xyxy), padding=1.25)
        # Match the verified prototype's Body17 preprocessing.
        crop, scale = top_down_affine(SIZE, scale, center, frame)
        crop = (crop - np.array([123.675, 116.28, 103.53])) / np.array([58.395, 57.12, 57.375])
        tensor = crop.transpose(2, 0, 1)[None].astype(np.float32)
        outputs = self.session.run(None, {self.input_name: tensor})
        if [output.shape for output in outputs] != [(1, 17, 384), (1, 17, 512)] or not all(np.isfinite(o).all() for o in outputs):
            raise ValueError('Unexpected Body17 model output')
        positions, scores = get_simcc_maximum(*outputs)
        points = positions[0] / 2 / SIZE * scale + center - scale / 2
        return zip(BODY_IDS, points, scores[0])
