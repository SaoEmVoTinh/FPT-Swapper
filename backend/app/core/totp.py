import base64
import hashlib
import hmac
import secrets
import struct
import threading
import time
from urllib.parse import quote

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import settings

_ENC_PREFIX = "enc:"
_REPLAY_LOCK = threading.Lock()
_USED_TOTP_COUNTERS: dict[tuple[str, int], float] = {}


def _fernet() -> Fernet:
    key_bytes = hashlib.sha256(
        f"{settings.SECRET_KEY}:fswapper-totp-v1".encode("utf-8")
    ).digest()
    return Fernet(base64.urlsafe_b64encode(key_bytes))


def encrypt_totp_secret(secret: str) -> str:
    """Encrypt a Base32 TOTP secret before persisting in the database."""
    if secret.startswith(_ENC_PREFIX):
        return secret
    token = _fernet().encrypt(secret.encode("ascii")).decode("ascii")
    return f"{_ENC_PREFIX}{token}"


def decrypt_totp_secret(stored: str) -> str:
    """Decrypt a stored TOTP secret (backward-compatible with legacy plaintext)."""
    if not stored.startswith(_ENC_PREFIX):
        return stored
    raw = stored[len(_ENC_PREFIX) :].encode("ascii")
    try:
        return _fernet().decrypt(raw).decode("ascii")
    except InvalidToken as exc:
        raise ValueError("Unable to decrypt stored TOTP secret") from exc


def generate_totp_secret() -> str:
    """Generate a Base32-encoded 160-bit TOTP secret compatible with Google Authenticator."""
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def build_otpauth_uri(
    email: str,
    secret: str,
    issuer: str = "FSwapper",
    image_url: str = "https://fswapper.vercel.app/icon-192.png",
) -> str:
    label = quote(f"{issuer}:{email}")
    issuer_q = quote(issuer)
    image_q = quote(image_url, safe="")
    return (
        f"otpauth://totp/{label}?secret={secret}&issuer={issuer_q}"
        f"&digits=6&period=30&image={image_q}"
    )


def _hotp(secret: str, counter: int) -> str:
    padded = secret.strip().upper()
    padded += "=" * ((8 - len(padded) % 8) % 8)
    key = base64.b32decode(padded, casefold=True)
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = (struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF) % 1_000_000
    return f"{code_int:06d}"


def current_totp(secret: str, for_time: int | None = None) -> str:
    plain = decrypt_totp_secret(secret)
    ts = int(time.time()) if for_time is None else for_time
    return _hotp(plain, ts // 30)


def _consume_totp_counter(replay_key: str, counter: int) -> bool:
    """Prevent replaying the same TOTP step within its 90-second validity window."""
    now = time.monotonic()
    with _REPLAY_LOCK:
        expired = [k for k, exp in _USED_TOTP_COUNTERS.items() if exp <= now]
        for k in expired:
            _USED_TOTP_COUNTERS.pop(k, None)
        entry = (replay_key, counter)
        if entry in _USED_TOTP_COUNTERS:
            return False
        _USED_TOTP_COUNTERS[entry] = now + 90.0
        return True


def clear_totp_replay_cache() -> None:
    """Clear in-memory TOTP replay cache (for automated tests)."""
    with _REPLAY_LOCK:
        _USED_TOTP_COUNTERS.clear()


def verify_totp(
    secret: str,
    code: str,
    window: int = 1,
    replay_key: str | None = None,
) -> bool:
    cleaned = code.strip().replace(" ", "")
    if not cleaned.isdigit() or len(cleaned) != 6:
        return False
    try:
        plain = decrypt_totp_secret(secret)
    except ValueError:
        return False
    counter = int(time.time()) // 30
    for offset in range(-window, window + 1):
        step = counter + offset
        if hmac.compare_digest(_hotp(plain, step), cleaned):
            if replay_key is not None and not _consume_totp_counter(replay_key, step):
                return False
            return True
    return False
