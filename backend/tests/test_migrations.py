"""The migration chain builds the same schema as the models, upgrades existing data safely, and rolls back cleanly."""
import os
import sqlite3
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect

from app.db.models import Base

BACKEND = Path(__file__).resolve().parents[1]


def _cfg(url: str) -> Config:
    cfg = Config(str(BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND / "migrations"))
    return cfg


@pytest.fixture()
def db_url(tmp_path, monkeypatch):
    url = f"sqlite:///{(tmp_path / 'm.db').as_posix()}"
    monkeypatch.setenv("DATABASE_URL", url)
    return url


def _columns(url):
    insp = inspect(create_engine(url))
    return {t: {c["name"] for c in insp.get_columns(t)} for t in insp.get_table_names() if t != "alembic_version"}


def test_head_matches_models(db_url):
    command.upgrade(_cfg(db_url), "head")
    got = _columns(db_url)
    want = {t.name: {c.name for c in t.columns} for t in Base.metadata.sorted_tables}
    assert set(got) == set(want)
    for table, cols in want.items():
        assert got[table] == cols, table


def test_upgrade_keeps_existing_data_and_downgrade_round_trips(db_url, tmp_path):
    cfg = _cfg(db_url)
    command.upgrade(cfg, "0006")
    path = tmp_path / "m.db"
    con = sqlite3.connect(path)
    con.execute("INSERT INTO user_profiles (id, role, preferred_language, created_at) "
                "VALUES ('u1', 'user', 'en', '2026-01-01 00:00:00')")
    con.execute("INSERT INTO interview_sessions (id, user_id, specialization_id, level, difficulty, language, mode, "
                "interviewer_experience, status, demo_mode, started_at, intro_done) VALUES "
                "('s1', 'u1', 'software-engineering', 'mid', 'medium', 'en', 'text', 'senior', 'completed', 0, "
                "'2026-01-01 00:00:00', 1)")
    con.execute("INSERT INTO interview_reports (id, session_id, overall_score, level, radar, strengths, weaknesses, "
                "coach_summary, scoring_version, demo_mode, created_at) VALUES "
                "('r1', 's1', 72.5, 'mid', '{}', '[]', '[]', 'ok', '1.0', 0, '2026-01-01 00:00:00')")
    con.commit()
    con.close()

    command.upgrade(cfg, "head")
    con = sqlite3.connect(path)
    assert con.execute("SELECT account_type FROM user_profiles WHERE id='u1'").fetchone() == ("candidate",)
    assert con.execute("SELECT context, total_main, warning_count FROM interview_sessions WHERE id='s1'").fetchone() == ("practice", 10, 0)
    assert con.execute("SELECT accuracy_pct FROM interview_reports WHERE id='r1'").fetchone() == (72.5,)
    con.close()

    command.downgrade(cfg, "0006")
    cols = _columns(db_url)
    assert "organizations" not in cols and "context" not in cols["interview_sessions"]
    con = sqlite3.connect(path)
    assert con.execute("SELECT overall_score FROM interview_reports WHERE id='r1'").fetchone() == (72.5,)
    con.close()
    command.upgrade(cfg, "head")
    assert "job_positions" in _columns(db_url)
