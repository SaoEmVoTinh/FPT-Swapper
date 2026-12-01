import os
from collections.abc import Generator

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool

from app.core.config import settings

_is_serverless = bool(os.getenv("VERCEL"))
_is_postgres = settings.DATABASE_URL.startswith("postgresql")
_connect_args: dict[str, object] = {}

if _is_postgres and settings.DATABASE_URL.startswith("postgresql+psycopg"):
    # Supabase transaction pooler (port 6543 / Supavisor) requires disabling prepared statements in psycopg3
    if ":6543/" in settings.DATABASE_URL:
        _connect_args["prepare_threshold"] = None
    _connect_args["keepalives"] = 1
    _connect_args["keepalives_idle"] = 30
    _connect_args["keepalives_interval"] = 10
    _connect_args["keepalives_count"] = 5

_engine_kwargs: dict[str, object] = {
    "pool_pre_ping": False,
}
if _is_serverless:
    _engine_kwargs["poolclass"] = NullPool
elif _is_postgres:
    _engine_kwargs["pool_size"] = 10
    _engine_kwargs["max_overflow"] = 20
    _engine_kwargs["pool_recycle"] = 180
    _engine_kwargs["pool_timeout"] = 30

if _connect_args:
    _engine_kwargs["connect_args"] = _connect_args

engine = create_engine(settings.DATABASE_URL, **_engine_kwargs)

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
