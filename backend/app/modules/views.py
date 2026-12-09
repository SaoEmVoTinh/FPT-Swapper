"""
Presentation helpers: turn raw ORM rows into viewer-friendly API responses.

These helpers only read from the database (no commits) and never import any
service module, so routers *and* services can both use them without cycles.
"""

import uuid

from sqlalchemy import func, or_
from sqlalchemy.orm import Session, aliased, selectinload

from app.common.enums import ConversationSourceType, ConversationType, MatchStatus
from app.database.models.academic import AcademicClass, Campus, Course, Semester
from app.database.models.communication import Conversation, ConversationMember, Message
from app.database.models.identity import Student
from app.database.models.matching import Match, MatchReview, MatchingRequest, ThreeWaySwapProposal
from app.modules.chat.schemas import ConversationMatchSummary, ConversationResponse
from app.modules.class_swap.schemas import RequestResponse
from app.modules.matching.conflicts import (
    detect_schedule_conflict,
    detect_schedule_conflict_from_held,
    preload_held_classes,
)
from app.modules.matching.schemas import DiscoverItem, MatchResponse


def schedule_text(cls: AcademicClass | None) -> str:
    if cls is None or not cls.schedules:
        return "Theo TKB trường (FAP)"
    # Merge days that share the same slot: "Thứ 2 & Thứ 4 • Slot 1 (..); Thứ 6 • Slot 3 (..)"
    groups: dict[str, list[str]] = {}
    for s in cls.schedules:
        groups.setdefault(s.slot, []).append(s.day_of_week)
    return "; ".join(f"{' & '.join(days)} • {slot}" for slot, days in groups.items())


def _student_display_name(student: Student | None) -> str:
    if student is None:
        return "Sinh viên"
    if student.profile and student.profile.full_name:
        return student.profile.full_name
    return student.student_code


def display_name(db: Session, student_id: uuid.UUID) -> str:
    return _student_display_name(db.get(Student, student_id))


def _campus_name(db: Session, campus_id: uuid.UUID | None) -> str | None:
    if campus_id is None:
        return None
    campus = db.get(Campus, campus_id)
    return campus.name if campus else None


def _is_vovinam(course: Course | None) -> bool:
    return bool(course and course.code.strip().upper().startswith("VOV"))


# ───────────────────────── Swap request ─────────────────────────

def request_view(db: Session, req: MatchingRequest) -> RequestResponse:
    course = db.get(Course, req.course_id)
    semester = db.get(Semester, req.semester_id)
    current = db.get(AcademicClass, req.current_class_id) if req.current_class_id else None
    target = db.get(AcademicClass, req.target_class_id) if req.target_class_id else None
    student = db.get(Student, req.student_id) if current is None and target is None else None
    campus_id = (
        current.campus_id
        if current
        else (target.campus_id if target else (student.campus_id if student else None))
    )
    return RequestResponse(
        id=req.id,
        student_id=req.student_id,
        semester_id=req.semester_id,
        course_id=req.course_id,
        current_class_id=req.current_class_id,
        target_class_id=req.target_class_id,
        note=req.note,
        expires_at=req.expires_at,
        status=req.status,
        created_at=req.created_at,
        updated_at=req.updated_at,
        course_code=course.code if course else None,
        course_name=course.name if course else None,
        semester_name=semester.name if semester else None,
        campus_id=campus_id,
        campus_name=_campus_name(db, campus_id),
        current_class_code=current.code if current else None,
        current_schedule_text=schedule_text(current) if current else None,
        target_class_code=target.code if target else None,
        target_schedule_text=schedule_text(target) if target else None,
        lecturer_current=None,
        schedule_conflict_warning=detect_schedule_conflict(
            db, req.student_id, target, exclude_request_id=req.id
        ),
    )


