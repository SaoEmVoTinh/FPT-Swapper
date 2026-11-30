"""Tests for ClassSwap Requests (M4) + Matching Engine (M5)."""

import uuid
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database.base import Base
from app.database.session import get_db
from app.database.models import Campus  # noqa
from app.main import app
from app.tests.helpers import CAMPUS_ID, auth_headers, make_student

TEST_DB_URL = "sqlite:///./test_matching.db"
engine = create_engine(TEST_DB_URL, connect_args={"check_same_thread": False})
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


@pytest.fixture(scope="session", autouse=True)
def setup_database():
    Base.metadata.create_all(bind=engine)
    db = TestingSessionLocal()
    if not db.get(Campus, CAMPUS_ID):
        db.add(Campus(id=CAMPUS_ID, code="HN", name="Hà Nội"))
        db.commit()
    db.close()
    yield
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    import pathlib
    pathlib.Path("test_matching.db").unlink(missing_ok=True)


@pytest.fixture(scope="session")
def db_session():
    db = TestingSessionLocal()
    yield db
    db.close()


@pytest.fixture(scope="session")
def client(db_session):
    def override_get_db():
        try:
            yield db_session
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


# ── Academic seed helper ──────────────────────────────────────────────────────

def _seed_academic(db):
    from app.database.models.academic import Campus, Semester, Course, AcademicClass, ClassSchedule

    campus = db.get(Campus, CAMPUS_ID)

    semester = Semester(code=f"TST{uuid.uuid4().hex[:4]}", name="Test Sem", is_active=False)
    db.add(semester)
    db.flush()

    course = Course(code=f"TST{uuid.uuid4().hex[:4]}", name="Test Course", credits=3)
    db.add(course)
    db.flush()

    cls_a = AcademicClass(
        code=f"CLS_A_{uuid.uuid4().hex[:4]}",
        course_id=course.id, semester_id=semester.id, campus_id=campus.id,
    )
    cls_b = AcademicClass(
        code=f"CLS_B_{uuid.uuid4().hex[:4]}",
        course_id=course.id, semester_id=semester.id, campus_id=campus.id,
    )
    db.add_all([cls_a, cls_b])
    db.flush()

    db.add(ClassSchedule(class_id=cls_a.id, day_of_week="Monday", slot="1"))
    db.add(ClassSchedule(class_id=cls_b.id, day_of_week="Tuesday", slot="2"))
    db.commit()

    return semester, course, cls_a, cls_b


# ══════════════════════════════════════════════════════════════════════════════
#  ClassSwap Request tests (M4)
# ══════════════════════════════════════════════════════════════════════════════

@pytest.fixture(scope="module")
def swap_context(db_session):
    student_a, token_a = make_student(db_session, "student_a_swap@fpt.edu.vn")
    student_b, token_b = make_student(db_session, "student_b_swap@fpt.edu.vn")
    sem, course, cls_a, cls_b = _seed_academic(db_session)
    return {
        "token_a": token_a, "token_b": token_b,
        "semester_id": str(sem.id),
        "course_id": str(course.id),
        "class_a_id": str(cls_a.id),
        "class_b_id": str(cls_b.id),
        "request_a_id": None,
    }


def test_create_swap_request(client, swap_context):
    token_a = swap_context["token_a"]
    r = client.post(
        "/api/v1/class-swap/requests",
        json={
            "semester_id": swap_context["semester_id"],
            "course_id": swap_context["course_id"],
            "current_class_id": swap_context["class_a_id"],
            "target_class_id": swap_context["class_b_id"],
        },
        headers=auth_headers(token_a),
    )
    assert r.status_code == 201, r.text
    assert r.json()["status"] == "ACTIVE"
    swap_context["request_a_id"] = r.json()["id"]


def test_duplicate_active_request_rejected(client, swap_context):
    token_a = swap_context["token_a"]
    r = client.post(
        "/api/v1/class-swap/requests",
        json={
            "semester_id": swap_context["semester_id"],
            "course_id": swap_context["course_id"],
            "current_class_id": swap_context["class_a_id"],
            "target_class_id": swap_context["class_b_id"],
        },
        headers=auth_headers(token_a),
    )
    assert r.status_code == 409


def test_same_class_rejected(client, swap_context):
    token_a = swap_context["token_a"]
    r = client.post(
        "/api/v1/class-swap/requests",
        json={
            "semester_id": swap_context["semester_id"],
            "course_id": swap_context["course_id"],
            "current_class_id": swap_context["class_a_id"],
            "target_class_id": swap_context["class_a_id"],
        },
        headers=auth_headers(token_a),
    )
    assert r.status_code == 422


def test_list_my_requests(client, swap_context):
    token_a = swap_context["token_a"]
    r = client.get("/api/v1/class-swap/requests/me", headers=auth_headers(token_a))
    assert r.status_code == 200
    assert len(r.json()) >= 1


