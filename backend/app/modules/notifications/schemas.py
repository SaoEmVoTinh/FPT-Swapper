import ipaddress
import uuid
from datetime import datetime
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.common.enums import NotificationType


class NotificationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    student_id: uuid.UUID
    notification_type: NotificationType
    title: str
    body: str
    is_read: bool
    reference_id: uuid.UUID | None
    created_at: datetime


class NotificationPreferencesResponse(BaseModel):
    notify_email: bool = True
    notify_push: bool = True
    vapid_public_key: str | None = None
    push_subscriptions_count: int = 0


class NotificationPreferencesUpdate(BaseModel):
    notify_email: bool | None = None
    notify_push: bool | None = None


class PushSubscriptionKeys(BaseModel):
    p256dh: str = Field(min_length=4, max_length=255)
    auth: str = Field(min_length=4, max_length=255)


class PushSubscriptionCreate(BaseModel):
    endpoint: str = Field(min_length=8, max_length=1024)
    keys: PushSubscriptionKeys
    user_agent: str | None = Field(default=None, max_length=255)

    @field_validator("endpoint")
    @classmethod
    def validate_endpoint_url(cls, v: str) -> str:
        cleaned = v.strip()
        parsed = urlparse(cleaned)
        if parsed.scheme != "https" or not parsed.hostname:
            raise ValueError("Push endpoint phải sử dụng HTTPS hợp lệ.")
        host = parsed.hostname.lower()
        if host in ("localhost", "127.0.0.1", "::1") or host.endswith(".local") or host.endswith(".internal"):
            raise ValueError("Push endpoint không được trỏ tới địa chỉ nội bộ.")
        try:
            ip = ipaddress.ip_address(host)
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
                raise ValueError("Push endpoint không được trỏ tới địa chỉ IP nội bộ.")
        except ValueError as exc:
            if "nội bộ" in str(exc):
                raise
        return cleaned


class PushSubscriptionDelete(BaseModel):
    endpoint: str | None = None