def request_views_bulk(
    db: Session,
    reqs: list[MatchingRequest],
    student_id: uuid.UUID | None = None,
) -> list[RequestResponse]:
    if not reqs:
        return []

    course_ids = {r.course_id for r in reqs}
    semester_ids = {r.semester_id for r in reqs}
    class_ids = {r.current_class_id for r in reqs if r.current_class_id is not None} | {
        r.target_class_id for r in reqs if r.target_class_id is not None
    }

    courses_by_id = (
        {c.id: c for c in db.query(Course).filter(Course.id.in_(course_ids)).all()}
        if course_ids
        else {}
    )
    semesters_by_id = (
        {s.id: s for s in db.query(Semester).filter(Semester.id.in_(semester_ids)).all()}
        if semester_ids
        else {}
    )
    classes_by_id = (
        {
            c.id: c
            for c in db.query(AcademicClass)
            .options(selectinload(AcademicClass.schedules))
            .filter(AcademicClass.id.in_(class_ids))
            .all()
        }
        if class_ids
        else {}
    )
    campus_ids = {c.campus_id for c in classes_by_id.values()}
    campuses_by_id = (
        {c.id: c for c in db.query(Campus).filter(Campus.id.in_(campus_ids)).all()}
        if campus_ids
        else {}
    )

    owner_id = student_id
    if owner_id is None:
        unique_owners = {r.student_id for r in reqs}
        if len(unique_owners) == 1:
            owner_id = next(iter(unique_owners))

    held = preload_held_classes(db, owner_id) if owner_id is not None else None

    out: list[RequestResponse] = []
    for req in reqs:
        course = courses_by_id.get(req.course_id)
        semester = semesters_by_id.get(req.semester_id)
        current = classes_by_id.get(req.current_class_id) if req.current_class_id else None
        target = classes_by_id.get(req.target_class_id) if req.target_class_id else None
        req_campus_id = current.campus_id if current else (target.campus_id if target else None)
        campus = campuses_by_id.get(req_campus_id) if req_campus_id else None

        if target is None or not target.schedules:
            sched_warning = None
        elif held is not None and req.student_id == owner_id:
            sched_warning = detect_schedule_conflict_from_held(
                held, target, _is_vovinam(course), exclude_request_id=req.id
            )
        else:
            sched_warning = detect_schedule_conflict(
                db, req.student_id, target, exclude_request_id=req.id
            )

        out.append(
            RequestResponse(
                id=req.id,
                student_id=req.student_id,
                semester_id=req.semester_id,
                course_id=req.course_id,
                current_class_id=req.current_class_id,
                target_class_id=req.target_class_id,
                note=req.note,
                expires_at=req.expires_at,
                status=req.status,
                created_at=req.created_at,
                updated_at=req.updated_at,
                course_code=course.code if course else None,
                course_name=course.name if course else None,
                semester_name=semester.name if semester else None,
                campus_id=req_campus_id,
                campus_name=campus.name if campus else None,
                current_class_code=current.code if current else None,
                current_schedule_text=schedule_text(current) if current else None,
                target_class_code=target.code if target else None,
                target_schedule_text=schedule_text(target) if target else None,
                lecturer_current=None,
                schedule_conflict_warning=sched_warning,
            )
        )
    return out


# ───────────────────────── Discover card ─────────────────────────

def discover_view(
    db: Session,
    candidate: MatchingRequest,
    mine: MatchingRequest | None,
    reciprocal_ready: bool,
    has_course_conflict: bool = False,
    viewer_id: uuid.UUID | None = None,
    is_same_course: bool = False,
) -> DiscoverItem:
    student = db.get(Student, candidate.student_id)
    profile = student.profile if student else None
    course = db.get(Course, candidate.course_id)
    semester = db.get(Semester, candidate.semester_id)
    current = db.get(AcademicClass, candidate.current_class_id) if candidate.current_class_id else None
    target = db.get(AcademicClass, candidate.target_class_id) if candidate.target_class_id else None
    campus_id = (
        current.campus_id
        if current
        else (target.campus_id if target else (student.campus_id if student else None))
    )
    code = student.student_code if student else ""
    sched_warning = (
        detect_schedule_conflict(
            db,
            viewer_id,
            current,
            exclude_request_id=mine.id if mine else None,
        )
        if viewer_id is not None
        else None
    )
    return DiscoverItem(
        id=candidate.id,
        student_id=candidate.student_id,
        semester_id=candidate.semester_id,
        course_id=candidate.course_id,
        current_class_id=candidate.current_class_id,
        target_class_id=candidate.target_class_id,
        note=candidate.note,
        status=candidate.status,
        for_request_id=mine.id if mine else None,
        is_compatible=mine is not None,
        is_same_course=is_same_course or (mine is not None),
        has_course_conflict=has_course_conflict,
        campus_id=campus_id,
        student_display_name=_student_display_name(student),
        student_code_masked=(code[:4] + "****") if code else "****",
        student_class_name=profile.class_name if profile else None,
        major=profile.major if profile else None,
        campus_name=_campus_name(db, campus_id),
        semester_name=semester.name if semester else None,
        course_code=course.code if course else None,
        course_name=course.name if course else None,
        current_class_code=current.code if current else None,
        current_schedule_text=schedule_text(current) if current else None,
        target_class_code=target.code if target else None,
        target_schedule_text=schedule_text(target) if target else None,
        lecturer_current=None,
        is_reciprocal_ready=reciprocal_ready,
        schedule_conflict_warning=sched_warning,
        student_trust_score=float(profile.trust_score) if profile else 5.0,
        student_completed_swaps=int(profile.completed_swaps_count) if profile else 0,
    )


