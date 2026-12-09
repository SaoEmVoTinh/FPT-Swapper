import re
import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field, field_validator

_HANDLE_RE = re.compile(r"^[a-z0-9._@-]{3,255}$")


class ProfileUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    major: str | None = Field(default=None, min_length=2, max_length=120)
    class_name: str | None = Field(default=None, max_length=32)
    campus_id: uuid.UUID | str | None = None
    avatar_url: str | None = Field(default=None, max_length=512)
    bio: str | None = Field(default=None, max_length=1000)
    share_contact_after_match: bool | None = None
    share_email_after_match: bool | None = None
    share_student_code_after_match: bool | None = None

    @field_validator("avatar_url")
    @classmethod
    def validate_avatar_url(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            return None
        lower = cleaned.lower()
        if lower.startswith("https://") or lower.startswith("http://"):
            return cleaned
        if cleaned.startswith("/") and not cleaned.startswith("//"):
            return cleaned
        raise ValueError("URL ảnh đại diện phải bắt đầu bằng https:// hoặc đường dẫn hợp lệ.")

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


class ProfileResponse(BaseModel):
    id: uuid.UUID
    student_id: uuid.UUID
    full_name: str
    major: str
    class_name: str | None = None
    campus_id: uuid.UUID | None = None
    avatar_url: str | None = None
    bio: str | None = None
    share_contact_after_match: bool = False
    share_email_after_match: bool = False
    share_student_code_after_match: bool = False
    trust_score: float = 5.0
    completed_swaps_count: int = 0
    no_show_count: int = 0


class BlockStudentRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=255)


class BlockedStudentItem(BaseModel):
    student_id: uuid.UUID
    full_name: str | None = None
    student_code_masked: str
    reason: str | None = None
    created_at: datetime


class AccountUpdateRequest(BaseModel):
    username: str | None = Field(default=None, min_length=3, max_length=64)
    email: str | None = Field(default=None, min_length=3, max_length=255)
    student_code: str | None = Field(default=None, min_length=3, max_length=32)

    @field_validator("username", "email")
    @classmethod
    def normalize_handle(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip().lower()
        if not cleaned:
            return None
        if not _HANDLE_RE.match(cleaned):
            raise ValueError(
                "Tên đăng nhập chỉ gồm chữ không dấu, số và dấu chấm (.), gạch dưới (_), gạch ngang (-)."
            )
        return cleaned

    @field_validator("student_code")
    @classmethod
    def normalize_code(cls, v: str | None) -> str | None:
        return v.strip().upper() if v is not None else None


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class DeleteAccountRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)


class AccountSummaryResponse(BaseModel):
    id: uuid.UUID
    email: str
    student_code: str
    role: str
    status: str
    created_at: datetime
    full_name: str | None = None
    major: str | None = None
    class_name: str | None = None
    campus_id: uuid.UUID
    campus_code: str | None = None
    campus_name: str | None = None
    avatar_url: str | None = None
    bio: str | None = None
    share_contact_after_match: bool = False
    share_email_after_match: bool = False
    share_student_code_after_match: bool = False
    trust_score: float = 5.0
    completed_swaps_count: int = 0
    no_show_count: int = 0
    total_requests: int = 0
    active_requests: int = 0
    paused_requests: int = 0
    matched_requests: int = 0
    total_matches: int = 0
    confirmed_matches: int = 0
    unread_notifications: int = 0


class IdentityCorrectionRequest(BaseModel):
    requested_email: str | None = Field(default=None, max_length=255)
    requested_student_code: str | None = Field(default=None, min_length=3, max_length=32)
    reason: str = Field(min_length=5, max_length=500)

    @field_validator("requested_email")
    @classmethod
    def normalize_req_email(cls, v: str | None) -> str | None:
        return v.strip().lower() if v is not None else None

    @field_validator("requested_student_code")
    @classmethod
    def normalize_req_code(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip().upper()
        return cleaned or None


class IdentityCorrectionResponse(BaseModel):
    message: str
    requested_email: str | None = None
    requested_student_code: str | None = None


class BulkRequestsActionResponse(BaseModel):
    updated_count: int
    status: str


class AccountDataExportResponse(BaseModel):
    exported_at: datetime
    account: dict[str, Any]
    requests: list[dict[str, Any]]
    notifications: list[dict[str, Any]]


class PublicSwapRequestItem(BaseModel):
    id: uuid.UUID
    course_code: str
    course_name: str
    semester_name: str
    current_class_code: str | None = None
    current_schedule_text: str | None = None
    target_class_code: str | None = None
    target_schedule_text: str | None = None
    note: str | None = None
    expires_at: datetime | None = None
    created_at: datetime


class PublicReviewItem(BaseModel):
    id: uuid.UUID
    rating: int
    outcome: str
    comment: str | None = None
    reviewer_name: str
    reviewer_avatar_url: str | None = None
    course_code: str | None = None
    created_at: datetime


class PublicStudentProfileResponse(BaseModel):
    student_id: uuid.UUID
    full_name: str
    student_code_masked: str
    student_code: str | None = None
    email: str | None = None
    campus_id: uuid.UUID | None = None
    campus_name: str | None = None
    major: str
    class_name: str | None = None
    avatar_url: str | None = None
    bio: str | None = None
    joined_at: datetime
    trust_score: float = 5.0
    completed_swaps_count: int = 0
    no_show_count: int = 0
    active_requests_count: int = 0
    reviews_count: int = 0
    is_self: bool = False
    is_blocked_by_me: bool = False
    match_id: uuid.UUID | None = None
    match_status: str | None = None
    conversation_id: uuid.UUID | None = None
    active_requests: list[PublicSwapRequestItem] = []
    reviews: list[PublicReviewItem] = []
