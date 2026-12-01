import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_student
from app.database.models.identity import Student
from app.database.session import get_db
from app.modules.class_swap.schemas import (
    CreateRequestSchema,
    RequestResponse,
    TimetableSlotItem,
    UpdateRequestSchema,
)
from app.modules.class_swap.service import ClassSwapService
from app.modules.matching.conflicts import build_weekly_timetable
from app.modules.views import request_view, request_views_bulk

router = APIRouter(prefix="/class-swap", tags=["Class Swap"])


@router.post("/requests", response_model=RequestResponse, status_code=status.HTTP_201_CREATED)
def create_request(
    data: CreateRequestSchema,
    current_student: Student = Depends(get_current_student),
    db: Session = Depends(get_db),
):
    req = ClassSwapService.create(db, current_student.id, data)
    return request_view(db, req)


@router.get("/requests/me", response_model=list[RequestResponse])
def list_my_requests(
    current_student: Student = Depends(get_current_student),
    db: Session = Depends(get_db),
):
    reqs = ClassSwapService.list_mine(db, current_student.id)
    return request_views_bulk(db, reqs, student_id=current_student.id)


@router.get("/requests/{request_id}", response_model=RequestResponse)
def get_request(
    request_id: uuid.UUID,
    current_student: Student = Depends(get_current_student),
    db: Session = Depends(get_db),
):
    req = ClassSwapService.get(db, request_id)
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
    # students can read their own; admins can read any (admin dep not added here — use admin router)
    if req.student_id != current_student.id:
        raise HTTPException(status_code=403, detail="Not your request")
    return request_view(db, req)


@router.put("/requests/{request_id}", response_model=RequestResponse)
def update_request(
    request_id: uuid.UUID,
    data: UpdateRequestSchema,
    current_student: Student = Depends(get_current_student),
    db: Session = Depends(get_db),
):
    req = ClassSwapService.get_owned(db, request_id, current_student.id)
    updated = ClassSwapService.update(db, req, current_student.id, data)
    return request_view(db, updated)


@router.delete("/requests/{request_id}", status_code=status.HTTP_204_NO_CONTENT)
def cancel_request(
    request_id: uuid.UUID,
    current_student: Student = Depends(get_current_student),
    db: Session = Depends(get_db),
):
    req = ClassSwapService.get_owned(db, request_id, current_student.id)
    ClassSwapService.cancel(db, req)


@router.get("/timetable", response_model=list[TimetableSlotItem])
def get_weekly_timetable(
    current_student: Student = Depends(get_current_student),
    db: Session = Depends(get_db),
):
    return build_weekly_timetable(db, current_student.id)
