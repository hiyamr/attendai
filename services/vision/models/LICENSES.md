# Third-party model licences

The face models are not stored in this repository. `attendai-vision models download`
fetches them from the OpenCV Model Zoo and checks each file against the SHA-256 in
`manifest.json`.

## YuNet face detector

- File: `face_detection_yunet_2023mar.onnx`
- Source: https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet
- Licence: MIT, Copyright (c) 2020 Shiqi Yu. Full text in `licenses/yunet-MIT.txt`,
  copied from https://github.com/opencv/opencv_zoo/blob/main/models/face_detection_yunet/LICENSE
- Reference: Wu, Peng and Yu, "YuNet: A tiny millisecond-level face detector",
  Machine Intelligence Research 20(5), 2023.

## SFace face recogniser

- File: `face_recognition_sface_2021dec.onnx`
- Source: https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface
- Licence: Apache License 2.0. Full text in `licenses/sface-Apache-2.0.txt`, copied from
  https://github.com/opencv/opencv_zoo/blob/main/models/face_recognition_sface/LICENSE
- Model contributed to the OpenCV Model Zoo by Yaoyao Zhong; ONNX conversion by
  Chengrui Wang. Reference: Zhong et al., "SFace: Sigmoid-Constrained Hypersphere Loss
  for Robust Face Recognition", https://arxiv.org/abs/2205.12010
