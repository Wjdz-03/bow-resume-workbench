from datetime import datetime, timezone
import sqlite3
from typing import Any, Optional
from uuid import uuid4

from app.db.connection import DatabaseManager
from app.schemas.common import SnapshotTriggerType


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class SnapshotRepository:
    def __init__(self, db: DatabaseManager) -> None:
        self.db = db

    def list_by_resume(self, resume_id: str) -> list[dict[str, Any]]:
        with self.db.connect() as conn:
            rows = conn.execute(
                """
                SELECT * FROM resume_snapshots
                WHERE resume_id = ?
                ORDER BY created_at DESC, rowid DESC
                """,
                (resume_id,),
            ).fetchall()
        return [dict(row) for row in rows]

    def get(self, snapshot_id: str) -> Optional[dict[str, Any]]:
        with self.db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM resume_snapshots WHERE id = ?", (snapshot_id,)
            ).fetchone()
        return dict(row) if row is not None else None

    def find_by_content_hash(
        self,
        resume_id: str,
        content_hash: str,
        format_filter: Optional[str] = None,
    ) -> Optional[dict[str, Any]]:
        sql = "SELECT * FROM resume_snapshots WHERE resume_id = ? AND content_hash = ?"
        params: list[str] = [resume_id, content_hash]
        if format_filter is not None:
            sql += " AND artifact_format = ?"
            params.append(format_filter)
        sql += " ORDER BY created_at DESC, rowid DESC LIMIT 1"

        with self.db.connect() as conn:
            row = conn.execute(sql, params).fetchone()
        return dict(row) if row is not None else None

    def create_in_conn(
        self,
        conn: sqlite3.Connection,
        resume_id: str,
        trigger_type: SnapshotTriggerType,
        label: str,
        content_json: str,
        content_hash: str,
        export_dir: Optional[str] = None,
        pdf_path: Optional[str] = None,
        artifact_format: Optional[str] = None,
        primary_artifact_path: Optional[str] = None,
    ) -> dict[str, Any]:
        snapshot_id = f"snap-{uuid4().hex[:12]}"
        created_at = _utc_now_iso()
        conn.execute(
            """
            INSERT INTO resume_snapshots (
                id, resume_id, trigger_type, label, content_hash,
                content_json, artifact_format, primary_artifact_path,
                export_dir, pdf_path, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                snapshot_id,
                resume_id,
                trigger_type,
                label,
                content_hash,
                content_json,
                artifact_format,
                primary_artifact_path,
                export_dir,
                pdf_path,
                created_at,
            ),
        )
        row = conn.execute(
            "SELECT * FROM resume_snapshots WHERE id = ?", (snapshot_id,)
        ).fetchone()
        return dict(row)

    def create(
        self,
        resume_id: str,
        trigger_type: SnapshotTriggerType,
        label: str,
        content_json: str,
        content_hash: str,
        export_dir: Optional[str] = None,
        pdf_path: Optional[str] = None,
        artifact_format: Optional[str] = None,
        primary_artifact_path: Optional[str] = None,
    ) -> dict[str, Any]:
        with self.db.connect() as conn:
            return self.create_in_conn(
                conn,
                resume_id=resume_id,
                trigger_type=trigger_type,
                label=label,
                content_json=content_json,
                content_hash=content_hash,
                export_dir=export_dir,
                pdf_path=pdf_path,
                artifact_format=artifact_format,
                primary_artifact_path=primary_artifact_path,
            )

    def update_artifacts(
        self,
        snapshot_id: str,
        *,
        export_dir: Optional[str],
        pdf_path: Optional[str],
        artifact_format: Optional[str],
        primary_artifact_path: Optional[str],
    ) -> Optional[dict[str, Any]]:
        with self.db.connect() as conn:
            conn.execute(
                """
                UPDATE resume_snapshots SET
                    export_dir = ?,
                    pdf_path = ?,
                    artifact_format = ?,
                    primary_artifact_path = ?
                WHERE id = ?
                """,
                (
                    export_dir,
                    pdf_path,
                    artifact_format,
                    primary_artifact_path,
                    snapshot_id,
                ),
            )
            row = conn.execute(
                "SELECT * FROM resume_snapshots WHERE id = ?", (snapshot_id,)
            ).fetchone()
        return dict(row) if row is not None else None