def discover_views_bulk(
    db: Session,
    entries: list[tuple[MatchingRequest, MatchingRequest | None, bool, bool, bool]],
    viewer_id: uuid.UUID | None = None,
) -> list[DiscoverItem]:
    if not entries:
        return []

    candidates = [e[0] for e in entries]
    student_ids = {c.student_id for c in candidates}
    course_ids = {c.course_id for c in candidates}
    semester_ids = {c.semester_id for c in candidates}
    class_ids = {c.current_class_id for c in candidates if c.current_class_id is not None} | {
        c.target_class_id for c in candidates if c.target_class_id is not None
    }

    students_by_id = (
        {
            s.id: s
            for s in db.query(Student)
            .options(selectinload(Student.profile))
            .filter(Student.id.in_(student_ids))
            .all()
        }
        if student_ids
        else {}
    )
    courses_by_id = (
        {c.id: c for c in db.query(Course).filter(Course.id.in_(course_ids)).all()}
        if course_ids
        else {}
    )
    semesters_by_id = (
        {s.id: s for s in db.query(Semester).filter(Semester.id.in_(semester_ids)).all()}
        if semester_ids
        else {}
    )
    classes_by_id = (
        {
            c.id: c
            for c in db.query(AcademicClass)
            .options(selectinload(AcademicClass.schedules))
            .filter(AcademicClass.id.in_(class_ids))
            .all()
        }
        if class_ids
        else {}
    )
    campus_ids = {c.campus_id for c in classes_by_id.values()} | {
        s.campus_id for s in students_by_id.values() if s.campus_id is not None
    }
    campuses_by_id = (
        {c.id: c for c in db.query(Campus).filter(Campus.id.in_(campus_ids)).all()}
        if campus_ids
        else {}
    )

    held = preload_held_classes(db, viewer_id) if viewer_id is not None else []

    items: list[DiscoverItem] = []
    for candidate, mine, reciprocal_ready, has_course_conflict, is_same_course in entries:
        student = students_by_id.get(candidate.student_id)
        profile = student.profile if student else None
        course = courses_by_id.get(candidate.course_id)
        semester = semesters_by_id.get(candidate.semester_id)
        current = classes_by_id.get(candidate.current_class_id) if candidate.current_class_id else None
        target = classes_by_id.get(candidate.target_class_id) if candidate.target_class_id else None
        cand_campus_id = (
            current.campus_id
            if current
            else (target.campus_id if target else (student.campus_id if student else None))
        )
        campus = campuses_by_id.get(cand_campus_id) if cand_campus_id else None
        code = student.student_code if student else ""

        sched_warning = (
            detect_schedule_conflict_from_held(
                held,
                current,
                _is_vovinam(course),
                exclude_request_id=mine.id if mine else None,
            )
            if viewer_id is not None
            else None
        )

        items.append(
            DiscoverItem(
                id=candidate.id,
                student_id=candidate.student_id,
                semester_id=candidate.semester_id,
                course_id=candidate.course_id,
                current_class_id=candidate.current_class_id,
                target_class_id=candidate.target_class_id,
                note=candidate.note,
                status=candidate.status,
                for_request_id=mine.id if mine else None,
                is_compatible=mine is not None,
                is_same_course=is_same_course or (mine is not None),
                has_course_conflict=has_course_conflict,
                campus_id=cand_campus_id,
                student_display_name=_student_display_name(student),
                student_code_masked=(code[:4] + "****") if code else "****",
                student_class_name=profile.class_name if profile else None,
                major=profile.major if profile else None,
                campus_name=campus.name if campus else None,
                semester_name=semester.name if semester else None,
                course_code=course.code if course else None,
                course_name=course.name if course else None,
                current_class_code=current.code if current else None,
                current_schedule_text=schedule_text(current) if current else None,
                target_class_code=target.code if target else None,
                target_schedule_text=schedule_text(target) if target else None,
                lecturer_current=None,
                is_reciprocal_ready=reciprocal_ready,
                schedule_conflict_warning=sched_warning,
                student_trust_score=float(profile.trust_score) if profile else 5.0,
                student_completed_swaps=int(profile.completed_swaps_count) if profile else 0,
            )
        )
    return items


# ───────────────────────── Match ─────────────────────────

def find_direct_conversation_between(
    db: Session, student_a_id: uuid.UUID, student_b_id: uuid.UUID
) -> Conversation | None:
    m1 = aliased(ConversationMember)
    m2 = aliased(ConversationMember)
    return (
        db.query(Conversation)
        .join(m1, (m1.conversation_id == Conversation.id) & (m1.student_id == student_a_id))
        .join(m2, (m2.conversation_id == Conversation.id) & (m2.student_id == student_b_id))
        .filter(Conversation.conversation_type == ConversationType.DIRECT)
        .order_by(Conversation.updated_at.desc())
        .first()
    )