def test_pause_and_resume_request(client, swap_context):
    req_id = swap_context["request_a_id"]
    token_a = swap_context["token_a"]

    r = client.put(
        f"/api/v1/class-swap/requests/{req_id}",
        json={"status": "PAUSED"},
        headers=auth_headers(token_a),
    )
    assert r.status_code == 200
    assert r.json()["status"] == "PAUSED"

    r2 = client.put(
        f"/api/v1/class-swap/requests/{req_id}",
        json={"status": "ACTIVE"},
        headers=auth_headers(token_a),
    )
    assert r2.status_code == 200
    assert r2.json()["status"] == "ACTIVE"


def test_other_student_cannot_update(client, swap_context):
    req_id = swap_context["request_a_id"]
    token_b = swap_context["token_b"]
    r = client.put(
        f"/api/v1/class-swap/requests/{req_id}",
        json={"note": "hack"},
        headers=auth_headers(token_b),
    )
    assert r.status_code == 403


# ══════════════════════════════════════════════════════════════════════════════
#  Matching engine unit tests (M5)
# ══════════════════════════════════════════════════════════════════════════════

def test_matching_engine_compatible():
    from app.modules.matching.engine import is_compatible
    from app.database.models.matching import MatchingRequest

    id_a, id_b, id_c, id_d = uuid.uuid4(), uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    sem_id = uuid.uuid4()
    course_id = uuid.uuid4()

    req_a = MatchingRequest(id=id_a, student_id=uuid.uuid4(), semester_id=sem_id,
                            course_id=course_id, current_class_id=id_c, target_class_id=id_d)
    req_b = MatchingRequest(id=id_b, student_id=uuid.uuid4(), semester_id=sem_id,
                            course_id=course_id, current_class_id=id_d, target_class_id=id_c)
    assert is_compatible(req_a, req_b) is True


def test_matching_engine_incompatible_no_flip():
    from app.modules.matching.engine import is_compatible
    from app.database.models.matching import MatchingRequest

    id_a, id_b, id_c, id_d, id_e = [uuid.uuid4() for _ in range(5)]
    sem_id, course_id = uuid.uuid4(), uuid.uuid4()

    req_a = MatchingRequest(id=id_a, student_id=uuid.uuid4(), semester_id=sem_id,
                            course_id=course_id, current_class_id=id_c, target_class_id=id_d)
    req_b = MatchingRequest(id=id_b, student_id=uuid.uuid4(), semester_id=sem_id,
                            course_id=course_id, current_class_id=id_d, target_class_id=id_e)
    assert is_compatible(req_a, req_b) is False


def test_matching_engine_different_course():
    from app.modules.matching.engine import is_compatible
    from app.database.models.matching import MatchingRequest

    id_c, id_d = uuid.uuid4(), uuid.uuid4()
    sem_id = uuid.uuid4()

    req_a = MatchingRequest(id=uuid.uuid4(), student_id=uuid.uuid4(), semester_id=sem_id,
                            course_id=uuid.uuid4(), current_class_id=id_c, target_class_id=id_d)
    req_b = MatchingRequest(id=uuid.uuid4(), student_id=uuid.uuid4(), semester_id=sem_id,
                            course_id=uuid.uuid4(), current_class_id=id_d, target_class_id=id_c)
    assert is_compatible(req_a, req_b) is False


def test_matching_engine_self():
    from app.modules.matching.engine import is_compatible
    from app.database.models.matching import MatchingRequest

    shared_id = uuid.uuid4()
    req = MatchingRequest(id=shared_id, student_id=uuid.uuid4(), semester_id=uuid.uuid4(),
                          course_id=uuid.uuid4(), current_class_id=uuid.uuid4(), target_class_id=uuid.uuid4())
    assert is_compatible(req, req) is False


# ══════════════════════════════════════════════════════════════════════════════
#  Swipe + Match API tests
# ══════════════════════════════════════════════════════════════════════════════

@pytest.fixture(scope="module")
def match_context(client, db_session):
    student_a, token_a = make_student(db_session, "matcher_a@fpt.edu.vn")
    student_b, token_b = make_student(db_session, "matcher_b@fpt.edu.vn")
    sem, course, cls_a, cls_b = _seed_academic(db_session)

    r_a = client.post(
        "/api/v1/class-swap/requests",
        json={
            "semester_id": str(sem.id),
            "course_id": str(course.id),
            "current_class_id": str(cls_a.id),
            "target_class_id": str(cls_b.id),
        },
        headers=auth_headers(token_a),
    )
    assert r_a.status_code == 201, r_a.text

    r_b = client.post(
        "/api/v1/class-swap/requests",
        json={
            "semester_id": str(sem.id),
            "course_id": str(course.id),
            "current_class_id": str(cls_b.id),
            "target_class_id": str(cls_a.id),
        },
        headers=auth_headers(token_b),
    )
    assert r_b.status_code == 201, r_b.text

    return {
        "token_a": token_a, "token_b": token_b,
        "request_a_id": r_a.json()["id"],
        "request_b_id": r_b.json()["id"],
        "match_id": None, "confirmed": False,
    }


