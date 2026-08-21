import argparse
import json
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import TYPE_CHECKING

from pydantic import ValidationError

from attendai_vision import __version__
from attendai_vision.config import Settings
from attendai_vision.errors import KeyringUnavailableError, ModelError
from attendai_vision.log import configure_logging

if TYPE_CHECKING:
    from fastapi import FastAPI

EXIT_CONFIG = 2
EXIT_KEYRING = 3
EXIT_MODELS = 4


def _settings() -> Settings:
    try:
        return Settings()
    except ValidationError as exc:
        messages = "; ".join(str(e["msg"]).removeprefix("Value error, ") for e in exc.errors())
        print(f"Configuration error: {messages}", file=sys.stderr)
        raise SystemExit(EXIT_CONFIG) from exc


def cmd_serve(args: argparse.Namespace) -> int:
    import uvicorn

    settings = _settings()
    configure_logging(settings.log_level)
    if args.reload:
        uvicorn.run(
            "attendai_vision.cli:reload_app",
            factory=True,
            host=settings.host,
            port=settings.port,
            reload=True,
            reload_dirs=[str(_src_dir())],
            access_log=False,
            log_config=None,
        )
        return 0
    try:
        app = _build_app(settings)
    except KeyringUnavailableError as exc:
        print(f"AttendAI Vision cannot start: {exc}", file=sys.stderr)
        return EXIT_KEYRING
    uvicorn.run(app, host=settings.host, port=settings.port, access_log=False, log_config=None)
    return 0


def _src_dir() -> Path:
    return Path(__file__).resolve().parent


def _build_app(settings: Settings) -> "FastAPI":
    from attendai_vision.api.app import create_app
    from attendai_vision.runtime import build_runtime

    return create_app(build_runtime(settings))


def reload_app() -> "FastAPI":
    """Factory used by ``serve --reload`` in the reloader's worker process."""
    settings = _settings()
    configure_logging(settings.log_level)
    try:
        return _build_app(settings)
    except KeyringUnavailableError as exc:
        print(f"AttendAI Vision cannot start: {exc}", file=sys.stderr)
        raise SystemExit(EXIT_KEYRING) from exc


def cmd_models_download(_args: argparse.Namespace) -> int:
    from attendai_vision.model_files import download, load_manifest

    settings = _settings()
    try:
        for spec in load_manifest().values():
            download(spec, settings.models_dir, progress=print)
    except ModelError as exc:
        print(f"Model download failed: {exc}", file=sys.stderr)
        return EXIT_MODELS
    return 0


def cmd_models_verify(_args: argparse.Namespace) -> int:
    import cv2
    import numpy as np

    from attendai_vision.detection.yunet import YuNetDetector
    from attendai_vision.model_files import verify_models
    from attendai_vision.recognition.sface import SFaceProvider

    settings = _settings()
    try:
        specs = verify_models(settings.models_dir)
        detector = YuNetDetector(settings.models_dir / specs["detector"].file)
        detector.detect(np.zeros((240, 320, 3), dtype=np.uint8))
        recogniser = cv2.FaceRecognizerSF.create(
            str(settings.models_dir / specs["recogniser"].file), ""
        )
        feature = recogniser.feature(np.zeros((112, 112, 3), dtype=np.uint8))
        SFaceProvider(settings.models_dir / specs["recogniser"].file)
    except (ModelError, cv2.error) as exc:
        print(f"Model verification failed: {exc}", file=sys.stderr)
        return EXIT_MODELS
    for spec in specs.values():
        print(f"{spec.id}: ok ({spec.file}, sha256 {spec.sha256[:12]}..., {spec.licence})")
    print(f"OpenCV {cv2.__version__}: both models loaded; feature length {feature.size}")
    return 0


