"""Database engine and session factory.

SQLite (the desktop app and the tests) gets three settings on every connection: foreign keys are enforced (SQLite
ignores them by default, so ON DELETE CASCADE would silently do nothing), write-ahead logging (the interview room and
background e-mail sending can read while another request writes) and a busy timeout instead of an immediate
"database is locked" error. PostgreSQL gets pre-ping so a connection dropped by the server is replaced transparently.
"""
import os

from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./mockview.db")


def configure_sqlite(engine, wal: bool = True) -> None:
    @event.listens_for(engine, "connect")
    def _pragmas(dbapi_conn, _record):  # pragma: no cover - exercised through every SQLite connection
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.execute("PRAGMA busy_timeout=5000")
        if wal:
            cur.execute("PRAGMA journal_mode=WAL")
            cur.execute("PRAGMA synchronous=NORMAL")
        cur.close()


def build_engine(url: str = DATABASE_URL):
    if url.startswith("sqlite"):
        eng = create_engine(url, connect_args={"check_same_thread": False})
        configure_sqlite(eng, wal=":memory:" not in url and url != "sqlite://")
        return eng
    return create_engine(url, pool_pre_ping=True, pool_size=int(os.getenv("DB_POOL_SIZE", "5")),
                         max_overflow=int(os.getenv("DB_MAX_OVERFLOW", "10")), pool_recycle=1800)


engine = build_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