def test_discover_returns_candidate(client, match_context):
    req_a_id = match_context["request_a_id"]
    req_b_id = match_context["request_b_id"]
    token_a = match_context["token_a"]
    r = client.get(
        f"/api/v1/class-swap/discover?request_id={req_a_id}",
        headers=auth_headers(token_a),
    )
    assert r.status_code == 200, r.text
    ids = [item["id"] for item in r.json()]
    assert req_b_id in ids


def test_swipe_like_one_sided(client, match_context):
    req_a_id = match_context["request_a_id"]
    req_b_id = match_context["request_b_id"]
    token_a = match_context["token_a"]
    r = client.post(
        "/api/v1/class-swap/swipes",
        json={"swiper_request_id": req_a_id, "target_request_id": req_b_id, "action": "LIKE"},
        headers=auth_headers(token_a),
    )
    assert r.status_code == 200
    assert r.json()["action"] == "LIKE"
    assert r.json()["match_id"] is None


def test_mutual_like_creates_match(client, match_context):
    req_a_id = match_context["request_a_id"]
    req_b_id = match_context["request_b_id"]
    token_b = match_context["token_b"]
    r = client.post(
        "/api/v1/class-swap/swipes",
        json={"swiper_request_id": req_b_id, "target_request_id": req_a_id, "action": "LIKE"},
        headers=auth_headers(token_b),
    )
    assert r.status_code == 200, r.text
    assert r.json()["match_id"] is not None
    match_context["match_id"] = r.json()["match_id"]


def test_list_matches(client, match_context):
    token_a = match_context["token_a"]
    r = client.get("/api/v1/class-swap/matches", headers=auth_headers(token_a))
    assert r.status_code == 200
    assert len(r.json()) >= 1


def test_confirm_match(client, match_context):
    match_id = match_context["match_id"]
    token_a = match_context["token_a"]
    token_b = match_context["token_b"]

    r = client.post(f"/api/v1/class-swap/matches/{match_id}/confirm",
                    headers=auth_headers(token_a))
    assert r.status_code == 200
    assert r.json()["status"] == "PENDING_CONFIRMATION"

    r2 = client.post(f"/api/v1/class-swap/matches/{match_id}/confirm",
                     headers=auth_headers(token_b))
    assert r2.status_code == 200
    assert r2.json()["status"] == "CONFIRMED"
    match_context["confirmed"] = True


def test_complete_match(client, match_context):
    assert match_context["confirmed"]
    match_id = match_context["match_id"]
    token_a = match_context["token_a"]
    r = client.post(f"/api/v1/class-swap/matches/{match_id}/complete",
                    headers=auth_headers(token_a))
    assert r.status_code == 200
    assert r.json()["status"] == "COMPLETED"


# ══════════════════════════════════════════════════════════════════════════════
#  Real-data flow: ensure classes → requests → discover → match → chat/notify
# ══════════════════════════════════════════════════════════════════════════════

@pytest.fixture(scope="module")
def flow(client, db_session):
    from app.database.models.academic import Course, Semester

    student_a, token_a = make_student(db_session, "flow_a@fpt.edu.vn")
    student_b, token_b = make_student(db_session, "flow_b@fpt.edu.vn")

    semester = Semester(code=f"FLW{uuid.uuid4().hex[:4]}", name="Flow Semester", is_active=False)
    course = Course(code=f"FLW{uuid.uuid4().hex[:4]}", name="Flow Course", credits=3)
    db_session.add_all([semester, course])
    db_session.commit()

    r = client.post(
        "/api/v1/academic/classes/ensure",
        json={
            "course_id": str(course.id),
            "semester_id": str(semester.id),
            "campus_id": str(CAMPUS_ID),
        },
        headers=auth_headers(token_a),
    )
    assert r.status_code == 200, r.text
    classes = r.json()

    def make_request(token, cur, tgt):
        res = client.post(
            "/api/v1/class-swap/requests",
            json={
                "semester_id": str(semester.id),
                "course_id": str(course.id),
                "current_class_id": cur["id"],
                "target_class_id": tgt["id"],
                "note": "flow test",
                "expires_at": "2099-01-01T00:00:00Z",
            },
            headers=auth_headers(token),
        )
        assert res.status_code == 201, res.text
        return res.json()

    req_a = make_request(token_a, classes[0], classes[1])
    req_b = make_request(token_b, classes[1], classes[0])
    return {
        "student_a": student_a, "student_b": student_b,
        "token_a": token_a, "token_b": token_b,
        "classes": classes, "course": course, "semester": semester,
        "req_a": req_a, "req_b": req_b,
    }


