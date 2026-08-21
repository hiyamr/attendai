import hashlib
import json
from pathlib import Path

import httpx
import pytest
import respx

from attendai_vision.errors import ModelError
from attendai_vision.model_files import (
    MANIFEST_PATH,
    check_file,
    download,
    load_manifest,
    verify_models,
)

BLOB = b"not really an onnx model" * 10


def write_manifest(path: Path, **overrides: object) -> Path:
    entry = {
        "id": "yunet-2023mar",
        "role": "detector",
        "file": "det.onnx",
        "url": "https://models.example/det.onnx",
        "sha256": hashlib.sha256(BLOB).hexdigest(),
        "size": len(BLOB),
        "licence": "MIT",
        "source": "https://example/src",
    }
    entry.update(overrides)
    other = dict(
        entry,
        id="sface-2021dec",
        role="recogniser",
        file="rec.onnx",
        url="https://models.example/rec.onnx",
    )
    path.write_text(json.dumps({"models": [entry, other]}), encoding="utf-8")
    return path


def test_committed_manifest_is_valid() -> None:
    specs = load_manifest(MANIFEST_PATH)
    assert specs["detector"].file == "face_detection_yunet_2023mar.onnx"
    assert specs["detector"].licence == "MIT"
    assert specs["recogniser"].file == "face_recognition_sface_2021dec.onnx"
    assert specs["recogniser"].licence == "Apache-2.0"
    for spec in specs.values():
        assert spec.url.startswith("https://github.com/opencv/opencv_zoo/")
        assert len(spec.sha256) == 64


@pytest.mark.parametrize(
    ("override", "message"),
    [
        ({"sha256": "abc"}, "invalid sha256"),
        ({"url": "http://insecure.example/det.onnx"}, "https"),
        ({"file": "../escape.onnx"}, "path"),
    ],
)
def test_manifest_rejects_bad_entries(
    tmp_path: Path, override: dict[str, str], message: str
) -> None:
    with pytest.raises(ModelError, match=message):
        load_manifest(write_manifest(tmp_path / "m.json", **override))


def test_manifest_requires_both_roles(tmp_path: Path) -> None:
    path = tmp_path / "m.json"
    path.write_text(json.dumps({"models": []}), encoding="utf-8")
    with pytest.raises(ModelError, match="detector"):
        load_manifest(path)


@respx.mock
def test_download_verifies_hash(tmp_path: Path) -> None:
    spec = load_manifest(write_manifest(tmp_path / "m.json"))["detector"]
    respx.get(spec.url).mock(return_value=httpx.Response(200, content=BLOB))
    target = download(spec, tmp_path / "models")
    assert target.read_bytes() == BLOB
    assert check_file(spec, tmp_path / "models") is None


@respx.mock
def test_download_refuses_hash_mismatch(tmp_path: Path) -> None:
    spec = load_manifest(write_manifest(tmp_path / "m.json"))["detector"]
    tampered = BLOB[:-1] + b"X"
    respx.get(spec.url).mock(return_value=httpx.Response(200, content=tampered))
    with pytest.raises(ModelError, match="does not match"):
        download(spec, tmp_path / "models")
    assert not (tmp_path / "models" / spec.file).exists()
    assert not list((tmp_path / "models").glob("*.part"))


@respx.mock
def test_download_refuses_oversized_file(tmp_path: Path) -> None:
    spec = load_manifest(write_manifest(tmp_path / "m.json"))["detector"]
    respx.get(spec.url).mock(return_value=httpx.Response(200, content=BLOB + b"extra"))
    with pytest.raises(ModelError):
        download(spec, tmp_path / "models")


def test_verify_detects_missing_and_tampered_files(tmp_path: Path) -> None:
    manifest = write_manifest(tmp_path / "m.json")
    models = tmp_path / "models"
    models.mkdir()
    with pytest.raises(ModelError, match="missing"):
        verify_models(models, manifest)
    (models / "det.onnx").write_bytes(BLOB)
    (models / "rec.onnx").write_bytes(BLOB[:-1] + b"Y")
    with pytest.raises(ModelError, match="sha256 mismatch"):
        verify_models(models, manifest)
    (models / "rec.onnx").write_bytes(BLOB)
    assert set(verify_models(models, manifest)) == {"detector", "recogniser"}
