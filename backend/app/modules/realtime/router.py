import asyncio
import json
import uuid
from typing import Any

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from jose import JWTError
from sqlalchemy import or_

from app.core.rate_limit import check_rate_limit
from app.core.security import decode_token
from app.database.models.communication import ConversationMember
from app.database.models.identity import Student, StudentBlock
from app.database.session import SessionLocal
from app.modules.chat.schemas import MessageCreate, MessageResponse
from app.modules.chat.service import ChatService
from app.modules.realtime.hub import realtime_hub

router = APIRouter(tags=["Realtime"])

MAX_WS_PAYLOAD_BYTES = 8192


def _auth_ws_sync(token: str, expected_type: str) -> tuple[uuid.UUID, str | None] | None:
    try:
        payload = decode_token(token)
        if payload.get("type") != expected_type:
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
        return student.id, payload.get("jti")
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
        other_ids = [sid for sid in member_ids if sid != student_id]
        if other_ids:
            blocked = (
                db.query(StudentBlock.id)
                .filter(
                    or_(
                        (StudentBlock.blocker_id == student_id)
                        & (StudentBlock.blocked_student_id.in_(other_ids)),
                        (StudentBlock.blocker_id.in_(other_ids))
                        & (StudentBlock.blocked_student_id == student_id),
                    )
                )
                .first()
            )
            if blocked is not None:
                return []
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
    cookie_token = websocket.cookies.get("access_token")
    query_token = websocket.query_params.get("token")

    if cookie_token:
        auth_result = await asyncio.to_thread(_auth_ws_sync, cookie_token, "access")
    elif query_token:
        auth_result = await asyncio.to_thread(_auth_ws_sync, query_token, "ws_ticket")
        if auth_result is not None:
            _, jti = auth_result
            if not jti or not await realtime_hub.consume_ws_ticket(jti, ttl_seconds=60):
                auth_result = None
    else:
        auth_result = None

    if auth_result is None:
        await websocket.close(code=4401)
        return

    student_id, _ = auth_result
    connected = await realtime_hub.connect(student_id, websocket)
    if not connected:
        return

    try:
        while True:
            raw_text = await websocket.receive_text()
            if len(raw_text.encode("utf-8")) > MAX_WS_PAYLOAD_BYTES:
                await websocket.send_json({"type": "error", "detail": "Payload too large"})
                continue
            try:
                payload = json.loads(raw_text)
            except ValueError:
                continue
            if not isinstance(payload, dict):
                continue
            event_type = payload.get("type")

            if event_type == "ping":
                await websocket.send_json({"type": "pong"})
                continue

            if event_type == "chat.typing":
                try:
                    check_rate_limit(
                        f"ws_typing:{student_id}",
                        max_requests=30,
                        window_seconds=30,
                        detail="Too many typing events.",
                    )
                    conv_id = uuid.UUID(str(payload.get("conversation_id", "")))
                except (ValueError, HTTPException):
                    continue

                member_ids = await asyncio.to_thread(
                    _get_conv_member_ids_sync, conv_id, student_id
                )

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
