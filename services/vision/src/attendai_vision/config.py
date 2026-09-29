import ipaddress
import os
import sys
from functools import cached_property
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from attendai_vision import PROJECT_ROOT

FACE_THRESHOLD_FLOOR = 0.363
LOCAL_HOSTNAMES = frozenset({"localhost", "127.0.0.1", "::1", "[::1]"})


def default_data_dir() -> Path:
    """Per-user application data, kept outside the source tree so file watchers ignore it."""
    if sys.platform == "win32":
        base = Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local")
        return base / "AttendAI" / "vision"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "AttendAI" / "vision"
    base = Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share")
    return base / "attendai" / "vision"


def is_loopback_host(host: str) -> bool:
    if host.lower() in LOCAL_HOSTNAMES:
        return True
    try:
        return ipaddress.ip_address(host.strip("[]")).is_loopback
    except ValueError:
        return False


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="ATTENDAI_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    env: Literal["development", "production"] = "development"
    server_url: str = "http://localhost:3001"
    host: str = "127.0.0.1"
    port: int = Field(default=8765, ge=1, le=65535)
    allow_non_loopback: bool = False
    allowed_origins: str = "http://localhost:3001,http://127.0.0.1:3001"
    data_dir: Path = Field(default_factory=default_data_dir)
    models_dir: Path = PROJECT_ROOT / "models"
    camera: str = ""
    camera_idle_seconds: float = Field(default=30.0, gt=0)
    face_threshold: float = Field(default=0.40, ge=FACE_THRESHOLD_FLOOR, le=1.0)
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    @field_validator("server_url")
    @classmethod
    def _strip_trailing_slash(cls, value: str) -> str:
        parts = urlsplit(value)
        if parts.scheme not in {"http", "https"} or not parts.hostname:
            raise ValueError("ATTENDAI_SERVER_URL must be an http(s) URL")
        return value.rstrip("/")

    @field_validator("camera")
    @classmethod
    def _camera_choice(cls, value: str) -> str:
        value = value.strip().lower()
        if value in {"", "synthetic"} or value.isdigit():
            return value
        raise ValueError("ATTENDAI_CAMERA must be empty, a camera index or 'synthetic'")

    @model_validator(mode="after")
    def _security_rules(self) -> "Settings":
        if not self.allow_non_loopback and not is_loopback_host(self.host):
            raise ValueError(
                "ATTENDAI_HOST must be a loopback address; set ATTENDAI_ALLOW_NON_LOOPBACK=1 "
                "only if you understand that the local API will be reachable from the network"
            )
        if self.env == "production":
            parts = urlsplit(self.server_url)
            if parts.scheme != "https" and not is_loopback_host(parts.hostname or ""):
                raise ValueError("ATTENDAI_SERVER_URL must use https in production")
            if self.camera == "synthetic":
                raise ValueError("The synthetic camera is for automated tests only")
        return self

    @cached_property
    def origins(self) -> frozenset[str]:
        return frozenset(
            o.strip().rstrip("/") for o in self.allowed_origins.split(",") if o.strip()
        )

    @cached_property
    def allowed_hosts(self) -> frozenset[str]:
        hosts = {f"127.0.0.1:{self.port}", f"localhost:{self.port}"}
        if not is_loopback_host(self.host):
            hosts.add(f"{self.host}:{self.port}")
        return frozenset(hosts)

    @property
    def database_path(self) -> Path:
        return self.data_dir / "attendai-vision.sqlite"

    @property
    def camera_index_override(self) -> int | None:
        return int(self.camera) if self.camera.isdigit() else None

    @property
    def synthetic_camera(self) -> bool:
        return self.camera == "synthetic"
