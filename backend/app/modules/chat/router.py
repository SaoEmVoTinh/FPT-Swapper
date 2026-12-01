import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_student
from app.database.models.identity import Student
from app.database.session import get_db
from app.modules.chat.schemas import ConversationResponse, MessageCreate, MessageResponse
from app.modules.chat.service import ChatService
from app.modules.realtime.hub import realtime_hub
from app.modules.realtime.router import build_chat_message_event
from app.modules.views import conversation_view, conversation_views_bulk

router = APIRouter(prefix="/conversations", tags=["Chat"])


@router.get("", response_model=list[ConversationResponse])
def list_conversations(
    current_student: Student = Depends(get_current_student),
    db: Session = Depends(get_db),
):
    convs = ChatService.list_conversations(db, current_student.id)
    return conversation_views_bulk(db, convs, current_student.id)


@router.get("/{conversation_id}", response_model=ConversationResponse)
def get_conversation(
    conversation_id: uuid.UUID,
    current_student: Student = Depends(get_current_student),
    db: Session = Depends(get_db),
):
    conv = ChatService.get_conversation(db, conversation_id, current_student.id)
    return conversation_view(db, conv, current_student.id)


@router.get("/{conversation_id}/messages", response_model=list[MessageResponse])
def list_messages(
    conversation_id: uuid.UUID,
    limit: int = Query(50, ge=1, le=100),
    before: datetime | None = Query(None),
    after: datetime | None = Query(None),
    current_student: Student = Depends(get_current_student),
    db: Session = Depends(get_db),
):
    return ChatService.list_messages(db, conversation_id, current_student.id, limit, before, after)


@router.post("/{conversation_id}/read")
def mark_conversation_read(
    conversation_id: uuid.UUID,
    current_student: Student = Depends(get_current_student),
    db: Session = Depends(get_db),
):
    member_ids, read_at = ChatService.mark_read_with_members(
        db, conversation_id, current_student.id
    )
    realtime_hub.emit_from_sync(
        member_ids,
        {
            "type": "chat.read",
            "data": {
                "conversation_id": str(conversation_id),
                "reader_id": str(current_student.id),
                "read_at": read_at.isoformat(),
            },
        },
    )
    return {"conversation_id": str(conversation_id), "read_at": read_at.isoformat()}


@router.post("/{conversation_id}/messages", response_model=MessageResponse)
def send_message(
    conversation_id: uuid.UUID,
    data: MessageCreate,
    current_student: Student = Depends(get_current_student),
    db: Session = Depends(get_db),
):
    msg, member_ids = ChatService.send_message_with_members(
        db, conversation_id, current_student.id, data
    )
    realtime_hub.emit_from_sync(member_ids, build_chat_message_event(msg))
    return msg
