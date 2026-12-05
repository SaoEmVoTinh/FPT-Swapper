import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.common.enums import AccountStatus, MatchStatus, NotificationType, SwapRequestStatus, UserRole
from app.core.config import settings
from app.core.security import hash_password, verify_password
from app.database.models import (
    AcademicClass,
    AuditLog,
    Campus,
    Course,
    Match,
    MatchReview,
    MatchingRequest,
    Notification,
    RefreshToken,
    Semester,
    Student,
    StudentBlock,
    StudentProfile,
)
from app.modules.auth.service import resolve_campus
from app.modules.students.cleanup import cancel_student_matches_and_notify
from app.modules.students.schemas import (
    AccountDataExportResponse,
    AccountSummaryResponse,
    BlockedStudentItem,
    BulkRequestsActionResponse,
    IdentityCorrectionResponse,
    PublicReviewItem,
    PublicStudentProfileResponse,
    PublicSwapRequestItem,
)
from app.modules.views import find_match_conversation, schedule_text

SOFT_DELETE_GRACE_DAYS = 14


class StudentService:
    def __init__(self, db: Session) -> None:
        self.db = db

    def get_profile(self, student_id: uuid.UUID) -> StudentProfile | None:
        return (
            self.db.query(StudentProfile)
            .filter(StudentProfile.student_id == student_id)
            .first()
        )

    def update_profile(
        self,
        student_id: uuid.UUID,
        full_name: str | None,
        major: str | None,
        avatar_url: str | None,
        bio: str | None,
        campus_id: uuid.UUID | str | None = None,
        share_contact_after_match: bool | None = None,
        share_email_after_match: bool | None = None,
        share_student_code_after_match: bool | None = None,
        class_name: str | None = None,
        update_class_name: bool = False,
    ) -> StudentProfile:
        profile = self.get_profile(student_id)
        if profile is None:
            raise ValueError("Profile not found.")
        if full_name is not None:
            profile.full_name = full_name.strip()
        if major is not None:
            profile.major = major.strip()
        if update_class_name:
            profile.class_name = class_name.strip().upper() if class_name and class_name.strip() else None
        elif class_name is not None:
            profile.class_name = class_name.strip().upper() or None
        if avatar_url is not None:
            profile.avatar_url = avatar_url.strip() or None
        if bio is not None:
            profile.bio = bio.strip() or None
        if share_contact_after_match is not None:
            profile.share_contact_after_match = share_contact_after_match
            profile.share_email_after_match = share_contact_after_match
            profile.share_student_code_after_match = share_contact_after_match
        elif share_email_after_match is not None or share_student_code_after_match is not None:
            if share_email_after_match is not None:
                profile.share_email_after_match = share_email_after_match
            if share_student_code_after_match is not None:
                profile.share_student_code_after_match = share_student_code_after_match
            profile.share_contact_after_match = bool(
                profile.share_email_after_match and profile.share_student_code_after_match
            )
        if campus_id is not None:
            campus = resolve_campus(self.db, campus_id)
            if campus is None:
                raise ValueError("Campus không tồn tại.")
            student = self.db.get(Student, student_id)
            if student is not None:
                student.campus_id = campus.id
        self.db.commit()
        self.db.refresh(profile)
        return profile

    def get_account_summary(self, student: Student) -> AccountSummaryResponse:
        profile = student.profile or self.get_profile(student.id)
        campus = self.db.get(Campus, student.campus_id) if student.campus_id else None

        total_requests = (
            self.db.query(func.count(MatchingRequest.id))
            .filter(MatchingRequest.student_id == student.id)
            .scalar()
            or 0
        )
        active_requests = (
            self.db.query(func.count(MatchingRequest.id))
            .filter(
                MatchingRequest.student_id == student.id,
                MatchingRequest.status == SwapRequestStatus.ACTIVE,
            )
            .scalar()
            or 0
        )
        paused_requests = (
            self.db.query(func.count(MatchingRequest.id))
            .filter(
                MatchingRequest.student_id == student.id,
                MatchingRequest.status == SwapRequestStatus.PAUSED,
            )
            .scalar()
            or 0
        )
        matched_requests = (
            self.db.query(func.count(MatchingRequest.id))
            .filter(
                MatchingRequest.student_id == student.id,
                MatchingRequest.status == SwapRequestStatus.MATCHED,
            )
            .scalar()
            or 0
        )
        total_matches = (
            self.db.query(func.count(Match.id))
            .filter(or_(Match.student_a_id == student.id, Match.student_b_id == student.id))
            .scalar()
            or 0
        )
        confirmed_matches = (
            self.db.query(func.count(Match.id))
            .filter(
                or_(Match.student_a_id == student.id, Match.student_b_id == student.id),
                Match.status.in_([MatchStatus.CONFIRMED, MatchStatus.COMPLETED]),
            )
            .scalar()
            or 0
        )
        unread_notifications = (
            self.db.query(func.count(Notification.id))
            .filter(
                Notification.student_id == student.id,
                Notification.is_read.is_(False),
            )
            .scalar()
            or 0
        )

        return AccountSummaryResponse(
            id=student.id,
            email=student.email,
            student_code=student.student_code,
            role=student.role.value,
            status=student.status.value,
            created_at=student.created_at,
            full_name=profile.full_name if profile else None,
            major=profile.major if profile else None,
            class_name=profile.class_name if profile else None,
            campus_id=student.campus_id,
            campus_code=campus.code if campus else None,
            campus_name=campus.name if campus else None,
            avatar_url=profile.avatar_url if profile else None,
            bio=profile.bio if profile else None,
            share_contact_after_match=bool(profile.share_contact_after_match) if profile else False,
            share_email_after_match=bool(profile.share_email_after_match) if profile else False,
            share_student_code_after_match=bool(profile.share_student_code_after_match) if profile else False,
            trust_score=float(profile.trust_score) if profile else 5.0,
            completed_swaps_count=int(profile.completed_swaps_count) if profile else 0,
            no_show_count=int(profile.no_show_count) if profile else 0,
            total_requests=total_requests,
            active_requests=active_requests,
            paused_requests=paused_requests,
            matched_requests=matched_requests,
            total_matches=total_matches,
            confirmed_matches=confirmed_matches,
            unread_notifications=unread_notifications,
        )

    def update_account_identity(
        self,
        student: Student,
        email: str | None,
        student_code: str | None,
    ) -> AccountSummaryResponse:
        clean_email = email.strip().lower() if email is not None else None
        clean_code = student_code.strip().upper() if student_code is not None else None

        if clean_email is None and clean_code is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Bạn nhập tên đăng nhập mới để cập nhật nhé.",
            )

        if (
            student.role == UserRole.SUPER_ADMIN
            and clean_email is not None
            and clean_email != student.email.lower()
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Tài khoản Super Admin không đổi được tên đăng nhập.",
            )

        old_email = student.email
        old_code = student.student_code

        if clean_email is not None and clean_email != student.email.lower():
            if (
                clean_email == settings.ADMIN_EMAIL.lower()
                and student.role != UserRole.SUPER_ADMIN
            ):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Tên đăng nhập này không dùng được.",
                )
            taken_email = (
                self.db.query(Student.id)
                .filter(
                    or_(
                        func.lower(Student.email) == clean_email,
                        func.lower(Student.student_code) == clean_email,
                    ),
                    Student.id != student.id,
                )
                .first()
            )
            if taken_email is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Tên đăng nhập này đã có người dùng rồi.",
                )
            student.email = clean_email

        if clean_code is not None and clean_code != student.student_code.upper():
            if len(clean_code) < 4:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Mã sinh viên phải có ít nhất 4 ký tự.",
                )
            taken_code = (
                self.db.query(Student.id)
                .filter(func.upper(Student.student_code) == clean_code, Student.id != student.id)
                .first()
            )
            if taken_code is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Mã sinh viên này đã được tài khoản khác sử dụng.",
                )
            student.student_code = clean_code

        if student.email != old_email or student.student_code != old_code:
            self.db.add(
                AuditLog(
                    actor_id=student.id,
                    action="SELF_IDENTITY_UPDATE",
                    entity_type="student",
                    entity_id=student.id,
                    details={
                        "old_email": old_email,
                        "new_email": student.email,
                        "old_student_code": old_code,
                        "new_student_code": student.student_code,
                    },
                )
            )
            try:
                self.db.commit()
            except IntegrityError:
                self.db.rollback()
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Email hoặc Mã sinh viên đã tồn tại trong cơ sở dữ liệu.",
                )
            self.db.refresh(student)

        return self.get_account_summary(student)

    def request_identity_correction(
        self,
        student: Student,
        requested_email: str | None,
        requested_student_code: str | None,
        reason: str,
    ) -> IdentityCorrectionResponse:
        clean_email = requested_email.strip().lower() if requested_email else None
        clean_code = requested_student_code.strip().upper() if requested_student_code else None
        if not clean_email and not clean_code:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Vui lòng nhập Email mới hoặc Mã sinh viên mới cần đính chính.",
            )
        if clean_email and clean_email == student.email and not clean_code:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Email mới trùng với Email hiện tại.",
            )
        if clean_code and clean_code == student.student_code and not clean_email:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Mã sinh viên mới trùng với Mã sinh viên hiện tại.",
            )
        if clean_email and clean_email != student.email:
            taken = (
                self.db.query(Student.id)
                .filter(func.lower(Student.email) == clean_email, Student.id != student.id)
                .first()
            )
            if taken is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Email muốn đính chính đã thuộc về một tài khoản khác.",
                )
        if clean_code and clean_code != student.student_code:
            taken = (
                self.db.query(Student.id)
                .filter(Student.student_code == clean_code, Student.id != student.id)
                .first()
            )
            if taken is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Mã sinh viên muốn đính chính đã thuộc về một tài khoản khác.",
                )

        self.db.add(
            AuditLog(
                actor_id=student.id,
                action="IDENTITY_CORRECTION_REQUEST",
                entity_type="student",
                entity_id=student.id,
                details={
                    "current_email": student.email,
                    "current_student_code": student.student_code,
                    "requested_email": clean_email,
                    "requested_student_code": clean_code,
                    "reason": reason.strip(),
                },
            )
        )

        staff_users = (
            self.db.query(Student)
            .filter(
                Student.role.in_([UserRole.ADMIN, UserRole.SUPER_ADMIN]),
                Student.status == AccountStatus.ACTIVE,
            )
            .all()
        )
        for admin in staff_users:
            self.db.add(
                Notification(
                    student_id=admin.id,
                    notification_type=NotificationType.SYSTEM,
                    title=f"Yêu cầu đính chính định danh ({student.student_code})",
                    body=(
                        f"{student.email} ({student.student_code}) yêu cầu đính chính: "
                        f"Email={clean_email or 'giữ nguyên'}, MSSV={clean_code or 'giữ nguyên'}. "
                        f"Lý do: {reason.strip()}"
                    ),
                    is_read=False,
                    reference_id=student.id,
                )
            )
        self.db.commit()
        return IdentityCorrectionResponse(
            message="Đã ghi nhận yêu cầu đính chính Email / Mã sinh viên. Quản trị viên sẽ kiểm tra và cập nhật sớm nhất.",
            requested_email=clean_email,
            requested_student_code=clean_code,
        )

    def change_password(
        self,
        student: Student,
        current_password: str,
        new_password: str,
    ) -> None:
        if not verify_password(current_password, student.password_hash):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Mật khẩu hiện tại không đúng.",
            )
        if current_password == new_password:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Mật khẩu mới phải khác mật khẩu hiện tại.",
            )
        now = datetime.now(timezone.utc)
        student.password_hash = hash_password(new_password)
        student.token_version = int(student.token_version) + 1
        self.db.query(RefreshToken).filter(
            RefreshToken.student_id == student.id,
            RefreshToken.revoked_at.is_(None),
        ).update({"revoked_at": now}, synchronize_session=False)
        self.db.add(
            AuditLog(
                actor_id=student.id,
                action="SELF_CHANGE_PASSWORD",
                entity_type="student",
                entity_id=student.id,
                details={"email": student.email},
            )
        )
        self.db.commit()

    def bulk_toggle_requests(
        self,
        student: Student,
        from_status: SwapRequestStatus,
        to_status: SwapRequestStatus,
    ) -> BulkRequestsActionResponse:
        updated = (
            self.db.query(MatchingRequest)
            .filter(
                MatchingRequest.student_id == student.id,
                MatchingRequest.status == from_status,
            )
            .update({"status": to_status}, synchronize_session=False)
        )
        self.db.add(
            AuditLog(
                actor_id=student.id,
                action="SELF_TOGGLE_REQUESTS",
                entity_type="matching_request",
                entity_id=student.id,
                details={
                    "from": from_status.value,
                    "to": to_status.value,
                    "updated_count": updated,
                },
            )
        )
        self.db.commit()
        return BulkRequestsActionResponse(updated_count=updated, status=to_status.value)

    def export_my_data(self, student: Student) -> AccountDataExportResponse:
        summary = self.get_account_summary(student)
        reqs = (
            self.db.query(MatchingRequest)
            .filter(MatchingRequest.student_id == student.id)
            .order_by(MatchingRequest.created_at.desc())
            .all()
        )
        req_items = []
        for req in reqs:
            course = self.db.get(Course, req.course_id)
            sem = self.db.get(Semester, req.semester_id)
            cur = self.db.get(AcademicClass, req.current_class_id)
            tgt = self.db.get(AcademicClass, req.target_class_id)
            req_items.append(
                {
                    "id": str(req.id),
                    "course_code": course.code if course else None,
                    "semester": sem.name if sem else None,
                    "current_class": cur.code if cur else None,
                    "target_class": tgt.code if tgt else None,
                    "status": req.status.value,
                    "note": req.note,
                    "created_at": req.created_at.isoformat(),
                }
            )

        notifs = (
            self.db.query(Notification)
            .filter(Notification.student_id == student.id)
            .order_by(Notification.created_at.desc())
            .limit(100)
            .all()
        )
        notif_items = [
            {
                "id": str(n.id),
                "type": n.notification_type.value,
                "title": n.title,
                "body": n.body,
                "is_read": n.is_read,
                "created_at": n.created_at.isoformat(),
            }
            for n in notifs
        ]

        return AccountDataExportResponse(
            exported_at=datetime.now(timezone.utc),
            account={
                "id": str(summary.id),
                "email": summary.email,
                "student_code": summary.student_code,
                "full_name": summary.full_name,
                "major": summary.major,
                "class_name": summary.class_name,
                "campus": summary.campus_name,
                "bio": summary.bio,
                "role": summary.role,
                "status": summary.status,
                "created_at": summary.created_at.isoformat(),
            },
            requests=req_items,
            notifications=notif_items,
        )

    def delete_own_account(self, student: Student, password: str) -> None:
        if student.role == UserRole.SUPER_ADMIN:
            other_super = (
                self.db.query(Student.id)
                .filter(
                    Student.role == UserRole.SUPER_ADMIN,
                    Student.status == AccountStatus.ACTIVE,
                    Student.id != student.id,
                )
                .first()
            )
            if other_super is None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Không thể tự xóa tài khoản Super Admin duy nhất.",
                )
        if not verify_password(password, student.password_hash):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Mật khẩu xác nhận không đúng.",
            )

        now = datetime.now(timezone.utc)
        cancel_student_matches_and_notify(
            self.db,
            student.id,
            "Đối tác đã yêu cầu xóa tài khoản. Yêu cầu đổi lớp của bạn đã được mở lại.",
        )

        student.status = AccountStatus.CLOSED
        student.scheduled_purge_at = now + timedelta(days=SOFT_DELETE_GRACE_DAYS)
        student.token_version = int(student.token_version) + 1
        self.db.query(RefreshToken).filter(
            RefreshToken.student_id == student.id,
            RefreshToken.revoked_at.is_(None),
        ).update({"revoked_at": now}, synchronize_session=False)

        self.db.add(
            AuditLog(
                actor_id=student.id,
                action="SELF_SCHEDULE_DELETE",
                entity_type="student",
                entity_id=student.id,
                details={
                    "email": student.email,
                    "scheduled_purge_at": student.scheduled_purge_at.isoformat(),
                },
            )
        )
        self.db.commit()

    def list_blocks(self, student_id: uuid.UUID) -> list[BlockedStudentItem]:
        rows = (
            self.db.query(StudentBlock)
            .filter(StudentBlock.blocker_id == student_id)
            .order_by(StudentBlock.created_at.desc())
            .all()
        )
        items: list[BlockedStudentItem] = []
        for row in rows:
            target = self.db.get(Student, row.blocked_student_id)
            code = target.student_code if target else ""
            masked = f"{code[:4]}****" if code else "****"
            full_name = (
                target.profile.full_name
                if target and target.profile and target.profile.full_name
                else None
            )
            items.append(
                BlockedStudentItem(
                    student_id=row.blocked_student_id,
                    full_name=full_name,
                    student_code_masked=masked,
                    reason=row.reason,
                    created_at=row.created_at,
                )
            )
        return items

    def block_student(
        self, student_id: uuid.UUID, target_student_id: uuid.UUID, reason: str | None = None
    ) -> BlockedStudentItem:
        if target_student_id == student_id:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Không thể tự chặn chính mình.",
            )
        target = self.db.get(Student, target_student_id)
        if target is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Không tìm thấy sinh viên cần chặn.",
            )
        existing = (
            self.db.query(StudentBlock)
            .filter(
                StudentBlock.blocker_id == student_id,
                StudentBlock.blocked_student_id == target_student_id,
            )
            .first()
        )
        if existing is None:
            existing = StudentBlock(
                blocker_id=student_id,
                blocked_student_id=target_student_id,
                reason=reason.strip() if reason else None,
            )
            self.db.add(existing)
            self.db.commit()
            self.db.refresh(existing)
        code = target.student_code or ""
        return BlockedStudentItem(
            student_id=target.id,
            full_name=target.profile.full_name if target.profile else None,
            student_code_masked=f"{code[:4]}****" if code else "****",
            reason=existing.reason,
            created_at=existing.created_at,
        )

    def unblock_student(self, student_id: uuid.UUID, target_student_id: uuid.UUID) -> None:
        deleted = (
            self.db.query(StudentBlock)
            .filter(
                StudentBlock.blocker_id == student_id,
                StudentBlock.blocked_student_id == target_student_id,
            )
            .delete(synchronize_session=False)
        )
        if not deleted:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Người dùng này chưa nằm trong danh sách chặn.",
            )
        self.db.commit()

    def get_public_profile(
        self,
        viewer_id: uuid.UUID,
        target_student_id: uuid.UUID,
    ) -> PublicStudentProfileResponse:
        target = self.db.get(Student, target_student_id)
        if target is None or target.status != AccountStatus.ACTIVE:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Không tìm thấy hồ sơ sinh viên.",
            )

        profile = target.profile or self.get_profile(target_student_id)
        if profile is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Không tìm thấy hồ sơ sinh viên.",
            )

        is_self = viewer_id == target_student_id
        if not is_self:
            viewer = self.db.get(Student, viewer_id)
            is_staff = viewer is not None and (
                viewer.role in (UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MODERATOR)
                or viewer.email.lower() == settings.ADMIN_EMAIL.lower()
            )
            if not is_staff and viewer is not None and viewer.campus_id != target.campus_id:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Không tìm thấy hồ sơ sinh viên.",
                )
            has_blocked_me = (
                self.db.query(StudentBlock.id)
                .filter(
                    StudentBlock.blocker_id == target_student_id,
                    StudentBlock.blocked_student_id == viewer_id,
                )
                .first()
                is not None
            )
            if has_blocked_me:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Không tìm thấy hồ sơ sinh viên.",
                )

        is_blocked_by_me = (
            False
            if is_self
            else self.db.query(StudentBlock.id)
            .filter(
                StudentBlock.blocker_id == viewer_id,
                StudentBlock.blocked_student_id == target_student_id,
            )
            .first()
            is not None
        )

        # Latest match between viewer and target (if any)
        latest_match = None
        if not is_self:
            latest_match = (
                self.db.query(Match)
                .filter(
                    or_(
                        (Match.student_a_id == viewer_id) & (Match.student_b_id == target_student_id),
                        (Match.student_a_id == target_student_id) & (Match.student_b_id == viewer_id),
                    ),
                    Match.status.in_(
                        [
                            MatchStatus.PENDING_CONFIRMATION,
                            MatchStatus.CONFIRMED,
                            MatchStatus.COMPLETED,
                        ]
                    ),
                )
                .order_by(Match.created_at.desc())
                .first()
            )

        conv = find_match_conversation(self.db, latest_match.id) if latest_match else None

        campus = self.db.get(Campus, target.campus_id) if target.campus_id else None
        masked = "****"

        active_reqs = (
            self.db.query(MatchingRequest)
            .filter(
                MatchingRequest.student_id == target_student_id,
                MatchingRequest.status == SwapRequestStatus.ACTIVE,
            )
            .order_by(MatchingRequest.created_at.desc())
            .limit(20)
            .all()
        )
        req_items: list[PublicSwapRequestItem] = []
        for req in active_reqs:
            course = self.db.get(Course, req.course_id)
            semester = self.db.get(Semester, req.semester_id)
            curr = self.db.get(AcademicClass, req.current_class_id)
            targ = self.db.get(AcademicClass, req.target_class_id) if req.target_class_id else None
            req_items.append(
                PublicSwapRequestItem(
                    id=req.id,
                    course_code=course.code if course else "—",
                    course_name=course.name if course else "",
                    semester_name=semester.name if semester else "—",
                    current_class_code=curr.code if curr else "—",
                    current_schedule_text=schedule_text(curr),
                    target_class_code=targ.code if targ else None,
                    target_schedule_text=schedule_text(targ) if targ else None,
                    note=req.note,
                    expires_at=req.expires_at,
                    created_at=req.created_at,
                )
            )

        review_rows = (
            self.db.query(MatchReview)
            .filter(MatchReview.reviewee_id == target_student_id)
            .order_by(MatchReview.created_at.desc())
            .limit(20)
            .all()
        )
        review_items: list[PublicReviewItem] = []
        for rev in review_rows:
            reviewer = self.db.get(Student, rev.reviewer_id)
            reviewer_profile = reviewer.profile if reviewer else None
            match_obj = self.db.get(Match, rev.match_id)
            course_code = None
            if match_obj is not None:
                req_obj = self.db.get(MatchingRequest, match_obj.request_low_id)
                if req_obj is not None:
                    course_obj = self.db.get(Course, req_obj.course_id)
                    course_code = course_obj.code if course_obj else None
            review_items.append(
                PublicReviewItem(
                    id=rev.id,
                    rating=int(rev.rating),
                    outcome=rev.outcome,
                    comment=rev.comment,
                    reviewer_name=(
                        reviewer_profile.full_name
                        if reviewer_profile and reviewer_profile.full_name
                        else "Sinh viên"
                    ),
                    reviewer_avatar_url=reviewer_profile.avatar_url if reviewer_profile else None,
                    course_code=course_code,
                    created_at=rev.created_at,
                )
            )

        return PublicStudentProfileResponse(
            student_id=target.id,
            full_name=profile.full_name,
            student_code_masked=masked,
            student_code=None,
            email=target.email if is_self else None,
            campus_id=target.campus_id,
            campus_name=campus.name if campus else None,
            major=profile.major,
            class_name=profile.class_name,
            avatar_url=profile.avatar_url,
            bio=profile.bio,
            joined_at=target.created_at,
            trust_score=float(profile.trust_score),
            completed_swaps_count=int(profile.completed_swaps_count),
            no_show_count=int(profile.no_show_count),
            active_requests_count=len(req_items),
            reviews_count=len(review_items),
            is_self=is_self,
            is_blocked_by_me=is_blocked_by_me,
            match_id=latest_match.id if latest_match else None,
            match_status=latest_match.status.value if latest_match else None,
            conversation_id=conv.id if conv else None,
            active_requests=req_items,
            reviews=review_items,
        )