def cmd_status(_args: argparse.Namespace) -> int:
    from sqlalchemy import func, select

    from attendai_vision.model_files import verify_models
    from attendai_vision.security.keystore import KeyringSecretStore
    from attendai_vision.services.device import DeviceStore
    from attendai_vision.storage.db import Database
    from attendai_vision.storage.models import AttendanceEvent

    settings = _settings()
    store = KeyringSecretStore("")
    try:
        store.check()
        keyring_ok, keyring_error = True, None
    except KeyringUnavailableError as exc:
        keyring_ok, keyring_error = False, str(exc)
    try:
        verify_models(settings.models_dir)
        models_ok, models_error = True, None
    except ModelError as exc:
        models_ok, models_error = False, str(exc)
    db = Database(settings.database_path)
    try:
        info = DeviceStore(db).load()
        with db.session() as s:
            counts = dict(
                s.execute(
                    select(AttendanceEvent.status, func.count()).group_by(AttendanceEvent.status)
                ).all()
            )
    finally:
        db.dispose()
    print(
        json.dumps(
            {
                "version": __version__,
                "dataDir": str(settings.data_dir),
                "paired": info.paired,
                "revoked": info.revoked,
                "deviceId": info.device_id,
                "organizationName": info.organization_name,
                "lastSyncAt": info.last_sync_at.isoformat() if info.last_sync_at else None,
                "events": {k: int(v) for k, v in counts.items()},
                "keyring": {
                    "available": keyring_ok,
                    "backend": store.backend_name,
                    "error": keyring_error,
                },
                "models": {"ready": models_ok, "error": models_error},
                "cameraIndex": info.camera_index,
            },
            indent=2,
        )
    )
    return 0


def cmd_cameras(_args: argparse.Namespace) -> int:
    import os

    from attendai_vision.camera.manager import discover_cameras
    from attendai_vision.camera.opencv import OpenCVCamera, windows_camera_names

    names = windows_camera_names() if os.name == "nt" else None
    cameras = discover_cameras(lambda i: OpenCVCamera(i), names=names)
    print(json.dumps({"cameras": [c.__dict__ for c in cameras]}, indent=2))
    return 0


def cmd_reset_device(args: argparse.Namespace) -> int:
    from sqlalchemy import func, select

    from attendai_vision.security.keystore import DATA_KEY, DEVICE_CREDENTIAL, KeyringSecretStore
    from attendai_vision.services.device import DeviceStore
    from attendai_vision.storage.db import Database
    from attendai_vision.storage.models import AttendanceEvent

    if not args.yes:
        print(
            "This permanently deletes this device's pairing, roster, biometric templates and "
            "encryption key. Re-run with --yes to confirm.",
            file=sys.stderr,
        )
        return EXIT_CONFIG
    settings = _settings()
    db = Database(settings.database_path)
    try:
        install_id = DeviceStore(db).load().install_id
        with db.session() as s:
            unsent = int(
                s.scalar(
                    select(func.count())
                    .select_from(AttendanceEvent)
                    .where(AttendanceEvent.status.in_(("pending", "quarantined")))
                )
                or 0
            )
    finally:
        db.dispose()
    if unsent and not args.discard_unsent_events:
        print(
            f"{unsent} attendance events have not reached the server. Sync or recover them "
            "first, or add --discard-unsent-events to delete them as well.",
            file=sys.stderr,
        )
        return EXIT_CONFIG
    store = KeyringSecretStore(install_id)
    try:
        store.check()
        store.delete(DEVICE_CREDENTIAL)
        store.delete(DATA_KEY)
    except KeyringUnavailableError as exc:
        print(f"Could not clear the OS credential store: {exc}", file=sys.stderr)
        return EXIT_KEYRING
    for suffix in ("", "-wal", "-shm"):
        path = settings.database_path.with_name(settings.database_path.name + suffix)
        path.unlink(missing_ok=True)
    print("Device reset. Start the service and pair it again.")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="attendai-vision", description="AttendAI Vision service")
    parser.add_argument("--version", action="version", version=__version__)
    sub = parser.add_subparsers(dest="command", required=True)

    serve = sub.add_parser("serve", help="run the local API")
    serve.add_argument(
        "--reload", action="store_true", help="restart on code changes (development)"
    )
    serve.set_defaults(func=cmd_serve)

    models = sub.add_parser("models", help="manage face models")
    models_sub = models.add_subparsers(dest="models_command", required=True)
    models_sub.add_parser("download", help="download and verify models").set_defaults(
        func=cmd_models_download
    )
    models_sub.add_parser("verify", help="check model hashes and load them").set_defaults(
        func=cmd_models_verify
    )

    sub.add_parser("status", help="print local device status").set_defaults(func=cmd_status)
    sub.add_parser("cameras", help="list cameras that can be opened").set_defaults(func=cmd_cameras)

    reset = sub.add_parser("reset-device", help="delete pairing, roster, templates and keys")
    reset.add_argument("--yes", action="store_true", help="confirm the reset")
    reset.add_argument(
        "--discard-unsent-events",
        action="store_true",
        help="also delete attendance events that never reached the server",
    )
    reset.set_defaults(func=cmd_reset_device)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    result: int = args.func(args)
    return result


if __name__ == "__main__":
    raise SystemExit(main())