def test_ensure_classes_provisions_default_slots(client, flow):
    classes = flow["classes"]
    assert len(classes) == 4
    assert all(len(c["schedules"]) == 1 for c in classes)

    # Idempotent: calling again must not create duplicates
    r = client.post(
        "/api/v1/academic/classes/ensure",
        json={
            "course_id": str(flow["course"].id),
            "semester_id": str(flow["semester"].id),
            "campus_id": str(CAMPUS_ID),
        },
        headers=auth_headers(flow["token_a"]),
    )
    assert r.status_code == 200
    assert len(r.json()) == 4


def test_ensure_classes_requires_login(client, flow):
    r = client.post(
        "/api/v1/academic/classes/ensure",
        json={
            "course_id": str(flow["course"].id),
            "semester_id": str(flow["semester"].id),
            "campus_id": str(CAMPUS_ID),
        },
    )
    assert r.status_code == 401


def test_request_rejects_class_from_other_course(client, flow, db_session):
    from app.database.models.academic import AcademicClass, Course

    other_course = Course(code=f"OTH{uuid.uuid4().hex[:4]}", name="Other", credits=3)
    db_session.add(other_course)
    db_session.flush()
    foreign = AcademicClass(
        code=f"OTH_{uuid.uuid4().hex[:4]}",
        course_id=other_course.id,
        semester_id=flow["semester"].id,
        campus_id=CAMPUS_ID,
    )
    db_session.add(foreign)
    db_session.commit()

    _, token_c = make_student(db_session, f"flow_c_{uuid.uuid4().hex[:4]}@fpt.edu.vn")
    r = client.post(
        "/api/v1/class-swap/requests",
        json={
            "semester_id": str(flow["semester"].id),
            "course_id": str(flow["course"].id),
            "current_class_id": flow["classes"][2]["id"],
            "target_class_id": str(foreign.id),
        },
        headers=auth_headers(token_c),
    )
    assert r.status_code == 422


def test_my_requests_are_enriched(client, flow):
    r = client.get("/api/v1/class-swap/requests/me", headers=auth_headers(flow["token_a"]))
    assert r.status_code == 200
    req = next(x for x in r.json() if x["id"] == flow["req_a"]["id"])
    assert req["course_code"] == flow["course"].code
    assert req["semester_name"] == "Flow Semester"
    assert req["current_class_code"] == flow["classes"][0]["code"]
    assert req["target_class_code"] == flow["classes"][1]["code"]
    assert req["current_schedule_text"]


def test_discover_without_request_id_aggregates_active_requests(client, flow):
    r = client.get("/api/v1/class-swap/discover", headers=auth_headers(flow["token_a"]))
    assert r.status_code == 200, r.text
    card = next(x for x in r.json() if x["id"] == flow["req_b"]["id"])
    assert card["for_request_id"] == flow["req_a"]["id"]
    assert card["course_code"] == flow["course"].code
    assert card["current_class_code"] == flow["classes"][1]["code"]
    assert card["target_class_code"] == flow["classes"][0]["code"]
    assert card["student_code_masked"].endswith("****")
    assert card["is_reciprocal_ready"] is False
    # never leak private identifiers
    assert "email" not in card


def test_discover_marks_reciprocal_after_other_side_likes(client, flow):
    # B likes A first → A's discover must show B as a guaranteed match
    r = client.post(
        "/api/v1/class-swap/swipes",
        json={
            "swiper_request_id": flow["req_b"]["id"],
            "target_request_id": flow["req_a"]["id"],
            "action": "LIKE",
        },
        headers=auth_headers(flow["token_b"]),
    )
    assert r.status_code == 200
    assert r.json()["match_id"] is None

    r2 = client.get("/api/v1/class-swap/discover", headers=auth_headers(flow["token_a"]))
    card = next(x for x in r2.json() if x["id"] == flow["req_b"]["id"])
    assert card["is_reciprocal_ready"] is True


def test_cannot_swipe_own_request(client, flow):
    r = client.post(
        "/api/v1/class-swap/swipes",
        json={
            "swiper_request_id": flow["req_a"]["id"],
            "target_request_id": flow["req_a"]["id"],
            "action": "LIKE",
        },
        headers=auth_headers(flow["token_a"]),
    )
    assert r.status_code == 422


