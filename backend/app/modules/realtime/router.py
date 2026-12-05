import asyncio
import uuid
from typing import Any

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from jose import JWTError

from app.core.security import decode_token
from app.database.models.communication import ConversationMember
from app.database.models.identity import Student
from app.database.session import SessionLocal
from app.modules.chat.schemas import MessageCreate, MessageResponse
from app.modules.chat.service import ChatService
from app.modules.realtime.hub import realtime_hub

router = APIRouter(tags=["Realtime"])


def _auth_ws_sync(token: str) -> uuid.UUID | None:
    try:
        payload = decode_token(token)
        if payload.get("type") not in ("access", "ws_ticket"):
            return None
        student_id = uuid.UUID(payload.get("sub", ""))
    except (JWTError, ValueError):
        return None

    db = SessionLocal()
    try:
        student = db.get(Student, student_id)
        if student is None or student.status.value != "ACTIVE":
            return None
        token_tv = payload.get("tv")
        if token_tv is None or int(token_tv) != int(student.token_version):
            return None
        return student.id
    finally:
        db.close()


def _get_conv_member_ids_sync(conv_id: uuid.UUID, student_id: uuid.UUID) -> list[uuid.UUID] | None:
    db = SessionLocal()
    try:
        member_ids = [
            row[0]
            for row in db.query(ConversationMember.student_id)
            .filter(ConversationMember.conversation_id == conv_id)
            .all()
        ]
        if student_id not in member_ids:
            return None
        return member_ids
    finally:
        db.close()


def _send_ws_message_sync(
    conv_id: uuid.UUID,
    student_id: uuid.UUID,
    content: str,
    attachment_url: str | None,
    client_message_id: str | None,
) -> tuple[dict[str, Any], list[uuid.UUID]]:
    db = SessionLocal()
    try:
        msg, member_ids = ChatService.send_message_with_members(
            db,
            conv_id,
            student_id,
            MessageCreate(
                content=content,
                attachment_url=attachment_url,
                client_message_id=client_message_id,
            ),
        )
        return build_chat_message_event(msg), member_ids
    finally:
        db.close()


def build_chat_message_event(msg: Any) -> dict[str, Any]:
    return {
        "type": "chat.message.new",
        "data": MessageResponse.model_validate(msg).model_dump(mode="json"),
    }


@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    token = websocket.cookies.get("access_token") or websocket.query_params.get("token")
    if not token:
        await websocket.close(code=4401)
        return

    student_id = await asyncio.to_thread(_auth_ws_sync, token)
    if student_id is None:
        await websocket.close(code=4401)
        return

    member_cache: dict[uuid.UUID, list[uuid.UUID]] = {}
    await realtime_hub.connect(student_id, websocket)
    try:
        while True:
            payload = await websocket.receive_json()
            if not isinstance(payload, dict):
                continue
            event_type = payload.get("type")

            if event_type == "ping":
                await websocket.send_json({"type": "pong"})
                continue

            if event_type == "chat.typing":
                try:
                    conv_id = uuid.UUID(str(payload.get("conversation_id", "")))
                except ValueError:
                    continue

                member_ids = member_cache.get(conv_id)
                if member_ids is None:
                    member_ids = await asyncio.to_thread(
                        _get_conv_member_ids_sync, conv_id, student_id
                    )
                    if member_ids is not None:
                        member_cache[conv_id] = member_ids

                if member_ids:
                    other_ids = [sid for sid in member_ids if sid != student_id]
                    if other_ids:
                        await realtime_hub.publish_to_users(
                            other_ids,
                            {
                                "type": "chat.typing",
                                "data": {
                                    "conversation_id": str(conv_id),
                                    "student_id": str(student_id),
                                    "is_typing": bool(payload.get("is_typing", True)),
                                },
                            },
                        )
                continue

            if event_type == "chat.message.send":
                client_message_id = payload.get("client_message_id")
                try:
                    conv_id = uuid.UUID(str(payload.get("conversation_id", "")))
                    content = str(payload.get("content", "")).strip()
                    attachment_url = payload.get("attachment_url")
                    if not content and not attachment_url:
                        raise HTTPException(422, "Message content cannot be empty")
                    event, member_ids = await asyncio.to_thread(
                        _send_ws_message_sync,
                        conv_id,
                        student_id,
                        content,
                        str(attachment_url) if attachment_url else None,
                        client_message_id,
                    )
                    member_cache[conv_id] = member_ids
                    await realtime_hub.publish_to_users(member_ids, event)
                except HTTPException as exc:
                    await websocket.send_json(
                        {
                            "type": "error",
                            "detail": exc.detail,
                            "client_message_id": client_message_id,
                        }
                    )
                except ValueError:
                    await websocket.send_json(
                        {
                            "type": "error",
                            "detail": "Invalid conversation_id",
                            "client_message_id": client_message_id,
                        }
                    )
    except WebSocketDisconnect:
        realtime_hub.disconnect(student_id, websocket)
    except Exception:
        realtime_hub.disconnect(student_id, websocket)