def find_match_conversation(db: Session, match_id: uuid.UUID) -> Conversation | None:
    return (
        db.query(Conversation)
        .filter(
            Conversation.source_type == ConversationSourceType.CLASS_SWAP,
            Conversation.source_id == match_id,
        )
        .first()
    )


def match_view(db: Session, match: Match, viewer_id: uuid.UUID) -> MatchResponse:
    low = db.get(MatchingRequest, match.request_low_id)
    high = db.get(MatchingRequest, match.request_high_id)
    if low is not None and low.student_id == viewer_id:
        mine, partner = low, high
    else:
        mine, partner = high, low

    viewer_is_a = match.student_a_id == viewer_id
    my_confirmed = match.student_a_confirmed if viewer_is_a else match.student_b_confirmed
    partner_confirmed = match.student_b_confirmed if viewer_is_a else match.student_a_confirmed

    course = db.get(Course, mine.course_id) if mine else None
    semester = db.get(Semester, mine.semester_id) if mine else None
    my_class = db.get(AcademicClass, mine.current_class_id) if (mine and mine.current_class_id) else None
    partner_class = (
        db.get(AcademicClass, partner.current_class_id)
        if (partner and partner.current_class_id)
        else None
    )
    conversation = find_match_conversation(db, match.id) or find_direct_conversation_between(
        db, match.student_a_id, match.student_b_id
    )

    partner_student_id = partner.student_id if partner else (
        match.student_b_id if viewer_is_a else match.student_a_id
    )
    partner_student = db.get(Student, partner_student_id) if partner_student_id else None
    partner_profile = partner_student.profile if partner_student else None
    is_match_revealed = match.status in (MatchStatus.CONFIRMED, MatchStatus.COMPLETED)
    reveal_contact = bool(
        is_match_revealed
        and partner_profile is not None
        and partner_profile.share_contact_after_match
    )
    reveal_email = reveal_contact
    reveal_student_code = reveal_contact
    my_review_submitted = (
        db.query(MatchReview.id)
        .filter(MatchReview.match_id == match.id, MatchReview.reviewer_id == viewer_id)
        .first()
        is not None
    )
    sched_warning = (
        detect_schedule_conflict(
            db,
            viewer_id,
            partner_class,
            exclude_request_id=mine.id if mine else None,
        )
        if partner_class is not None
        else None
    )

    return MatchResponse(
        id=match.id,
        request_low_id=match.request_low_id,
        request_high_id=match.request_high_id,
        student_a_id=match.student_a_id,
        student_b_id=match.student_b_id,
        status=match.status,
        student_a_confirmed=match.student_a_confirmed,
        student_b_confirmed=match.student_b_confirmed,
        created_at=match.created_at,
        updated_at=match.updated_at,
        my_request_id=mine.id if mine else None,
        partner_request_id=partner.id if partner else None,
        partner_id=partner_student_id,
        partner_name=_student_display_name(partner_student) if partner else None,
        partner_campus=_campus_name(db, partner_class.campus_id if partner_class else None),
        course_code=course.code if course else None,
        course_name=course.name if course else None,
        semester_name=semester.name if semester else None,
        my_class_code=my_class.code if my_class else None,
        partner_class_code=partner_class.code if partner_class else None,
        my_confirmed=my_confirmed,
        partner_confirmed=partner_confirmed,
        conversation_id=conversation.id if conversation else None,
        confirm_deadline_at=match.confirm_deadline_at,
        partner_email=None,
        partner_student_code=None,
        partner_trust_score=float(partner_profile.trust_score) if partner_profile else 5.0,
        partner_completed_swaps=int(partner_profile.completed_swaps_count) if partner_profile else 0,
        partner_no_shows=int(partner_profile.no_show_count) if partner_profile else 0,
        my_review_submitted=my_review_submitted,
        schedule_conflict_warning=sched_warning,
    )


