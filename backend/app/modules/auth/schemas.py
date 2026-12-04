import re
import uuid

from pydantic import BaseModel, Field, field_validator, model_validator

_HANDLE_RE = re.compile(r"^[a-z0-9._@-]{3,255}$")


class RegisterRequest(BaseModel):
    username: str | None = Field(default=None, min_length=3, max_length=64)
    email: str | None = Field(default=None, min_length=3, max_length=255)
    student_code: str | None = Field(default=None, max_length=32)
    full_name: str = Field(min_length=2, max_length=120)
    major: str = Field(min_length=2, max_length=120)
    class_name: str | None = Field(default=None, max_length=32)
    campus_id: uuid.UUID | str
    password: str = Field(min_length=8, max_length=128)
    agree_privacy_terms: bool = Field(default=False, validate_default=True)

    @field_validator("agree_privacy_terms")
    @classmethod
    def must_agree_privacy_terms(cls, v: bool) -> bool:
        if not v:
            raise ValueError(
                "Bạn cần đồng ý với Chính sách Bảo vệ Dữ liệu Cá nhân và Điều khoản sử dụng."
            )
        return v

    @model_validator(mode="after")
    def resolve_login_handle(self) -> "RegisterRequest":
        raw = (self.username or self.email or "").strip().lower()
        if not raw or len(raw) < 3:
            raise ValueError("Tên đăng nhập phải có ít nhất 3 ký tự.")
        if not _HANDLE_RE.match(raw):
            raise ValueError(
                "Tên đăng nhập chỉ gồm chữ không dấu, số và dấu chấm (.), gạch dưới (_), gạch ngang (-)."
            )
        self.email = raw
        self.username = raw
        if self.student_code is not None:
            cleaned_code = self.student_code.strip().upper()
            self.student_code = cleaned_code or None
        return self

    @field_validator("class_name")
    @classmethod
    def normalize_class_name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip().upper()
        if not cleaned:
            return None
        if len(cleaned) < 2:
            raise ValueError("Tên lớp phải có ít nhất 2 ký tự.")
        return cleaned


class LoginRequest(BaseModel):
    username: str | None = Field(default=None, max_length=255)
    email: str | None = Field(default=None, max_length=255)
    password: str = Field(min_length=1, max_length=128)
    totp_code: str | None = Field(default=None, max_length=12)

    @model_validator(mode="after")
    def ensure_identifier(self) -> "LoginRequest":
        ident = (self.username or self.email or "").strip()
        if len(ident) < 2:
            raise ValueError("Nhập tên đăng nhập của bạn.")
        self.email = ident
        self.username = ident
        return self


class RestoreAccountRequest(BaseModel):
    username: str | None = Field(default=None, max_length=255)
    email: str | None = Field(default=None, max_length=255)
    password: str = Field(min_length=1, max_length=128)
    totp_code: str | None = Field(default=None, max_length=12)

    @model_validator(mode="after")
    def ensure_identifier(self) -> "RestoreAccountRequest":
        ident = (self.username or self.email or "").strip()
        if len(ident) < 2:
            raise ValueError("Nhập tên đăng nhập của bạn.")
        self.email = ident
        self.username = ident
        return self


class TwoFactorStatusResponse(BaseModel):
    totp_enabled: bool


class TwoFactorSetupResponse(BaseModel):
    secret: str
    otpauth_uri: str


class TwoFactorCodeRequest(BaseModel):
    code: str = Field(min_length=6, max_length=12)


class TwoFactorDisableRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)
    code: str = Field(min_length=6, max_length=12)


class StudentPublicResponse(BaseModel):
    id: uuid.UUID
    email: str
    student_code: str
    role: str
    status: str
    full_name: str | None = None
    major: str | None = None
    class_name: str | None = None
    campus_id: uuid.UUID
    campus_code: str | None = None
    campus_name: str | None = None
    avatar_url: str | None = None
    bio: str | None = None
    totp_enabled: bool = False
    share_contact_after_match: bool = False
    share_email_after_match: bool = False
    share_student_code_after_match: bool = False
    notify_email: bool = True
    notify_push: bool = True
    trust_score: float = 5.0
    completed_swaps_count: int = 0
    no_show_count: int = 0


class TokenResponse(BaseModel):
    token_type: str = "bearer"
    access_token: str
    expires_in: int  # seconds
    user: StudentPublicResponse | None = None
