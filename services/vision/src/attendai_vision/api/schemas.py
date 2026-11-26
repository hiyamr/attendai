from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class _Body(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class PairBody(_Body):
    code: str = Field(min_length=4, max_length=32)
    deviceName: str = Field(min_length=1, max_length=80)
    adminPassphrase: str = Field(min_length=10, max_length=256)


class UnlockBody(_Body):
    # Only needed to open recovery on a revoked device.
    adminPassphrase: str | None = Field(default=None, min_length=1, max_length=256)


class GrantBody(_Body):
    grant: str = Field(min_length=1, max_length=8192)


class ElevateBody(_Body):
    staffCode: str = Field(min_length=1, max_length=32)
    passphrase: str = Field(max_length=256)


class FaceStartBody(_Body):
    studentCode: str = Field(min_length=1, max_length=64)


class PinCheckinBody(_Body):
    studentCode: str = Field(min_length=1, max_length=64)
    pin: str = Field(min_length=1, max_length=64)


class ManualCheckinBody(_Body):
    studentId: str = Field(min_length=1, max_length=128)


class EnrolStartBody(_Body):
    studentId: str = Field(min_length=1, max_length=128)


class CameraBody(_Body):
    index: int = Field(ge=0, le=9)


class RecoveryBody(_Body):
    recoveryCode: str = Field(min_length=4, max_length=128)


def ok(data: Any) -> dict[str, Any]:
    return {"data": data}