def match_views_bulk(
    db: Session,
    matches: list[Match],
    viewer_id: uuid.UUID,
) -> list[MatchResponse]:
    if not matches:
        return []

    req_ids = {m.request_low_id for m in matches} | {m.request_high_id for m in matches}
    reqs_by_id = (
        {r.id: r for r in db.query(MatchingRequest).filter(MatchingRequest.id.in_(req_ids)).all()}
        if req_ids
        else {}
    )

    course_ids = {r.course_id for r in reqs_by_id.values()}
    semester_ids = {r.semester_id for r in reqs_by_id.values()}
    class_ids = {r.current_class_id for r in reqs_by_id.values() if r.current_class_id is not None}
    partner_ids = {
        m.student_b_id if m.student_a_id == viewer_id else m.student_a_id
        for m in matches
    }
    for r in reqs_by_id.values():
        if r.student_id != viewer_id:
            partner_ids.add(r.student_id)

    match_ids = [m.id for m in matches]

    courses_by_id = (
        {c.id: c for c in db.query(Course).filter(Course.id.in_(course_ids)).all()}
        if course_ids
        else {}
    )
    semesters_by_id = (
        {s.id: s for s in db.query(Semester).filter(Semester.id.in_(semester_ids)).all()}
        if semester_ids
        else {}
    )
    classes_by_id = (
        {
            c.id: c
            for c in db.query(AcademicClass)
            .options(selectinload(AcademicClass.schedules))
            .filter(AcademicClass.id.in_(class_ids))
            .all()
        }
        if class_ids
        else {}
    )
    campus_ids = {c.campus_id for c in classes_by_id.values()}
    campuses_by_id = (
        {c.id: c for c in db.query(Campus).filter(Campus.id.in_(campus_ids)).all()}
        if campus_ids
        else {}
    )
    students_by_id = (
        {
            s.id: s
            for s in db.query(Student)
            .options(selectinload(Student.profile))
            .filter(Student.id.in_(partner_ids))
            .all()
        }
        if partner_ids
        else {}
    )
    convs_by_match_id = {
        c.source_id: c
        for c in db.query(Conversation)
        .filter(
            Conversation.source_type == ConversationSourceType.CLASS_SWAP,
            Conversation.source_id.in_(match_ids),
        )
        .all()
    }
    direct_conv_by_partner: dict[uuid.UUID, Conversation] = {}
    if partner_ids:
        viewer_direct_convs = (
            db.query(Conversation)
            .options(selectinload(Conversation.members))
            .join(ConversationMember, ConversationMember.conversation_id == Conversation.id)
            .filter(
                ConversationMember.student_id == viewer_id,
                Conversation.conversation_type == ConversationType.DIRECT,
            )
            .order_by(Conversation.updated_at.desc())
            .all()
        )
        for c in viewer_direct_convs:
            pid = next((m.student_id for m in c.members if m.student_id != viewer_id), None)
            if pid is not None and pid not in direct_conv_by_partner:
                direct_conv_by_partner[pid] = c
    reviewed_match_ids = {
        row[0]
        for row in db.query(MatchReview.match_id)
        .filter(
            MatchReview.match_id.in_(match_ids),
            MatchReview.reviewer_id == viewer_id,
        )
        .all()
    }

    held = preload_held_classes(db, viewer_id)

    out: list[MatchResponse] = []
    for match in matches:
        low = reqs_by_id.get(match.request_low_id)
        high = reqs_by_id.get(match.request_high_id)
        if low is not None and low.student_id == viewer_id:
            mine, partner = low, high
        else:
            mine, partner = high, low

        viewer_is_a = match.student_a_id == viewer_id
        my_confirmed = match.student_a_confirmed if viewer_is_a else match.student_b_confirmed
        partner_confirmed = match.student_b_confirmed if viewer_is_a else match.student_a_confirmed

        course = courses_by_id.get(mine.course_id) if mine else None
        semester = semesters_by_id.get(mine.semester_id) if mine else None
        my_class = (
            classes_by_id.get(mine.current_class_id) if (mine and mine.current_class_id) else None
        )
        partner_class = (
            classes_by_id.get(partner.current_class_id)
            if (partner and partner.current_class_id)
            else None
        )
        partner_campus = campuses_by_id.get(partner_class.campus_id) if partner_class else None
        partner_student_id = (
            partner.student_id
            if partner
            else (match.student_b_id if viewer_is_a else match.student_a_id)
        )
        conversation = convs_by_match_id.get(match.id) or (
            direct_conv_by_partner.get(partner_student_id) if partner_student_id else None
        )
        partner_student = students_by_id.get(partner_student_id) if partner_student_id else None
        partner_profile = partner_student.profile if partner_student else None
        is_match_revealed = match.status in (MatchStatus.CONFIRMED, MatchStatus.COMPLETED)
        reveal_contact = bool(
            is_match_revealed
            and partner_profile is not None
            and partner_profile.share_contact_after_match
        )
        sched_warning = (
            detect_schedule_conflict_from_held(
                held,
                partner_class,
                _is_vovinam(course),
                exclude_request_id=mine.id if mine else None,
            )
            if partner_class is not None
            else None
        )

        out.append(
            MatchResponse(
                id=match.id,
                request_low_id=match.request_low_id,
                request_high_id=match.request_high_id,
                student_a_id=match.student_a_id,
                student_b_id=match.student_b_id,
                status=match.status,
                student_a_confirmed=match.student_a_confirmed,
                student_b_confirmed=match.student_b_confirmed,
                created_at=match.created_at,
                updated_at=match.updated_at,
                my_request_id=mine.id if mine else None,
                partner_request_id=partner.id if partner else None,
                partner_id=partner_student_id,
                partner_name=_student_display_name(partner_student) if partner else None,
                partner_campus=partner_campus.name if partner_campus else None,
                course_code=course.code if course else None,
                course_name=course.name if course else None,
                semester_name=semester.name if semester else None,
                my_class_code=my_class.code if my_class else None,
                partner_class_code=partner_class.code if partner_class else None,
                my_confirmed=my_confirmed,
                partner_confirmed=partner_confirmed,
                conversation_id=conversation.id if conversation else None,
                confirm_deadline_at=match.confirm_deadline_at,
                partner_email=None,
                partner_student_code=None,
                partner_trust_score=float(partner_profile.trust_score) if partner_profile else 5.0,
                partner_completed_swaps=(
                    int(partner_profile.completed_swaps_count) if partner_profile else 0
                ),
                partner_no_shows=int(partner_profile.no_show_count) if partner_profile else 0,
                my_review_submitted=match.id in reviewed_match_ids,
                schedule_conflict_warning=sched_warning,
            )
        )
    return out


