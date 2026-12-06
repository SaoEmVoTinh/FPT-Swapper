import uuid

from fastapi import APIRouter, Cookie, Depends, Request, status
from sqlalchemy.orm import Session

from app.common.enums import AccountStatus, NotificationType, UserRole
from app.core.dependencies import get_current_student
from app.core.rate_limit import check_rate_limit, get_client_ip
from app.core.security import decode_token
from app.database.models.identity import Student
from app.database.models.operations import AuditLog, Notification
from app.database.session import get_db
from app.modules.reports.schemas import (
    FeedbackCreateRequest,
    FeedbackResponse,
    ReportCreateRequest,
    ReportResponse,
)
from app.modules.reports.service import ReportService

router = APIRouter(prefix="/reports", tags=["Reports"])

_FEEDBACK_LABELS = {
    "MISSING_COURSE": "Thiếu môn / lớp",
    "BUG": "Báo lỗi",
    "IDEA": "Ý tưởng hay",
    "CHEER": "Lời động viên",
}


@router.post("", response_model=ReportResponse, status_code=status.HTTP_201_CREATED)
def submit_report(
    data: ReportCreateRequest,
    current_student: Student = Depends(get_current_student),
    db: Session = Depends(get_db),
):
    check_rate_limit(
        f"reports:{current_student.id}",
        max_requests=10,
        window_seconds=600,
        detail="Bạn đã gửi quá nhiều báo cáo. Vui lòng thử lại sau.",
    )
    return ReportService.create_report(db, current_student.id, data)


@router.post("/feedback", response_model=FeedbackResponse, status_code=status.HTTP_201_CREATED)
def submit_feedback(
    data: FeedbackCreateRequest,
    request: Request,
    access_token: str | None = Cookie(default=None, alias="access_token"),
    db: Session = Depends(get_db),
) -> FeedbackResponse:
    client_ip = get_client_ip(request)
    check_rate_limit(
        f"feedback:{client_ip}",
        max_requests=5,
        window_seconds=600,
        detail="Bạn đã gửi góp ý hơi nhanh rồi, thử lại sau vài phút nhé!",
    )

    actor_id: uuid.UUID | None = None
    actor_label = (data.nickname or "").strip() or "Sinh viên ẩn danh"
    if access_token:
        try:
            payload = decode_token(access_token)
            if payload.get("type") == "access" and payload.get("sub"):
                stu = db.get(Student, uuid.UUID(payload["sub"]))
                if stu is not None and stu.status == AccountStatus.ACTIVE:
                    actor_id = stu.id
                    if not (data.nickname or "").strip():
                        actor_label = (stu.profile.full_name if stu.profile and stu.profile.full_name else stu.email)
        except Exception:
            pass

    cleaned_msg = data.message.strip()
    label = _FEEDBACK_LABELS.get(data.category, data.category)

    log = AuditLog(
        actor_id=actor_id,
        action="USER_FEEDBACK",
        entity_type="feedback",
        details={
            "category": data.category,
            "category_label": label,
            "sender": actor_label,
            "message": cleaned_msg,
        },
    )
    db.add(log)
    db.flush()

    admins = (
        db.query(Student)
        .filter(
            Student.role.in_([UserRole.ADMIN, UserRole.SUPER_ADMIN]),
            Student.status == AccountStatus.ACTIVE,
        )
        .all()
    )
    for admin in admins:
        db.add(
            Notification(
                student_id=admin.id,
                notification_type=NotificationType.SYSTEM,
                title=f"Góp ý mới [{label}] từ {actor_label}",
                body=cleaned_msg[:400],
                is_read=False,
                reference_id=log.id,
            )
        )

    db.commit()
    return FeedbackResponse(
        id=log.id,
        message="Đã nhận góp ý của bạn! Cảm ơn bạn đã giúp FSwapper xịn hơn mỗi ngày.",
    )