def test_mutual_like_opens_conversation_and_notifies_both(client, flow):
    r = client.post(
        "/api/v1/class-swap/swipes",
        json={
            "swiper_request_id": flow["req_a"]["id"],
            "target_request_id": flow["req_b"]["id"],
            "action": "LIKE",
        },
        headers=auth_headers(flow["token_a"]),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["match_created"] is True
    match = body["match"]
    assert match["status"] == "PENDING_CONFIRMATION"
    assert match["my_class_code"] == flow["classes"][0]["code"]
    assert match["partner_class_code"] == flow["classes"][1]["code"]
    assert match["conversation_id"] is not None
    flow["match_id"] = match["id"]
    flow["conversation_id"] = match["conversation_id"]

    # Swiping again is idempotent and returns the same match without re-creating it
    again = client.post(
        "/api/v1/class-swap/swipes",
        json={
            "swiper_request_id": flow["req_a"]["id"],
            "target_request_id": flow["req_b"]["id"],
            "action": "LIKE",
        },
        headers=auth_headers(flow["token_a"]),
    )
    assert again.json()["match_id"] == match["id"]
    assert again.json()["match_created"] is False

    # Both students got a MATCH notification
    for token in (flow["token_a"], flow["token_b"]):
        notifs = client.get("/api/v1/notifications", headers=auth_headers(token)).json()
        assert any(n["notification_type"] == "MATCH" for n in notifs)


def test_match_is_viewer_relative(client, flow):
    a = client.get(
        f"/api/v1/class-swap/matches/{flow['match_id']}", headers=auth_headers(flow["token_a"])
    ).json()
    b = client.get(
        f"/api/v1/class-swap/matches/{flow['match_id']}", headers=auth_headers(flow["token_b"])
    ).json()
    assert a["my_class_code"] == b["partner_class_code"]
    assert a["partner_class_code"] == b["my_class_code"]
    assert a["my_request_id"] == b["partner_request_id"]


def test_match_conversation_is_usable_by_both_members(client, flow):
    convs = client.get("/api/v1/conversations", headers=auth_headers(flow["token_b"])).json()
    conv = next(c for c in convs if c["id"] == flow["conversation_id"])
    assert conv["match_id"] == flow["match_id"]
    assert conv["partner_name"]
    assert conv["course_code"] == flow["course"].code
    assert conv["match_status"] == "PENDING_CONFIRMATION"

    sent = client.post(
        f"/api/v1/conversations/{flow['conversation_id']}/messages",
        json={"content": "Chào bạn!", "client_message_id": "flow-msg-1"},
        headers=auth_headers(flow["token_a"]),
    )
    assert sent.status_code == 200
    convs = client.get("/api/v1/conversations", headers=auth_headers(flow["token_b"])).json()
    conv = next(c for c in convs if c["id"] == flow["conversation_id"])
    assert conv["last_message"] == "Chào bạn!"


def test_matched_pair_leaves_discover(client, flow):
    r = client.get("/api/v1/class-swap/discover", headers=auth_headers(flow["token_a"]))
    assert all(x["id"] != flow["req_b"]["id"] for x in r.json())


def test_confirm_flow_marks_requests_matched_then_completed(client, flow):
    mid = flow["match_id"]
    r1 = client.post(f"/api/v1/class-swap/matches/{mid}/confirm", headers=auth_headers(flow["token_a"]))
    assert r1.status_code == 200
    assert r1.json()["my_confirmed"] is True
    assert r1.json()["partner_confirmed"] is False

    # Partner is notified that A confirmed
    notifs = client.get("/api/v1/notifications", headers=auth_headers(flow["token_b"])).json()
    assert any("đã xác nhận" in n["title"] for n in notifs)

    r2 = client.post(f"/api/v1/class-swap/matches/{mid}/confirm", headers=auth_headers(flow["token_b"]))
    assert r2.json()["status"] == "CONFIRMED"

    mine = client.get("/api/v1/class-swap/requests/me", headers=auth_headers(flow["token_a"])).json()
    assert next(x for x in mine if x["id"] == flow["req_a"]["id"])["status"] == "MATCHED"

    r3 = client.post(f"/api/v1/class-swap/matches/{mid}/complete", headers=auth_headers(flow["token_a"]))
    assert r3.json()["status"] == "COMPLETED"
    mine = client.get("/api/v1/class-swap/requests/me", headers=auth_headers(flow["token_b"])).json()
    assert next(x for x in mine if x["id"] == flow["req_b"]["id"])["status"] == "COMPLETED"


def test_outsider_cannot_read_match(client, flow, db_session):
    _, token_x = make_student(db_session, f"flow_x_{uuid.uuid4().hex[:4]}@fpt.edu.vn")
    r = client.get(f"/api/v1/class-swap/matches/{flow['match_id']}", headers=auth_headers(token_x))
    assert r.status_code == 403


def test_decline_confirmed_match_reopens_requests(client, db_session, flow):
    """A fresh pair: confirm both, then one declines → both requests are ACTIVE again."""
    student_c, token_c = make_student(db_session, f"flow_c2_{uuid.uuid4().hex[:4]}@fpt.edu.vn")
    student_d, token_d = make_student(db_session, f"flow_d2_{uuid.uuid4().hex[:4]}@fpt.edu.vn")
    classes = flow["classes"]

    def mk(token, cur, tgt):
        res = client.post(
            "/api/v1/class-swap/requests",
            json={
                "semester_id": str(flow["semester"].id),
                "course_id": str(flow["course"].id),
                "current_class_id": cur["id"],
                "target_class_id": tgt["id"],
            },
            headers=auth_headers(token),
        )
        assert res.status_code == 201, res.text
        return res.json()

    rc = mk(token_c, classes[2], classes[3])
    rd = mk(token_d, classes[3], classes[2])
    for tok, me, other in ((token_c, rc, rd), (token_d, rd, rc)):
        client.post(
            "/api/v1/class-swap/swipes",
            json={"swiper_request_id": me["id"], "target_request_id": other["id"], "action": "LIKE"},
            headers=auth_headers(tok),
        )
    matches = client.get("/api/v1/class-swap/matches", headers=auth_headers(token_c)).json()
    mid = matches[0]["id"]
    for tok in (token_c, token_d):
        client.post(f"/api/v1/class-swap/matches/{mid}/confirm", headers=auth_headers(tok))

    dec = client.post(f"/api/v1/class-swap/matches/{mid}/decline", headers=auth_headers(token_c))
    assert dec.json()["status"] == "DECLINED"
    mine = client.get("/api/v1/class-swap/requests/me", headers=auth_headers(token_d)).json()
    assert next(x for x in mine if x["id"] == rd["id"])["status"] == "ACTIVE"


def test_campus_wide_discover_shows_all_posts_in_same_campus_only(client, db_session, flow):
    from app.database.models.academic import AcademicClass, Campus, Course

    # Brand new student in CAMPUS_ID with NO active requests yet sees flow_c2 / others? Let's create a fresh active post
    _, poster_token = make_student(db_session, f"campus_post_{uuid.uuid4().hex[:4]}@fpt.edu.vn")
    _, viewer_token = make_student(db_session, f"campus_view_{uuid.uuid4().hex[:4]}@fpt.edu.vn")

    other_campus = Campus(id=uuid.uuid4(), code=f"OT{uuid.uuid4().hex[:3].upper()}", name="Other Campus")
    other_course = Course(code=f"CMP{uuid.uuid4().hex[:4]}", name="Campus Course", credits=3)
    db_session.add_all([other_campus, other_course])
    db_session.flush()

    c_other_1 = AcademicClass(
        code=f"OC1_{uuid.uuid4().hex[:4]}",
        course_id=other_course.id,
        semester_id=flow["semester"].id,
        campus_id=other_campus.id,
    )
    c_other_2 = AcademicClass(
        code=f"OC2_{uuid.uuid4().hex[:4]}",
        course_id=other_course.id,
        semester_id=flow["semester"].id,
        campus_id=other_campus.id,
    )
    db_session.add_all([c_other_1, c_other_2])
    db_session.commit()

    _, other_campus_token = make_student(
        db_session,
        f"other_camp_{uuid.uuid4().hex[:4]}@fpt.edu.vn",
        campus_id=other_campus.id,
    )

    # Post in CAMPUS_ID
    r_same = client.post(
        "/api/v1/class-swap/requests",
        json={
            "semester_id": str(flow["semester"].id),
            "course_id": str(flow["course"].id),
            "current_class_id": flow["classes"][0]["id"],
            "target_class_id": flow["classes"][1]["id"],
        },
        headers=auth_headers(poster_token),
    )
    assert r_same.status_code == 201, r_same.text

    # Post in other_campus
    r_other = client.post(
        "/api/v1/class-swap/requests",
        json={
            "semester_id": str(flow["semester"].id),
            "course_id": str(other_course.id),
            "current_class_id": str(c_other_1.id),
            "target_class_id": str(c_other_2.id),
        },
        headers=auth_headers(other_campus_token),
    )
    assert r_other.status_code == 201, r_other.text

    # Viewer in CAMPUS_ID (with 0 requests) sees same-campus post, NOT other-campus post
    disc = client.get("/api/v1/class-swap/discover", headers=auth_headers(viewer_token))
    assert disc.status_code == 200, disc.text
    ids = {x["id"] for x in disc.json()}
    assert r_same.json()["id"] in ids
    assert r_other.json()["id"] not in ids
    same_card = next(x for x in disc.json() if x["id"] == r_same.json()["id"])
    assert same_card["is_compatible"] is False
    assert same_card["for_request_id"] is None


def test_custom_class_code_requests_and_campus_isolation(client, db_session, flow):
    """Students can enter class names directly (e.g. AI21A01), without campus prefixes or room/lecturer."""
    from app.database.models.academic import AcademicClass, Campus, Course

    # Ensure default provisioned class codes do not include campus tag HN/DN
    assert all("_HN_" not in c["code"] and "_DN_" not in c["code"] for c in flow["classes"])

    other_campus = Campus(id=uuid.uuid4(), code="DN", name="Đà Nẵng")
    course = Course(code="MAI391", name="Mathematics for Machine Learning", credits=3)
    db_session.add_all([other_campus, course])
    db_session.commit()

    _, tok_hn_1 = make_student(db_session, f"mai_hn1_{uuid.uuid4().hex[:4]}@fpt.edu.vn")
    _, tok_hn_2 = make_student(db_session, f"mai_hn2_{uuid.uuid4().hex[:4]}@fpt.edu.vn")
    _, tok_dn = make_student(
        db_session,
        f"mai_dn_{uuid.uuid4().hex[:4]}@fpt.edu.vn",
        campus_id=other_campus.id,
    )

    r_hn_1 = client.post(
        "/api/v1/class-swap/requests",
        json={
            "semester_id": str(flow["semester"].id),
            "course_id": str(course.id),
            "current_class_code": "ai21a01",
            "target_class_code": "ai21a02",
        },
        headers=auth_headers(tok_hn_1),
    )
    assert r_hn_1.status_code == 201, r_hn_1.text
    d1 = r_hn_1.json()
    assert d1["current_class_code"] == "AI21A01"
    assert d1["target_class_code"] == "AI21A02"
    assert d1["lecturer_current"] is None

    # Same-campus second student swaps AI21A02 -> AI21A01
    r_hn_2 = client.post(
        "/api/v1/class-swap/requests",
        json={
            "semester_id": str(flow["semester"].id),
            "course_id": str(course.id),
            "current_class_code": "AI21A02",
            "target_class_code": "AI21A01",
        },
        headers=auth_headers(tok_hn_2),
    )
    assert r_hn_2.status_code == 201, r_hn_2.text

    # Student in DN using exact same class names AI21A02 -> AI21A01 must NOT be visible/compatible in HN
    r_dn = client.post(
        "/api/v1/class-swap/requests",
        json={
            "semester_id": str(flow["semester"].id),
            "course_id": str(course.id),
            "current_class_code": "AI21A02",
            "target_class_code": "AI21A01",
        },
        headers=auth_headers(tok_dn),
    )
    assert r_dn.status_code == 201, r_dn.text

    disc_hn = client.get("/api/v1/class-swap/discover", headers=auth_headers(tok_hn_1)).json()
    hn_ids = {item["id"] for item in disc_hn}
    assert r_hn_2.json()["id"] in hn_ids
    assert r_dn.json()["id"] not in hn_ids

    disc_dn = client.get("/api/v1/class-swap/discover", headers=auth_headers(tok_dn)).json()
    assert all(item["id"] not in {d1["id"], r_hn_2.json()["id"]} for item in disc_dn)

    # Confirm swiping HN <-> DN fails 422
    cross_swipe = client.post(
        "/api/v1/class-swap/swipes",
        json={
            "swiper_request_id": d1["id"],
            "target_request_id": r_dn.json()["id"],
            "action": "LIKE",
        },
        headers=auth_headers(tok_hn_1),
    )
    assert cross_swipe.status_code == 422


def test_open_swap_without_target_class_and_same_course_priority(client, db_session, flow):
    """Students can post only their current class, match any other class in same course, and see same-course cards first."""
    from app.database.models.academic import AcademicClass, Course

    course_main = Course(code=f"PRF{uuid.uuid4().hex[:3]}", name="Programming Fundamentals", credits=3)
    course_other = Course(code=f"SSL{uuid.uuid4().hex[:3]}", name="Academic Skills", credits=3)
    db_session.add_all([course_main, course_other])
    db_session.commit()

    cls_o1 = AcademicClass(
        code="SE2001",
        course_id=course_other.id,
        semester_id=flow["semester"].id,
        campus_id=CAMPUS_ID,
    )
    cls_o2 = AcademicClass(
        code="SE2002",
        course_id=course_other.id,
        semester_id=flow["semester"].id,
        campus_id=CAMPUS_ID,
    )
    db_session.add_all([cls_o1, cls_o2])
    db_session.commit()

    _, tok1 = make_student(db_session, f"open1_{uuid.uuid4().hex[:4]}@fpt.edu.vn")
    _, tok2 = make_student(db_session, f"open2_{uuid.uuid4().hex[:4]}@fpt.edu.vn")
    _, tok3 = make_student(db_session, f"open3_{uuid.uuid4().hex[:4]}@fpt.edu.vn")
    _, tok_other = make_student(db_session, f"open_oth_{uuid.uuid4().hex[:4]}@fpt.edu.vn")

    # 1. Create request with ONLY current_class_code (no target class)
    r1 = client.post(
        "/api/v1/class-swap/requests",
        json={
            "semester_id": str(flow["semester"].id),
            "course_id": str(course_main.id),
            "current_class_code": "SE1901",
        },
        headers=auth_headers(tok1),
    )
    assert r1.status_code == 201, r1.text
    d1 = r1.json()
    assert d1["target_class_id"] is None
    assert d1["target_class_code"] is None

    # 2. Second student posts different current class SE1902 (also open)
    r2 = client.post(
        "/api/v1/class-swap/requests",
        json={
            "semester_id": str(flow["semester"].id),
            "course_id": str(course_main.id),
            "current_class_code": "SE1902",
        },
        headers=auth_headers(tok2),
    )
    assert r2.status_code == 201, r2.text
    d2 = r2.json()

    # 3. Third student posts the SAME current class SE1901 as student 1
    r3 = client.post(
        "/api/v1/class-swap/requests",
        json={
            "semester_id": str(flow["semester"].id),
            "course_id": str(course_main.id),
            "current_class_code": "SE1901",
        },
        headers=auth_headers(tok3),
    )
    assert r3.status_code == 201, r3.text
    d3 = r3.json()

    # 4. Other course student posts AFTER student 2 so created_at is newer
    r_other = client.post(
        "/api/v1/class-swap/requests",
        json={
            "semester_id": str(flow["semester"].id),
            "course_id": str(course_other.id),
            "current_class_id": str(cls_o1.id),
            "target_class_id": str(cls_o2.id),
        },
        headers=auth_headers(tok_other),
    )
    assert r_other.status_code == 201, r_other.text

    # Same-course cards (d2, d3) appear BEFORE other-course card (r_other) in Discover
    disc1 = client.get("/api/v1/class-swap/discover", headers=auth_headers(tok1)).json()
    ids_order = [item["id"] for item in disc1]
    assert d2["id"] in ids_order
    assert d3["id"] in ids_order
    assert r_other.json()["id"] in ids_order
    assert ids_order.index(d2["id"]) < ids_order.index(r_other.json()["id"])
    assert ids_order.index(d3["id"]) < ids_order.index(r_other.json()["id"])

    d2_card = next(x for x in disc1 if x["id"] == d2["id"])
    d3_card = next(x for x in disc1 if x["id"] == d3["id"])
    assert d2_card["is_compatible"] is True
    assert d2_card["is_same_course"] is True
    assert d3_card["is_compatible"] is False
    assert d3_card["is_same_course"] is True

    # Swiping same-class student (d1 -> d3) fails 422
    same_cls_swipe = client.post(
        "/api/v1/class-swap/swipes",
        json={
            "swiper_request_id": d1["id"],
            "target_request_id": d3["id"],
            "action": "LIKE",
        },
        headers=auth_headers(tok1),
    )
    assert same_cls_swipe.status_code == 422

    # Mutual LIKE between d1 (SE1901) and d2 (SE1902) creates a Match
    s1 = client.post(
        "/api/v1/class-swap/swipes",
        json={
            "swiper_request_id": d1["id"],
            "target_request_id": d2["id"],
            "action": "LIKE",
        },
        headers=auth_headers(tok1),
    )
    assert s1.status_code == 200, s1.text
    assert s1.json()["match_created"] is False

    s2 = client.post(
        "/api/v1/class-swap/swipes",
        json={
            "swiper_request_id": d2["id"],
            "target_request_id": d1["id"],
            "action": "LIKE",
        },
        headers=auth_headers(tok2),
    )
    assert s2.status_code == 200, s2.text
    assert s2.json()["match_created"] is True
    assert s2.json()["match"]["my_class_code"] == "SE1902"
    assert s2.json()["match"]["partner_class_code"] == "SE1901"


def test_per_day_schedules_are_stored_and_rendered(client, db_session, flow):
    """Each study day can have its own slot; days sharing a slot are merged in the text."""
    from app.database.models.academic import Course

    course = Course(code=f"PDS{uuid.uuid4().hex[:3]}", name="Per-day slots", credits=3)
    db_session.add(course)
    db_session.commit()
    _, tok = make_student(db_session, f"pds_{uuid.uuid4().hex[:4]}@fpt.edu.vn")

    r = client.post(
        "/api/v1/class-swap/requests",
        json={
            "semester_id": str(flow["semester"].id),
            "course_id": str(course.id),
            "current_class_code": "PDS1901",
            "current_day_of_week": "Thứ 2 & Thứ 4",
            "current_slot": "Slot 1 (07:00 - 09:15)",
            "current_schedules": [
                {"day_of_week": "Thứ 2", "slot": "Slot 1 (07:00 - 09:15)"},
                {"day_of_week": "Thứ 4", "slot": "Slot 1 (07:00 - 09:15)"},
                {"day_of_week": "Thứ 6", "slot": "Slot 3 (12:30 - 14:45)"},
            ],
            "target_class_code": "PDS1902",
            "target_schedules": [
                {"day_of_week": "Thứ 3", "slot": "Slot 2 (09:30 - 11:45)"},
            ],
        },
        headers=auth_headers(tok),
    )
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["current_schedule_text"] == (
        "Thứ 2 & Thứ 4 • Slot 1 (07:00 - 09:15); Thứ 6 • Slot 3 (12:30 - 14:45)"
    )
    assert body["target_schedule_text"] == "Thứ 3 • Slot 2 (09:30 - 11:45)"

    tt = client.get("/api/v1/class-swap/timetable", headers=auth_headers(tok))
    assert tt.status_code == 200, tt.text
    days = {(e["day_key"], e["slot_key"]) for e in tt.json() if e["class_code"] == "PDS1901"}
    assert days == {("T2", "SLOT_1"), ("T4", "SLOT_1"), ("T6", "SLOT_3")}

    mine = client.get("/api/v1/class-swap/requests/me", headers=auth_headers(tok))
    assert mine.status_code == 200, mine.text