# ───────────────────────── Conversation ─────────────────────────

def conversation_view(db: Session, conv: Conversation, viewer_id: uuid.UUID) -> ConversationResponse:
    base = {
        "id": conv.id,
        "status": conv.status,
        "created_at": conv.created_at,
        "updated_at": conv.updated_at,
    }

    is_group = conv.conversation_type == ConversationType.GROUP
    partner_id = (
        None
        if is_group
        else next((m.student_id for m in conv.members if m.student_id != viewer_id), None)
    )
    partner_student = (
        db.query(Student)
        .options(selectinload(Student.profile))
        .filter(Student.id == partner_id)
        .first()
        if partner_id
        else None
    )
    partner_name = _student_display_name(partner_student) if partner_id else None
    partner_avatar_url = (
        partner_student.profile.avatar_url
        if partner_student and partner_student.profile
        else None
    )

    last = (
        db.query(Message)
        .filter(Message.conversation_id == conv.id)
        .order_by(Message.created_at.desc())
        .first()
    )
    base["last_message"] = last.content if last else None
    base["last_message_at"] = last.created_at if last else None
    base["last_message_sender_id"] = last.sender_id if last else None
    other_reads = [
        m.last_read_at
        for m in conv.members
        if m.student_id != viewer_id and m.last_read_at is not None
    ]
    base["partner_last_read_at"] = max(other_reads) if other_reads else None
    base["partner_id"] = partner_id
    base["partner_name"] = partner_name
    base["partner_avatar_url"] = partner_avatar_url

    if conv.source_type == ConversationSourceType.CLASS_SWAP:
        pair_matches: list[Match] = []
        if not is_group and partner_id is not None:
            pair_matches = (
                db.query(Match)
                .filter(
                    or_(
                        (Match.student_a_id == viewer_id) & (Match.student_b_id == partner_id),
                        (Match.student_a_id == partner_id) & (Match.student_b_id == viewer_id),
                    )
                )
                .order_by(Match.created_at.desc())
                .all()
            )
            status_rank = {
                MatchStatus.PENDING_CONFIRMATION: 0,
                MatchStatus.CONFIRMED: 1,
                MatchStatus.COMPLETED: 2,
                MatchStatus.EXPIRED: 3,
                MatchStatus.DECLINED: 4,
            }
            pair_matches.sort(key=lambda m: (status_rank.get(m.status, 9), -m.created_at.timestamp()))

        if pair_matches:
            summaries: list[ConversationMatchSummary] = []
            primary_mv = None
            for idx, m in enumerate(pair_matches):
                mv = match_view(db, m, viewer_id)
                if idx == 0:
                    primary_mv = mv
                summaries.append(
                    ConversationMatchSummary(
                        match_id=m.id,
                        course_code=mv.course_code,
                        my_class_code=mv.my_class_code,
                        partner_class_code=mv.partner_class_code,
                        match_status=m.status.value,
                    )
                )
            base.update(
                match_id=pair_matches[0].id,
                partner_name=(primary_mv.partner_name if primary_mv else None) or partner_name,
                course_code=primary_mv.course_code if primary_mv else None,
                my_class_code=primary_mv.my_class_code if primary_mv else None,
                partner_class_code=primary_mv.partner_class_code if primary_mv else None,
                match_status=pair_matches[0].status.value,
                matches=summaries,
            )
        else:
            match = db.get(Match, conv.source_id)
            if match is not None:
                mv = match_view(db, match, viewer_id)
                base.update(
                    match_id=match.id,
                    partner_name=mv.partner_name or partner_name,
                    course_code=mv.course_code,
                    my_class_code=mv.my_class_code,
                    partner_class_code=mv.partner_class_code,
                    match_status=match.status.value,
                    matches=[
                        ConversationMatchSummary(
                            match_id=match.id,
                            course_code=mv.course_code,
                            my_class_code=mv.my_class_code,
                            partner_class_code=mv.partner_class_code,
                            match_status=match.status.value,
                        )
                    ],
                )
            else:
                proposal = db.get(ThreeWaySwapProposal, conv.source_id)
                if proposal is not None:
                    course = db.get(Course, proposal.course_id)
                    base.update(
                        match_id=proposal.id,
                        partner_name="Nhóm đổi 3 bên (A→B→C→A)",
                        course_code=course.code if course else None,
                        my_class_code="Nhóm 3 bên",
                        partner_class_code="A→B→C→A",
                        match_status=proposal.status.value,
                    )
    return ConversationResponse(**base)


