# Body Motion pilot

Body Motion is an optional, device-local FS Companion capability for one selected player in a clip of up to 30 seconds. It uses the existing SAM 2.1 track for identity and frame timing, then runs the prototype's RTMPose Body17 estimator on supported observations. Uncertain and missing joints remain absent. There is no pitch calibration, 3D, cloud video processing, or write to a tag or playlist.

## Enable on a pilot device

Use an updated FS Companion checkout and an already installed, approved SAM 2.1 provider. Before restarting the normal Companion service, add these settings to its local launch environment:

- `FOOTBALL_SCIENCE_BODY_MOTION_PYTHON`: absolute path to a dedicated Python 3.12 interpreter or virtual environment with the pose dependencies.
- `FOOTBALL_SCIENCE_BODY_MOTION_MODEL`: absolute path to the separately obtained and reviewed `end2end.onnx` from the official [RTMPose-M Body7 SDK export](https://download.openmmlab.com/mmpose/v1/projects/rtmposev1/onnx_sdk/rtmpose-m_simcc-body7_pt-body7_420e-256x192-e48f03d0_20230504.zip). Its SHA-256 must be `5c0a4bf67953e6d2ac43ce15e77dc9d5d354ae18430a47d2c5963a7bc5683e3c`.
- `FOOTBALL_SCIENCE_BODY_MOTION_PYTHONPATH`: optional dedicated dependency directory when the packages are installed separately from the interpreter. Do not point it at a shared or writable project directory.

Tested with NumPy 1.26.4, OpenCV headless 4.11.0.86, ONNX Runtime 1.20.1 (CPU) and RTMLib 0.0.13. The standard Companion FFmpeg path is used. The checkout does not bundle the SDK model or install these packages automatically. Model redistribution and supporting additional device configurations are outside this pilot.

The normal Companion launch command is `node desktop/local-video-app/local-video-server/server.mjs`. Keep the same loopback address, origins, and session policy. An unconfigured Companion does not advertise `body-motion-2d-v1` and will not queue a Body Motion job. Standard video playback and tracking remain available.

Reconnect the original video in FS Player, open a short existing clip and use **Body Motion** to select one player. Playback uses the same video and controls. A result is retained in the current editor session only. Stop/reopen the updated Companion without the Body Motion settings to disable the capability without changing coaching data.
