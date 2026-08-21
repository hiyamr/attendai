from typing import Any


class ApiError(Exception):
    """An error that maps directly to the local API error envelope."""

    def __init__(
        self, status: int, code: str, message: str, details: dict[str, Any] | None = None
    ) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details

    def envelope(self) -> dict[str, Any]:
        error: dict[str, Any] = {"code": self.code, "message": self.message}
        if self.details is not None:
            error["details"] = self.details
        return {"error": error}


class KeyringUnavailableError(RuntimeError):
    pass


class ModelError(RuntimeError):
    pass


def unauthorized(message: str = "A valid local token is required.") -> ApiError:
    return ApiError(401, "unauthorized", message)


def forbidden_scope() -> ApiError:
    return ApiError(403, "forbidden_scope", "This action needs a different staff permission.")


def models_unavailable() -> ApiError:
    return ApiError(
        503,
        "models_unavailable",
        "Face models are not installed. Run 'attendai-vision models download'.",
    )


def keyring_unavailable() -> ApiError:
    return ApiError(
        503,
        "keyring_unavailable",
        "Secure storage is unavailable, so biometric data cannot be used.",
    )
