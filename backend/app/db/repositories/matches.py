from __future__ import annotations

from datetime import datetime, timezone
import json
import sqlite3
from typing import Optional

from app.db.connection import DatabaseManager
from app.schemas.matches import (
    HardRequirementItem,
    JobMatchRecord,
    MatchMatrixItem,
    MatchVerdict,
)

_VALID_VERDICTS: set[str] = {
    "建议投递",
    "补充材料后投递",
    "谨慎投递",
    "暂不建议投递",
    "待评估",
}


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _row_to_match(row: sqlite3.Row) -> JobMatchRecord:
    raw_verdict = row["verdict"] or "待评估"
    verdict: MatchVerdict = raw_verdict if raw_verdict in _VALID_VERDICTS else "待评估"  # type: ignore[assignment]
    hard_reqs = [
        HardRequirementItem.model_validate(item)
        for item in json.loads(row["hard_requirements_json"] or "[]")
    ]
    matrix = [
        MatchMatrixItem.model_validate(item)
        for item in json.loads(row["matrix_json"] or "[]")
    ]
    return JobMatchRecord(
        id=row["id"],
        company=row["company"],
        role=row["role"],
        jd_text=row["jd_text"],
        captured_at=row["captured_at"],
        verdict=verdict,
        hard_requirements=hard_reqs,
        matrix=matrix,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


class JobMatchRepository:
    def __init__(self, db: DatabaseManager) -> None:
        self.db = db

    def list_all(self) -> list[JobMatchRecord]:
        with self.db.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM job_matches ORDER BY updated_at DESC, id ASC"
            ).fetchall()
        return [_row_to_match(row) for row in rows]

    def get(self, match_id: str) -> Optional[JobMatchRecord]:
        with self.db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM job_matches WHERE id = ?", (match_id,)
            ).fetchone()
        return _row_to_match(row) if row is not None else None

    def create(self, record: JobMatchRecord) -> JobMatchRecord:
        now = _utc_now_iso()
        created_at = record.created_at or now
        updated_at = record.updated_at or now
        hard_json = json.dumps(
            [item.model_dump(mode="json") for item in record.hard_requirements],
            ensure_ascii=False,
        )
        matrix_json = json.dumps(
            [item.model_dump(mode="json") for item in record.matrix],
            ensure_ascii=False,
        )
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO job_matches (
                    id, company, role, jd_text, captured_at, verdict,
                    hard_requirements_json, matrix_json, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record.id,
                    record.company,
                    record.role,
                    record.jd_text,
                    record.captured_at,
                    record.verdict,
                    hard_json,
                    matrix_json,
                    created_at,
                    updated_at,
                ),
            )
        return record.model_copy(
            update={"created_at": created_at, "updated_at": updated_at}
        )

    def update(self, record: JobMatchRecord) -> JobMatchRecord:
        updated_at = _utc_now_iso()
        hard_json = json.dumps(
            [item.model_dump(mode="json") for item in record.hard_requirements],
            ensure_ascii=False,
        )
        matrix_json = json.dumps(
            [item.model_dump(mode="json") for item in record.matrix],
            ensure_ascii=False,
        )
        with self.db.connect() as conn:
            existing = conn.execute(
                "SELECT created_at FROM job_matches WHERE id = ?", (record.id,)
            ).fetchone()
            if existing is None:
                raise KeyError(f"JobMatch not found: {record.id}")
            conn.execute(
                """
                UPDATE job_matches SET
                    company = ?,
                    role = ?,
                    jd_text = ?,
                    captured_at = ?,
                    verdict = ?,
                    hard_requirements_json = ?,
                    matrix_json = ?,
                    updated_at = ?
                WHERE id = ?
                """,
                (
                    record.company,
                    record.role,
                    record.jd_text,
                    record.captured_at,
                    record.verdict,
                    hard_json,
                    matrix_json,
                    updated_at,
                    record.id,
                ),
            )
            created_at = existing["created_at"]
        return record.model_copy(
            update={"created_at": created_at, "updated_at": updated_at}
        )

    def delete(self, match_id: str) -> bool:
        with self.db.connect() as conn:
            cursor = conn.execute("DELETE FROM job_matches WHERE id = ?", (match_id,))
        return cursor.rowcount > 0
