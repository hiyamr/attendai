"""Payloads received from the central server, validated after signature checks."""

import re
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator


class _Model(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)


class GrantRef(_Model):
    id: str
    issuedAt: AwareDatetime
    expiresAt: AwareDatetime


_UNSAFE_CSS = re.compile(r"url\s*\(|image-set\s*\(|expression\s*\(|javascript:|@import|<|\\", re.I)


class RosterBranding(_Model):
    """Organisation branding for the kiosk. Signed by the server, and checked again here."""

    colour: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    logo: str | None = Field(
        default=None,
        max_length=300_000,
        pattern=r"^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$",
    )
    welcome: str | None = Field(default=None, max_length=120)
    css: str | None = Field(default=None, max_length=20_000)
    appName: str | None = Field(default=None, max_length=40)
    accent: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    sidebar: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    background: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    headingFont: str | None = Field(default=None, pattern=r"^[a-z0-9-]{1,32}$")
    bodyFont: str | None = Field(default=None, pattern=r"^[a-z0-9-]{1,32}$")
    radius: Literal["sharp", "standard", "rounded"] | None = None
    logoDark: str | None = Field(
        default=None,
        max_length=300_000,
        pattern=r"^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$",
    )

    @field_validator("css")
    @classmethod
    def _css_is_cosmetic(cls, value: str | None) -> str | None:
        if value is not None and _UNSAFE_CSS.search(value):
            raise ValueError("kiosk CSS may not load files or contain markup")
        return value


class RosterSettings(_Model):
    faceEnabled: bool = False
    pinEnabled: bool = False
    manualEnabled: bool = False
    livenessEnabled: bool = False
    faceThreshold: float | None = Field(default=None, ge=0.0, le=1.0)
    branding: RosterBranding = Field(default_factory=RosterBranding)


class RosterSessionIn(_Model):
    id: str
    title: str
    groupName: str | None = None
    startsAt: AwareDatetime
    endsAt: AwareDatetime
    windowOpensAt: AwareDatetime
    windowClosesAt: AwareDatetime
    lateAfter: AwareDatetime
    status: Literal["scheduled", "active"]
    expectedStudentIds: list[str]


class PinIn(_Model):
    verifier: str
    version: int


class RosterStudentIn(_Model):
    id: str
    code: str
    displayName: str
    fullName: str
    biometricConsent: bool
    consentChangedAt: AwareDatetime | None = None
    pin: PinIn | None = None
    shareFace: bool = False


class RosterStaffIn(_Model):
    memberId: str
    name: str
    role: Literal["owner", "admin", "tutor"]
    pinVerifier: str | None = None
    staffCode: str | None = Field(default=None, max_length=32)


_X25519 = r"^[A-Za-z0-9+/]{43}=$"
_B64 = r"^[A-Za-z0-9+/]+={0,2}$"


class SharingRecipient(_Model):
    deviceId: str
    publicKey: str = Field(pattern=_X25519)


class SharedTemplate(_Model):
    studentId: str
    version: str = Field(max_length=64)
    nonce: str = Field(max_length=32, pattern=_B64)
    ciphertext: str = Field(max_length=200_000, pattern=_B64)
    ephemeral: str = Field(pattern=_X25519)
    sealed: str = Field(max_length=200, pattern=_B64)


class WrapRequest(_Model):
    studentId: str
    version: str = Field(max_length=64)
    deviceId: str
    publicKey: str = Field(pattern=_X25519)


class RosterFaceSharing(_Model):
    enabled: bool = False
    recipients: list[SharingRecipient] = []
    templates: list[SharedTemplate] = []
    wrapRequests: list[WrapRequest] = []


class RosterPayload(_Model):
    typ: Literal["attendai.roster"]
    deviceId: str
    deviceName: str | None = None
    organizationId: str
    organizationName: str
    rosterVersion: str
    issuedAt: AwareDatetime
    serverTime: AwareDatetime
    timezone: str
    grant: GrantRef
    settings: RosterSettings
    sessions: list[RosterSessionIn]
    students: list[RosterStudentIn]
    staff: list[RosterStaffIn]
    revokedGrantIds: list[str] = []
    # Org students archived or without face consent who are not in this roster's students.
    removedStudentIds: list[str] = []
    faceSharing: RosterFaceSharing = Field(default_factory=RosterFaceSharing)


class GrantPayload(_Model):
    typ: Literal["attendai.grant"]
    deviceId: str
    grantId: str
    issuedAt: AwareDatetime
    expiresAt: AwareDatetime


class ElevationPayload(_Model):
    typ: Literal["attendai.elevation"]
    deviceId: str
    organizationId: str
    memberId: str
    memberName: str
    role: Literal["owner", "admin", "tutor"]
    scopes: list[Literal["staff", "biometric_admin", "device_admin"]] = Field(min_length=1)
    nonce: str = Field(min_length=16, max_length=256)
    issuedAt: AwareDatetime
    expiresAt: AwareDatetime


class SigningKey(_Model):
    kid: str
    publicKey: str


class PairResponse(_Model):
    deviceId: str
    organizationId: str
    organizationName: str
    credential: str
    signingKeys: list[SigningKey] = Field(min_length=1)
    serverTime: AwareDatetime


class HeartbeatResponse(_Model):
    serverTime: AwareDatetime
    rosterVersion: str
    grant: str


class EventResult(_Model):
    eventId: str
    outcome: Literal["applied", "ignored_overridden", "rejected", "pending_review", "conflict"]
    status: Literal["present", "late"] | None = None
    reason: str | None = None


class EventsResponse(_Model):
    results: list[EventResult]


class RecoveryResponse(_Model):
    accepted: int
