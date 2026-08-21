"""Model manifest, download and verification."""

import hashlib
import json
import re
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import httpx

from attendai_vision import PROJECT_ROOT
from attendai_vision.errors import ModelError

MANIFEST_PATH = PROJECT_ROOT / "models" / "manifest.json"
_SHA256 = re.compile(r"^[0-9a-f]{64}$")


@dataclass(frozen=True)
class ModelSpec:
    id: str
    role: str
    file: str
    url: str
    sha256: str
    size: int
    licence: str
    source: str


def load_manifest(path: Path = MANIFEST_PATH) -> dict[str, ModelSpec]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ModelError(f"model manifest unreadable: {path}") from exc
    specs: dict[str, ModelSpec] = {}
    for entry in data.get("models", []):
        try:
            spec = ModelSpec(
                id=str(entry["id"]),
                role=str(entry["role"]),
                file=str(entry["file"]),
                url=str(entry["url"]),
                sha256=str(entry["sha256"]).lower(),
                size=int(entry["size"]),
                licence=str(entry["licence"]),
                source=str(entry["source"]),
            )
        except (KeyError, TypeError, ValueError) as exc:
            raise ModelError("model manifest entry is incomplete") from exc
        if not _SHA256.match(spec.sha256):
            raise ModelError(f"model {spec.id} has an invalid sha256")
        if not spec.url.startswith("https://"):
            raise ModelError(f"model {spec.id} must be downloaded over https")
        if Path(spec.file).name != spec.file:
            raise ModelError(f"model {spec.id} file name must not contain a path")
        specs[spec.role] = spec
    for role in ("detector", "recogniser"):
        if role not in specs:
            raise ModelError(f"model manifest has no {role}")
    return specs


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def check_file(spec: ModelSpec, models_dir: Path) -> str | None:
    """None if the file is present and matches; otherwise a short problem description."""
    path = models_dir / spec.file
    if not path.is_file():
        return "missing"
    if path.stat().st_size != spec.size:
        return "size mismatch"
    if sha256_file(path) != spec.sha256:
        return "sha256 mismatch"
    return None


def download(
    spec: ModelSpec,
    models_dir: Path,
    *,
    client: httpx.Client | None = None,
    progress: Callable[[str], None] | None = None,
) -> Path:
    models_dir.mkdir(parents=True, exist_ok=True)
    target = models_dir / spec.file
    if check_file(spec, models_dir) is None:
        if progress:
            progress(f"{spec.file}: already present and verified")
        return target
    partial = target.with_suffix(target.suffix + ".part")
    digest = hashlib.sha256()
    size = 0
    owns_client = client is None
    http = client or httpx.Client(follow_redirects=True, timeout=httpx.Timeout(30.0, read=120.0))
    try:
        with http.stream("GET", spec.url) as response:
            response.raise_for_status()
            with partial.open("wb") as handle:
                for chunk in response.iter_bytes(1 << 20):
                    size += len(chunk)
                    if size > spec.size:
                        break
                    digest.update(chunk)
                    handle.write(chunk)
    except httpx.HTTPError as exc:
        partial.unlink(missing_ok=True)
        raise ModelError(f"{spec.file}: download failed ({type(exc).__name__})") from exc
    finally:
        if owns_client:
            http.close()
    if size != spec.size or digest.hexdigest() != spec.sha256:
        partial.unlink(missing_ok=True)
        raise ModelError(f"{spec.file}: downloaded file does not match the manifest hash; refused")
    partial.replace(target)
    if progress:
        progress(f"{spec.file}: downloaded and verified ({size} bytes)")
    return target


def verify_models(models_dir: Path, manifest: Path = MANIFEST_PATH) -> dict[str, ModelSpec]:
    specs = load_manifest(manifest)
    problems = {
        spec.file: problem
        for spec in specs.values()
        if (problem := check_file(spec, models_dir)) is not None
    }
    if problems:
        details = ", ".join(f"{name}: {problem}" for name, problem in problems.items())
        raise ModelError(f"model files are not ready ({details})")
    return specs
