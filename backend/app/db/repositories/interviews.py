from __future__ import annotations

from datetime import datetime, timezone
import json
import sqlite3
from typing import Any, Optional

from app.db.connection import DatabaseManager
from app.schemas.interviews import (
    ActiveInterviewQuestion,
    ClaimAssessment,
    InterviewContract,
    InterviewMode,
    InterviewReviewReport,
    InterviewSessionRecord,
    InterviewSessionStatus,
    InterviewTurn,
    JdCapabilityItem,
    PredictedQuestion,
)

_VALID_MODES: set[str] = {"predict", "grill", "retry"}
_VALID_STATUSES: set[str] = {"active", "completed"}


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _serialize_session_envelope(record: InterviewSessionRecord) -> str:
    payload = {
        "contract": record.contract.model_dump(mode="json"),
        "jd_matrix": [item.model_dump(mode="json") for item in record.jd_matrix],
        "predicted_questions": [
            item.model_dump(mode="json") for item in record.predicted_questions
        ],
        "pending_question": (
            record.pending_question.model_dump(mode="json")
            if record.pending_question is not None
            else None
        ),
        "turns": [item.model_dump(mode="json") for item in record.turns],
    }
    return json.dumps(payload, ensure_ascii=False)


def _deserialize_session_envelope(
    raw_json: str,
) -> tuple[
    InterviewContract,
    list[JdCapabilityItem],
    list[PredictedQuestion],
    Optional[ActiveInterviewQuestion],
    list[InterviewTurn],
]:
    data: Any = json.loads(raw_json or "{}")
    if not isinstance(data, dict):
        return InterviewContract(), [], [], None, []

    if "contract" in data and isinstance(data["contract"], dict):
        contract = InterviewContract.model_validate(data["contract"])
        jd_matrix = [
            JdCapabilityItem.model_validate(item)
            for item in (data.get("jd_matrix") or [])
        ]
        predicted = [
            PredictedQuestion.model_validate(item)
            for item in (data.get("predicted_questions") or [])
        ]
        raw_pending = data.get("pending_question")
        pending = (
            ActiveInterviewQuestion.model_validate(raw_pending)
            if isinstance(raw_pending, dict)
            else None
        )
        turns = [
            InterviewTurn.model_validate(item) for item in (data.get("turns") or [])
        ]
        return contract, jd_matrix, predicted, pending, turns

    # Backward-compatible fallback if plain InterviewContract JSON was stored directly.
    return InterviewContract.model_validate(data), [], [], None, []


def _row_to_session(row: sqlite3.Row) -> InterviewSessionRecord:
    raw_mode = row["mode"] or "grill"
    mode: InterviewMode = raw_mode if raw_mode in _VALID_MODES else "grill"  # type: ignore[assignment]
    raw_status = row["status"] or "active"
    status: InterviewSessionStatus = (
        raw_status if raw_status in _VALID_STATUSES else "active"  # type: ignore[assignment]
    )

    contract, jd_matrix, predicted, pending, turns = _deserialize_session_envelope(
        row["contract_json"]
    )

    raw_assessments = json.loads(row["claim_assessments_json"] or "{}")
    assessments: dict[str, ClaimAssessment] = {}
    if isinstance(raw_assessments, dict):
        for cid, payload in raw_assessments.items():
            if isinstance(payload, dict):
                merged = {"claim_id": cid, **payload}
                assessments[cid] = ClaimAssessment.model_validate(merged)

    raw_review = json.loads(row["review_report_json"] or "{}")
    review_report = (
        InterviewReviewReport.model_validate(raw_review)
        if isinstance(raw_review, dict) and raw_review
        else None
    )

    return InterviewSessionRecord(
        id=row["id"],
        resume_id=row["resume_id"],
        match_id=row["match_id"],
        thread_id=row["thread_id"],
        mode=mode,
        status=status,
        contract=contract,
        jd_matrix=jd_matrix,
        predicted_questions=predicted,
        pending_question=pending,
        turns=turns,
        claim_assessments=assessments,
        review_report=review_report,
        checkpoint_ready=False,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


class InterviewSessionRepository:
    def __init__(self, db: DatabaseManager) -> None:
        self.db = db

    def list_all(
        self, *, resume_id: Optional[str] = None
    ) -> list[InterviewSessionRecord]:
        with self.db.connect() as conn:
            if resume_id:
                rows = conn.execute(
                    "SELECT * FROM interview_sessions WHERE resume_id = ? ORDER BY updated_at DESC, id ASC",
                    (resume_id,),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM interview_sessions ORDER BY updated_at DESC, id ASC"
                ).fetchall()
        return [_row_to_session(row) for row in rows]

    def get(self, session_id: str) -> Optional[InterviewSessionRecord]:
        with self.db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM interview_sessions WHERE id = ?", (session_id,)
            ).fetchone()
        return _row_to_session(row) if row is not None else None

    def create(self, record: InterviewSessionRecord) -> InterviewSessionRecord:
        now = _utc_now_iso()
        created_at = record.created_at or now
        updated_at = record.updated_at or now
        contract_json = _serialize_session_envelope(record)
        assessments_json = json.dumps(
            {
                cid: item.model_dump(mode="json")
                for cid, item in record.claim_assessments.items()
            },
            ensure_ascii=False,
        )
        review_json = (
            json.dumps(record.review_report.model_dump(mode="json"), ensure_ascii=False)
            if record.review_report is not None
            else "{}"
        )
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO interview_sessions (
                    id, resume_id, match_id, thread_id, mode,
                    contract_json, claim_assessments_json, review_report_json,
                    status, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record.id,
                    record.resume_id,
                    record.match_id,
                    record.thread_id,
                    record.mode,
                    contract_json,
                    assessments_json,
                    review_json,
                    record.status,
                    created_at,
                    updated_at,
                ),
            )
        return record.model_copy(
            update={"created_at": created_at, "updated_at": updated_at}
        )

    def update(self, record: InterviewSessionRecord) -> InterviewSessionRecord:
        updated_at = _utc_now_iso()
        contract_json = _serialize_session_envelope(record)
        assessments_json = json.dumps(
            {
                cid: item.model_dump(mode="json")
                for cid, item in record.claim_assessments.items()
            },
            ensure_ascii=False,
        )
        review_json = (
            json.dumps(record.review_report.model_dump(mode="json"), ensure_ascii=False)
            if record.review_report is not None
            else "{}"
        )
        with self.db.connect() as conn:
            existing = conn.execute(
                "SELECT created_at FROM interview_sessions WHERE id = ?",
                (record.id,),
            ).fetchone()
            if existing is None:
                raise KeyError(f"Interview session not found: {record.id}")
            conn.execute(
                """
                UPDATE interview_sessions SET
                    resume_id = ?,
                    match_id = ?,
                    thread_id = ?,
                    mode = ?,
                    contract_json = ?,
                    claim_assessments_json = ?,
                    review_report_json = ?,
                    status = ?,
                    updated_at = ?
                WHERE id = ?
                """,
                (
                    record.resume_id,
                    record.match_id,
                    record.thread_id,
                    record.mode,
                    contract_json,
                    assessments_json,
                    review_json,
                    record.status,
                    updated_at,
                    record.id,
                ),
            )
            created_at = existing["created_at"]
        return record.model_copy(
            update={"created_at": created_at, "updated_at": updated_at}
        )

    def delete(self, session_id: str) -> bool:
        with self.db.connect() as conn:
            cursor = conn.execute(
                "DELETE FROM interview_sessions WHERE id = ?", (session_id,)
            )
        return cursor.rowcount > 0
