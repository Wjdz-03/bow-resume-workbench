from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
import sqlite3
from typing import Iterator

SCHEMA_VERSION = 1

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS claims (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]',
    source_fact TEXT NOT NULL,
    candidate_wording TEXT NOT NULL,
    sources_json TEXT NOT NULL DEFAULT '[]',
    responsibility_level TEXT NOT NULL CHECK(
        responsibility_level IN ('参与', '负责模块', '主导方案或交付', '项目负责人')
    ),
    verification_status TEXT NOT NULL CHECK(
        verification_status IN ('已确认', '待确认', '已过期', '不采用')
    ),
    allowed_uses_json TEXT NOT NULL DEFAULT '[]',
    interview_details_json TEXT NOT NULL DEFAULT '{}',
    boundary TEXT NOT NULL DEFAULT '',
    risk_notes_json TEXT NOT NULL DEFAULT '[]',
    last_verified TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS job_matches (
    id TEXT PRIMARY KEY,
    company TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT '',
    jd_text TEXT NOT NULL DEFAULT '',
    captured_at TEXT,
    verdict TEXT,
    hard_requirements_json TEXT NOT NULL DEFAULT '[]',
    matrix_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS resumes (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    target_role TEXT NOT NULL DEFAULT '',
    audience TEXT NOT NULL DEFAULT 'general' CHECK(audience IN ('general', 'hr', 'tech')),
    paired_resume_id TEXT,
    match_id TEXT,
    template_family TEXT NOT NULL DEFAULT 'asu',
    template_id TEXT NOT NULL DEFAULT 'asu-default',
    content_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(paired_resume_id) REFERENCES resumes(id) ON DELETE SET NULL,
    FOREIGN KEY(match_id) REFERENCES job_matches(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS resume_snapshots (
    id TEXT PRIMARY KEY,
    resume_id TEXT NOT NULL,
    trigger_type TEXT NOT NULL CHECK(
        trigger_type IN ('manual', 'auto', 'export', 'application')
    ),
    label TEXT NOT NULL DEFAULT '',
    content_hash TEXT NOT NULL,
    content_json TEXT NOT NULL,
    artifact_format TEXT,
    primary_artifact_path TEXT,
    export_dir TEXT,
    pdf_path TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY(resume_id) REFERENCES resumes(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS resume_comments (
    id TEXT PRIMARY KEY,
    resume_id TEXT NOT NULL,
    node_id TEXT NOT NULL,
    claim_id TEXT,
    quote_text TEXT NOT NULL DEFAULT '',
    author_type TEXT NOT NULL CHECK(author_type IN ('user', 'gate', 'ai_match')),
    severity TEXT NOT NULL CHECK(severity IN ('info', 'warning', 'blocker')),
    body TEXT NOT NULL,
    suggested_text TEXT,
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'resolved', 'dismissed')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(resume_id) REFERENCES resumes(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS applications (
    id TEXT PRIMARY KEY,
    company TEXT NOT NULL,
    role TEXT NOT NULL,
    applied_date TEXT,
    status TEXT NOT NULL DEFAULT '待确认',
    resume_id TEXT,
    snapshot_id TEXT,
    match_id TEXT,
    evidence_note TEXT NOT NULL DEFAULT '',
    next_step TEXT NOT NULL DEFAULT '',
    offer_details_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(resume_id) REFERENCES resumes(id) ON DELETE SET NULL,
    FOREIGN KEY(snapshot_id) REFERENCES resume_snapshots(id) ON DELETE SET NULL,
    FOREIGN KEY(match_id) REFERENCES job_matches(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS interview_sessions (
    id TEXT PRIMARY KEY,
    resume_id TEXT NOT NULL,
    match_id TEXT,
    thread_id TEXT NOT NULL UNIQUE,
    mode TEXT NOT NULL CHECK(mode IN ('predict', 'grill', 'retry')),
    contract_json TEXT NOT NULL DEFAULT '{}',
    claim_assessments_json TEXT NOT NULL DEFAULT '{}',
    review_report_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(resume_id) REFERENCES resumes(id) ON DELETE CASCADE,
    FOREIGN KEY(match_id) REFERENCES job_matches(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_snapshots_resume_id ON resume_snapshots(resume_id);
CREATE INDEX IF NOT EXISTS idx_snapshots_content_hash ON resume_snapshots(content_hash);
CREATE INDEX IF NOT EXISTS idx_comments_resume_status ON resume_comments(resume_id, status);
CREATE INDEX IF NOT EXISTS idx_interviews_resume_id ON interview_sessions(resume_id);
CREATE INDEX IF NOT EXISTS idx_applications_status ON applications(status);
"""


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class DatabaseManager:
    """SQLite WAL connection and schema manager for an isolated workspace."""

    def __init__(self, base_dir: Path) -> None:
        self.base_dir = Path(base_dir)

    @property
    def db_path(self) -> Path:
        return self.base_dir / "workbench.db"

    @property
    def checkpoints_db_path(self) -> Path:
        return self.base_dir / "checkpoints.db"

    @property
    def media_dir(self) -> Path:
        return self.base_dir / "media"

    @property
    def exports_dir(self) -> Path:
        return self.base_dir / "exports"

    @contextmanager
    def connect(self) -> Iterator[sqlite3.Connection]:
        self.base_dir.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def init_db(self) -> None:
        self.base_dir.mkdir(parents=True, exist_ok=True)
        self.media_dir.mkdir(parents=True, exist_ok=True)
        self.exports_dir.mkdir(parents=True, exist_ok=True)
        with self.connect() as conn:
            conn.execute("PRAGMA journal_mode = WAL;")
            conn.executescript(_SCHEMA_SQL)
            conn.execute("PRAGMA foreign_keys = ON;")
            conn.execute(
                "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)",
                (SCHEMA_VERSION, _utc_now_iso()),
            )
