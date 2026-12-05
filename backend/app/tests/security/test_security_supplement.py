"""Security regression tests for SECURITY_REVIEW_SUPPLEMENT (FSW-01 through FSW-12)."""

import base64
import io
import uuid
import zipfile

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.common.enums import UserRole
from app.core.config import Settings, settings
from app.core.rate_limit import clear_rate_limits
from app.core.security import create_access_token, create_ws_ticket
from app.core.totp import (
    clear_totp_replay_cache,
    current_totp,
    decrypt_totp_secret,
    encrypt_totp_secret,
    generate_totp_secret,
    verify_totp,
)
from app.database.base import Base
from app.database.models.academic import Campus
from app.database.session import get_db
from app.main import app
from app.tests.helpers import CAMPUS_ID, auth_headers, make_student

CAMPUS_B_ID = uuid.UUID("00000000-0000-0000-0000-000000000002")

_engine = create_engine(
    "sqlite:///:memory:",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
_SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=_engine)


@pytest.fixture()
def db_and_client():
    Base.metadata.create_all(bind=_engine)
    db = _SessionLocal()
    db.add(Campus(id=CAMPUS_ID, code="DN", name="Da Nang"))
    db.add(Campus(id=CAMPUS_B_ID, code="HN", name="Ha Noi"))
    db.commit()

    def _override_db():
        try:
            yield db
        finally:
            pass

    app.dependency_overrides[get_db] = _override_db
    clear_rate_limits()
    clear_totp_replay_cache()
    client = TestClient(app)
    try:
        yield db, client
    finally:
        app.dependency_overrides.clear()
        db.close()
        Base.metadata.drop_all(bind=_engine)


def test_fsw01_register_always_creates_student_even_matching_admin_email(db_and_client, monkeypatch):
    _, client = db_and_client
    monkeypatch.setattr(settings, "ADMIN_EMAIL", "admin.target@example.com")
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "email": "admin.target@example.com",
            "full_name": "Regular User",
            "major": "SE",
            "campus_id": str(CAMPUS_ID),
            "password": "Password@123",
            "agree_privacy_terms": True,
        },
    )
    assert resp.status_code == 201
    assert resp.json()["role"] == "STUDENT"


def test_fsw03_internal_profile_endpoint_blocks_other_students(db_and_client):
    db, client = db_and_client
    stu_a, tok_a = make_student(db, "a_sec@example.com")
    stu_b, _ = make_student(db, "b_sec@example.com")
    resp = client.get(f"/api/v1/students/{stu_b.id}", headers=auth_headers(tok_a))
    assert resp.status_code == 403
    assert stu_a.id != stu_b.id


def test_fsw04_production_rejects_default_or_short_secret_key():
    with pytest.raises(ValueError):
        Settings(ENVIRONMENT="production", SECRET_KEY="change-me-in-production-use-openssl-rand-hex-32")
    with pytest.raises(ValueError):
        Settings(ENVIRONMENT="production", SECRET_KEY="too-short")


def test_fsw06_login_does_not_expose_access_token_in_body(db_and_client):
    db, client = db_and_client
    make_student(db, "bodycheck@example.com")
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": "bodycheck@example.com", "password": "Pass@12345"},
    )
    assert resp.status_code == 200
    assert "access_token" not in resp.json()
    assert "access_token" in resp.cookies


def test_fsw07_ws_rejects_access_token_in_query_and_enforces_single_use_ticket(db_and_client):
    db, client = db_and_client
    stu, access_tok = make_student(db, "ws_sec@example.com")

    # Access token must not be accepted in query string
    with pytest.raises(Exception):
        with client.websocket_connect(f"/api/v1/ws?token={access_tok}"):
            pass

    # Valid ws_ticket works once, then replay is rejected
    ticket = create_ws_ticket(str(stu.id), token_version=int(stu.token_version))
    with client.websocket_connect(f"/api/v1/ws?token={ticket}") as ws:
        ws.send_text('{"type": "ping"}')
        assert ws.receive_json() == {"type": "pong"}

    with pytest.raises(Exception):
        with client.websocket_connect(f"/api/v1/ws?token={ticket}"):
            pass


def test_fsw09_totp_encrypted_at_rest_and_blocks_replay():
    raw = generate_totp_secret()
    enc = encrypt_totp_secret(raw)
    assert enc.startswith("enc:")
    assert raw not in enc
    assert decrypt_totp_secret(enc) == raw

    code = current_totp(enc)
    assert verify_totp(enc, code, replay_key="student-replay-test") is True
    assert verify_totp(enc, code, replay_key="student-replay-test") is False


def test_fsw10_import_timetable_rejects_zip_bomb(db_and_client):
    db, client = db_and_client
    _, admin_tok = make_student(db, "admin_zip@example.com", role=UserRole.ADMIN)

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        # Highly compressible payload > 20 MB uncompressed
        zf.writestr("xl/worksheets/sheet1.xml", "A" * (21 * 1024 * 1024))
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")

    resp = client.post(
        "/api/v1/admin/academic/import-timetable",
        headers=auth_headers(admin_tok),
        json={"filename": "bomb.xlsx", "content_base64": b64},
    )
    assert resp.status_code == 422


def test_fsw11_push_subscription_rejects_private_endpoint_and_cross_account_overwrite(db_and_client):
    db, client = db_and_client
    _, tok_a = make_student(db, "push_a@example.com")
    _, tok_b = make_student(db, "push_b@example.com")

    bad = client.post(
        "/api/v1/notifications/push-subscriptions",
        headers=auth_headers(tok_a),
        json={
            "endpoint": "https://127.0.0.1/push",
            "keys": {"p256dh": "abcdef1234", "auth": "12345678"},
        },
    )
    assert bad.status_code == 422

    ok = client.post(
        "/api/v1/notifications/push-subscriptions",
        headers=auth_headers(tok_a),
        json={
            "endpoint": "https://fcm.googleapis.com/fcm/send/test-sub-1",
            "keys": {"p256dh": "abcdef1234", "auth": "12345678"},
        },
    )
    assert ok.status_code == 201

    hijack = client.post(
        "/api/v1/notifications/push-subscriptions",
        headers=auth_headers(tok_b),
        json={
            "endpoint": "https://fcm.googleapis.com/fcm/send/test-sub-1",
            "keys": {"p256dh": "zzzzzz9999", "auth": "99999999"},
        },
    )
    assert hijack.status_code == 409


def test_fsw12_csrf_middleware_rejects_disallowed_origin_with_auth_cookie(db_and_client):
    db, client = db_and_client
    _, tok = make_student(db, "csrf_user@example.com")
    resp = client.post(
        "/api/v1/notifications/read-all",
        headers={
            **auth_headers(tok),
            "Origin": "https://evil.example",
        },
    )
    assert resp.status_code == 403
