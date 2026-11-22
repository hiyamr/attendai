from typing import Any, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator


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
    grant: str | None = Field(default=None, max_length=8192)
    staffCode: str | None = Field(default=None, min_length=1, max_length=32)
    passphrase: str | None = Field(default=None, max_length=256)

    @model_validator(mode="after")
    def _one_form(self) -> Self:
        has_grant = self.grant is not None
        has_any_personal = self.staffCode is not None or self.passphrase is not None
        has_personal = self.staffCode is not None and self.passphrase is not None
        if has_grant == has_any_personal or (has_any_personal and not has_personal):
            raise ValueError("send either a grant or a staffCode and passphrase")
        return self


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
