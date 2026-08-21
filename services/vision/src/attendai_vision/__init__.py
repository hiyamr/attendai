from importlib.metadata import PackageNotFoundError, version
from pathlib import Path

try:
    __version__ = version("attendai-vision")
except PackageNotFoundError:  # pragma: no cover - running from a source tree without install
    __version__ = "0.0.0"

# src/attendai_vision/__init__.py -> services/vision
PROJECT_ROOT = Path(__file__).resolve().parents[2]

DETECTOR_MODEL_ID = "yunet-2023mar"
RECOGNISER_MODEL_ID = "sface-2021dec"
