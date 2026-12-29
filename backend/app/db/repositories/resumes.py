from datetime import datetime, timezone
import sqlite3
from typing import Optional
from uuid import uuid4

from app.db.connection import DatabaseManager
from app.schemas.common import AudienceType
from app.schemas.resume import CanonicalResumeContent, ResumeRecord


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _row_to_resume(row: sqlite3.Row) -> ResumeRecord:
    return ResumeRecord(
        id=row["id"],
        title=row["title"],
        target_role=row["target_role"],
        audience=row["audience"],
        paired_resume_id=row["paired_resume_id"],
        match_id=row["match_id"],
        template_family=row["template_family"],
        template_id=row["template_id"],
        content=CanonicalResumeContent.model_validate_json(row["content_json"]),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


class ResumeRepository:
    def __init__(self, db: DatabaseManager) -> None:
        self.db = db

    def list_all(self) -> list[ResumeRecord]:
        with self.db.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM resumes ORDER BY updated_at DESC, id ASC"
            ).fetchall()
        return [_row_to_resume(row) for row in rows]

    def get(self, resume_id: str) -> Optional[ResumeRecord]:
        with self.db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM resumes WHERE id = ?", (resume_id,)
            ).fetchone()
        return _row_to_resume(row) if row is not None else None

    def create_in_conn(
        self, conn: sqlite3.Connection, resume: ResumeRecord
    ) -> ResumeRecord:
        now = _utc_now_iso()
        created_at = resume.created_at or now
        updated_at = resume.updated_at or now
        conn.execute(
            """
            INSERT INTO resumes (
                id, title, target_role, audience, paired_resume_id,
                match_id, template_family, template_id, content_json,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                resume.id,
                resume.title,
                resume.target_role,
                resume.audience,
                resume.paired_resume_id,
                resume.match_id,
                resume.template_family,
                resume.template_id,
                resume.content.model_dump_json(),
                created_at,
                updated_at,
            ),
        )
        return resume.model_copy(
            update={"created_at": created_at, "updated_at": updated_at}
        )

    def create(self, resume: ResumeRecord) -> ResumeRecord:
        with self.db.connect() as conn:
            return self.create_in_conn(conn, resume)

    def update(self, resume: ResumeRecord) -> ResumeRecord:
        updated_at = _utc_now_iso()
        with self.db.connect() as conn:
            existing = conn.execute(
                "SELECT created_at FROM resumes WHERE id = ?", (resume.id,)
            ).fetchone()
            if existing is None:
                raise KeyError(f"Resume not found: {resume.id}")
            conn.execute(
                """
                UPDATE resumes SET
                    title = ?,
                    target_role = ?,
                    audience = ?,
                    paired_resume_id = ?,
                    match_id = ?,
                    template_family = ?,
                    template_id = ?,
                    content_json = ?,
                    updated_at = ?
                WHERE id = ?
                """,
                (
                    resume.title,
                    resume.target_role,
                    resume.audience,
                    resume.paired_resume_id,
                    resume.match_id,
                    resume.template_family,
                    resume.template_id,
                    resume.content.model_dump_json(),
                    updated_at,
                    resume.id,
                ),
            )
            created_at = existing["created_at"]
        return resume.model_copy(
            update={"created_at": created_at, "updated_at": updated_at}
        )

    def delete(self, resume_id: str) -> bool:
        with self.db.connect() as conn:
            cursor = conn.execute("DELETE FROM resumes WHERE id = ?", (resume_id,))
        return cursor.rowcount > 0

    def clone(
        self,
        source_id: str,
        new_title: str,
        audience: AudienceType = "general",
        paired_resume_id: Optional[str] = None,
        pair_with_source: bool = False,
    ) -> ResumeRecord:
        now = _utc_now_iso()
        with self.db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM resumes WHERE id = ?", (source_id,)
            ).fetchone()
            if row is None:
                raise KeyError(f"Resume not found: {source_id}")
            source = _row_to_resume(row)
            effective_pair = source_id if pair_with_source else paired_resume_id
            cloned = ResumeRecord(
                id=f"res-{uuid4().hex[:12]}",
                title=new_title,
                target_role=source.target_role,
                audience=audience,
                paired_resume_id=effective_pair,
                match_id=source.match_id,
                template_family=source.template_family,
                template_id=source.template_id,
                content=source.content.model_copy(deep=True),
                created_at=now,
                updated_at=now,
            )
            conn.execute(
                """
                INSERT INTO resumes (
                    id, title, target_role, audience, paired_resume_id,
                    match_id, template_family, template_id, content_json,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    cloned.id,
                    cloned.title,
                    cloned.target_role,
                    cloned.audience,
                    cloned.paired_resume_id,
                    cloned.match_id,
                    cloned.template_family,
                    cloned.template_id,
                    cloned.content.model_dump_json(),
                    cloned.created_at,
                    cloned.updated_at,
                ),
            )
            if pair_with_source:
                conn.execute(
                    """
                    UPDATE resumes
                    SET paired_resume_id = NULL, updated_at = ?
                    WHERE paired_resume_id = ? AND id != ?
                    """,
                    (now, source_id, cloned.id),
                )
                conn.execute(
                    "UPDATE resumes SET paired_resume_id = ?, updated_at = ? WHERE id = ?",
                    (cloned.id, now, source_id),
                )
        return cloned
