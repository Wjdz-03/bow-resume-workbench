from __future__ import annotations

from datetime import datetime, timezone
import json
import sqlite3
from typing import Optional

from app.db.connection import DatabaseManager
from app.schemas.applications import (
    APPLICATION_STATUS_ORDER,
    ApplicationRecord,
    ApplicationStatus,
    OfferDetails,
)

_VALID_STATUSES: set[str] = set(APPLICATION_STATUS_ORDER)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _row_to_application(row: sqlite3.Row) -> ApplicationRecord:
    raw_status = row["status"] or "待确认"
    status: ApplicationStatus = (
        raw_status if raw_status in _VALID_STATUSES else "待确认"  # type: ignore[assignment]
    )
    raw_offer = json.loads(row["offer_details_json"] or "{}")
    offer_details = (
        OfferDetails.model_validate(raw_offer)
        if isinstance(raw_offer, dict)
        else OfferDetails()
    )
    return ApplicationRecord(
        id=row["id"],
        company=row["company"],
        role=row["role"],
        applied_date=row["applied_date"],
        status=status,
        resume_id=row["resume_id"],
        snapshot_id=row["snapshot_id"],
        match_id=row["match_id"],
        evidence_note=row["evidence_note"] or "",
        next_step=row["next_step"] or "",
        offer_details=offer_details,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


class ApplicationRepository:
    def __init__(self, db: DatabaseManager) -> None:
        self.db = db

    def list_all(
        self,
        *,
        status: Optional[str] = None,
        q: Optional[str] = None,
    ) -> list[ApplicationRecord]:
        with self.db.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM applications ORDER BY updated_at DESC, id ASC"
            ).fetchall()
        items = [_row_to_application(row) for row in rows]
        if status and status != "all":
            items = [item for item in items if item.status == status]
        if q and q.strip():
            needle = q.strip().lower()
            items = [
                item
                for item in items
                if needle in item.company.lower()
                or needle in item.role.lower()
                or needle in item.evidence_note.lower()
                or needle in item.next_step.lower()
                or needle in item.offer_details.city.lower()
            ]
        return items

    def funnel_counts(self) -> dict[str, int]:
        counts: dict[str, int] = {st: 0 for st in APPLICATION_STATUS_ORDER}
        with self.db.connect() as conn:
            rows = conn.execute(
                "SELECT status, COUNT(*) AS cnt FROM applications GROUP BY status"
            ).fetchall()
        for row in rows:
            st = row["status"]
            if st in counts:
                counts[st] = int(row["cnt"])
            else:
                counts["待确认"] += int(row["cnt"])
        return counts

    def get(self, application_id: str) -> Optional[ApplicationRecord]:
        with self.db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM applications WHERE id = ?", (application_id,)
            ).fetchone()
        return _row_to_application(row) if row is not None else None

    def create(self, record: ApplicationRecord) -> ApplicationRecord:
        now = _utc_now_iso()
        created_at = record.created_at or now
        updated_at = record.updated_at or now
        offer_json = json.dumps(
            record.offer_details.model_dump(mode="json"), ensure_ascii=False
        )
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO applications (
                    id, company, role, applied_date, status,
                    resume_id, snapshot_id, match_id,
                    evidence_note, next_step, offer_details_json,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record.id,
                    record.company,
                    record.role,
                    record.applied_date,
                    record.status,
                    record.resume_id,
                    record.snapshot_id,
                    record.match_id,
                    record.evidence_note,
                    record.next_step,
                    offer_json,
                    created_at,
                    updated_at,
                ),
            )
        return record.model_copy(
            update={"created_at": created_at, "updated_at": updated_at}
        )

    def update(self, record: ApplicationRecord) -> ApplicationRecord:
        updated_at = _utc_now_iso()
        offer_json = json.dumps(
            record.offer_details.model_dump(mode="json"), ensure_ascii=False
        )
        with self.db.connect() as conn:
            existing = conn.execute(
                "SELECT created_at FROM applications WHERE id = ?", (record.id,)
            ).fetchone()
            if existing is None:
                raise KeyError(f"Application not found: {record.id}")
            conn.execute(
                """
                UPDATE applications SET
                    company = ?,
                    role = ?,
                    applied_date = ?,
                    status = ?,
                    resume_id = ?,
                    snapshot_id = ?,
                    match_id = ?,
                    evidence_note = ?,
                    next_step = ?,
                    offer_details_json = ?,
                    updated_at = ?
                WHERE id = ?
                """,
                (
                    record.company,
                    record.role,
                    record.applied_date,
                    record.status,
                    record.resume_id,
                    record.snapshot_id,
                    record.match_id,
                    record.evidence_note,
                    record.next_step,
                    offer_json,
                    updated_at,
                    record.id,
                ),
            )
            created_at = existing["created_at"]
        return record.model_copy(
            update={"created_at": created_at, "updated_at": updated_at}
        )

    def delete(self, application_id: str) -> bool:
        with self.db.connect() as conn:
            cursor = conn.execute(
                "DELETE FROM applications WHERE id = ?", (application_id,)
            )
        return cursor.rowcount > 0