def conversation_views_bulk(
    db: Session,
    convs: list[Conversation],
    viewer_id: uuid.UUID,
) -> list[ConversationResponse]:
    if not convs:
        return []

    conv_ids = [c.id for c in convs]

    # 1. Batch-fetch latest message per conversation
    latest_subq = (
        db.query(
            Message.conversation_id.label("conv_id"),
            func.max(Message.created_at).label("max_created_at"),
        )
        .filter(Message.conversation_id.in_(conv_ids))
        .group_by(Message.conversation_id)
        .subquery()
    )
    latest_msgs = (
        db.query(Message)
        .join(
            latest_subq,
            (Message.conversation_id == latest_subq.c.conv_id)
            & (Message.created_at == latest_subq.c.max_created_at),
        )
        .all()
    )
    last_msg_by_conv: dict[uuid.UUID, Message] = {}
    for m in latest_msgs:
        last_msg_by_conv.setdefault(m.conversation_id, m)

    # 2. Batch-fetch Match / ThreeWaySwapProposal sources
    swap_source_ids = [
        c.source_id for c in convs if c.source_type == ConversationSourceType.CLASS_SWAP
    ]
    matches_by_id: dict[uuid.UUID, Match] = (
        {m.id: m for m in db.query(Match).filter(Match.id.in_(swap_source_ids)).all()}
        if swap_source_ids
        else {}
    )
    unmatched_source_ids = [sid for sid in swap_source_ids if sid not in matches_by_id]
    proposals_by_id: dict[uuid.UUID, ThreeWaySwapProposal] = (
        {
            p.id: p
            for p in db.query(ThreeWaySwapProposal)
            .filter(ThreeWaySwapProposal.id.in_(unmatched_source_ids))
            .all()
        }
        if unmatched_source_ids
        else {}
    )

    # 3. Batch-fetch all matches per partner, MatchingRequests, Courses, AcademicClasses, and Students
    direct_partner_ids: set[uuid.UUID] = set()
    for c in convs:
        if c.conversation_type != ConversationType.GROUP:
            pid = next((m.student_id for m in c.members if m.student_id != viewer_id), None)
            if pid is not None:
                direct_partner_ids.add(pid)

    pair_matches_by_partner: dict[uuid.UUID, list[Match]] = {}
    if direct_partner_ids:
        all_pair_matches = (
            db.query(Match)
            .filter(
                or_(
                    (Match.student_a_id == viewer_id) & (Match.student_b_id.in_(direct_partner_ids)),
                    (Match.student_b_id == viewer_id) & (Match.student_a_id.in_(direct_partner_ids)),
                )
            )
            .order_by(Match.created_at.desc())
            .all()
        )
        status_rank = {
            MatchStatus.PENDING_CONFIRMATION: 0,
            MatchStatus.CONFIRMED: 1,
            MatchStatus.COMPLETED: 2,
            MatchStatus.EXPIRED: 3,
            MatchStatus.DECLINED: 4,
        }
        for pm in all_pair_matches:
            pid = pm.student_b_id if pm.student_a_id == viewer_id else pm.student_a_id
            pair_matches_by_partner.setdefault(pid, []).append(pm)
            matches_by_id.setdefault(pm.id, pm)
        for pid, plist in pair_matches_by_partner.items():
            plist.sort(key=lambda m: (status_rank.get(m.status, 9), -m.created_at.timestamp()))

    req_ids: set[uuid.UUID] = set()
    for match in matches_by_id.values():
        req_ids.add(match.request_low_id)
        req_ids.add(match.request_high_id)
    reqs_by_id = (
        {r.id: r for r in db.query(MatchingRequest).filter(MatchingRequest.id.in_(req_ids)).all()}
        if req_ids
        else {}
    )

    course_ids = {r.course_id for r in reqs_by_id.values()} | {
        p.course_id for p in proposals_by_id.values()
    }
    class_ids = {r.current_class_id for r in reqs_by_id.values() if r.current_class_id is not None}

    partner_ids: set[uuid.UUID] = set(direct_partner_ids)
    for r in reqs_by_id.values():
        if r.student_id != viewer_id:
            partner_ids.add(r.student_id)

    courses_by_id = (
        {c.id: c for c in db.query(Course).filter(Course.id.in_(course_ids)).all()}
        if course_ids
        else {}
    )
    classes_by_id = (
        {c.id: c for c in db.query(AcademicClass).filter(AcademicClass.id.in_(class_ids)).all()}
        if class_ids
        else {}
    )
    students_by_id = (
        {
            s.id: s
            for s in db.query(Student)
            .options(selectinload(Student.profile))
            .filter(Student.id.in_(partner_ids))
            .all()
        }
        if partner_ids
        else {}
    )

    out: list[ConversationResponse] = []
    for conv in convs:
        is_group = conv.conversation_type == ConversationType.GROUP
        partner_id = (
            None
            if is_group
            else next((m.student_id for m in conv.members if m.student_id != viewer_id), None)
        )
        partner_student = students_by_id.get(partner_id) if partner_id else None
        partner_name = (
            _student_display_name(partner_student)
            if partner_id
            else None
        )
        partner_avatar_url = (
            partner_student.profile.avatar_url
            if partner_student and partner_student.profile
            else None
        )

        last = last_msg_by_conv.get(conv.id)
        other_reads = [
            m.last_read_at
            for m in conv.members
            if m.student_id != viewer_id and m.last_read_at is not None
        ]

        base: dict = {
            "id": conv.id,
            "status": conv.status,
            "created_at": conv.created_at,
            "updated_at": conv.updated_at,
            "last_message": last.content if last else None,
            "last_message_at": last.created_at if last else None,
            "last_message_sender_id": last.sender_id if last else None,
            "partner_last_read_at": max(other_reads) if other_reads else None,
            "partner_id": partner_id,
            "partner_name": partner_name,
            "partner_avatar_url": partner_avatar_url,
        }

        if conv.source_type == ConversationSourceType.CLASS_SWAP:
            related_matches = (
                pair_matches_by_partner.get(partner_id, [])
                if (not is_group and partner_id is not None)
                else []
            )
            if not related_matches:
                single_match = matches_by_id.get(conv.source_id)
                if single_match is not None:
                    related_matches = [single_match]

            if related_matches:
                summaries: list[ConversationMatchSummary] = []
                primary_partner_name = None
                for idx, m in enumerate(related_matches):
                    low = reqs_by_id.get(m.request_low_id)
                    high = reqs_by_id.get(m.request_high_id)
                    if low is not None and low.student_id == viewer_id:
                        mine, partner_req = low, high
                    else:
                        mine, partner_req = high, low

                    course = courses_by_id.get(mine.course_id) if mine else None
                    my_class = (
                        classes_by_id.get(mine.current_class_id)
                        if (mine and mine.current_class_id)
                        else None
                    )
                    partner_class = (
                        classes_by_id.get(partner_req.current_class_id)
                        if (partner_req and partner_req.current_class_id)
                        else None
                    )
                    if idx == 0 and partner_req:
                        primary_partner_name = _student_display_name(
                            students_by_id.get(partner_req.student_id)
                        )
                    summaries.append(
                        ConversationMatchSummary(
                            match_id=m.id,
                            course_code=course.code if course else None,
                            my_class_code=my_class.code if my_class else None,
                            partner_class_code=partner_class.code if partner_class else None,
                            match_status=m.status.value,
                        )
                    )

                primary = summaries[0]
                base.update(
                    match_id=primary.match_id,
                    partner_name=primary_partner_name or partner_name,
                    course_code=primary.course_code,
                    my_class_code=primary.my_class_code,
                    partner_class_code=primary.partner_class_code,
                    match_status=primary.match_status,
                    matches=summaries,
                )
            else:
                proposal = proposals_by_id.get(conv.source_id)
                if proposal is not None:
                    course = courses_by_id.get(proposal.course_id)
                    base.update(
                        match_id=proposal.id,
                        partner_name="Nhóm đổi 3 bên (A→B→C→A)",
                        course_code=course.code if course else None,
                        my_class_code="Nhóm 3 bên",
                        partner_class_code="A→B→C→A",
                        match_status=proposal.status.value,
                    )

        out.append(ConversationResponse(**base))
    return out
