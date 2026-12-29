from datetime import datetime, timezone
import json
import sqlite3
from typing import Optional

from app.db.connection import DatabaseManager
from app.schemas.claims import ClaimRecord, ClaimSource, InterviewDetails
from app.schemas.resume import CanonicalResumeContent


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _row_to_claim(row: sqlite3.Row) -> ClaimRecord:
    sources_raw = json.loads(row["sources_json"])
    interview_raw = json.loads(row["interview_details_json"])
    return ClaimRecord(
        id=row["id"],
        category=row["category"],
        tags=json.loads(row["tags_json"]),
        source_fact=row["source_fact"],
        candidate_wording=row["candidate_wording"],
        sources=[ClaimSource.model_validate(s) for s in sources_raw],
        responsibility_level=row["responsibility_level"],
        verification_status=row["verification_status"],
        allowed_uses=json.loads(row["allowed_uses_json"]),
        interview_details=InterviewDetails.model_validate(interview_raw),
        boundary=row["boundary"],
        risk_notes=json.loads(row["risk_notes_json"]),
        last_verified=row["last_verified"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


class ClaimRepository:
    def __init__(self, db: DatabaseManager) -> None:
        self.db = db

    def list_all(
        self,
        category: Optional[str] = None,
        status: Optional[str] = None,
        query: Optional[str] = None,
    ) -> list[ClaimRecord]:
        clauses: list[str] = []
        params: list[str] = []
        if category:
            clauses.append("category = ?")
            params.append(category)
        if status:
            clauses.append("verification_status = ?")
            params.append(status)
        if query:
            like = f"%{query.strip()}%"
            clauses.append(
                "(id LIKE ? OR category LIKE ? OR tags_json LIKE ? "
                "OR source_fact LIKE ? OR candidate_wording LIKE ? OR boundary LIKE ?)"
            )
            params.extend([like] * 6)

        sql = "SELECT * FROM claims"
        if clauses:
            sql += " WHERE " + " AND ".join(clauses)
        sql += " ORDER BY id ASC"

        with self.db.connect() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [_row_to_claim(row) for row in rows]

    def get_in_conn(
        self, conn: sqlite3.Connection, claim_id: str
    ) -> Optional[ClaimRecord]:
        row = conn.execute(
            "SELECT * FROM claims WHERE id = ?", (claim_id,)
        ).fetchone()
        return _row_to_claim(row) if row is not None else None

    def get(self, claim_id: str) -> Optional[ClaimRecord]:
        with self.db.connect() as conn:
            return self.get_in_conn(conn, claim_id)

    def _upsert_in_conn(
        self, conn: sqlite3.Connection, claim: ClaimRecord, now: str
    ) -> ClaimRecord:
        existing = conn.execute(
            "SELECT created_at FROM claims WHERE id = ?", (claim.id,)
        ).fetchone()
        created_at = (
            existing["created_at"]
            if existing is not None
            else (claim.created_at or now)
        )
        updated_at = now
        conn.execute(
            """
            INSERT INTO claims (
                id, category, tags_json, source_fact, candidate_wording,
                sources_json, responsibility_level, verification_status,
                allowed_uses_json, interview_details_json, boundary,
                risk_notes_json, last_verified, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                category = excluded.category,
                tags_json = excluded.tags_json,
                source_fact = excluded.source_fact,
                candidate_wording = excluded.candidate_wording,
                sources_json = excluded.sources_json,
                responsibility_level = excluded.responsibility_level,
                verification_status = excluded.verification_status,
                allowed_uses_json = excluded.allowed_uses_json,
                interview_details_json = excluded.interview_details_json,
                boundary = excluded.boundary,
                risk_notes_json = excluded.risk_notes_json,
                last_verified = excluded.last_verified,
                updated_at = excluded.updated_at
            """,
            (
                claim.id,
                claim.category,
                json.dumps(claim.tags, ensure_ascii=False),
                claim.source_fact,
                claim.candidate_wording,
                json.dumps(
                    [s.model_dump(exclude_none=True) for s in claim.sources],
                    ensure_ascii=False,
                ),
                claim.responsibility_level,
                claim.verification_status,
                json.dumps(claim.allowed_uses, ensure_ascii=False),
                json.dumps(claim.interview_details.model_dump(), ensure_ascii=False),
                claim.boundary,
                json.dumps(claim.risk_notes, ensure_ascii=False),
                claim.last_verified,
                created_at,
                updated_at,
            ),
        )
        return claim.model_copy(
            update={"created_at": created_at, "updated_at": updated_at}
        )

    def upsert(self, claim: ClaimRecord) -> ClaimRecord:
        now = _utc_now_iso()
        with self.db.connect() as conn:
            return self._upsert_in_conn(conn, claim, now)

    def import_claims(
        self, claims: list[ClaimRecord], replace: bool = False
    ) -> list[ClaimRecord]:
        now = _utc_now_iso()
        with self.db.connect() as conn:
            imported = [
                self._upsert_in_conn(conn, claim, now) for claim in claims
            ]
            if replace:
                keep_ids = [claim.id for claim in claims]
                if keep_ids:
                    placeholders = ", ".join("?" for _ in keep_ids)
                    conn.execute(
                        f"DELETE FROM claims WHERE id NOT IN ({placeholders})",
                        keep_ids,
                    )
                else:
                    conn.execute("DELETE FROM claims")
        return imported

    def delete(self, claim_id: str) -> bool:
        with self.db.connect() as conn:
            cursor = conn.execute("DELETE FROM claims WHERE id = ?", (claim_id,))
        return cursor.rowcount > 0

    def find_references(self, claim_id: str) -> list[dict[str, str]]:
        refs: list[dict[str, str]] = []
        with self.db.connect() as conn:
            rows = conn.execute(
                "SELECT id, title, content_json FROM resumes ORDER BY id ASC"
            ).fetchall()

        for row in rows:
            content = CanonicalResumeContent.model_validate_json(row["content_json"])
            resume_id = row["id"]
            resume_title = row["title"]

            def _maybe_add(node_id: str, item_claim_id: Optional[str], label: str, text: str) -> None:
                if item_claim_id == claim_id:
                    refs.append(
                        {
                            "resume_id": resume_id,
                            "resume_title": resume_title,
                            "node_id": node_id,
                            "text": f"{label}{text}" if label else text,
                        }
                    )

            for edu in content.education:
                for b in edu.bullets:
                    _maybe_add(f"education.{edu.id}.bullets.{b.id}", b.claim_id, b.label, b.text)

            for exp in content.experience:
                for b in exp.bullets:
                    _maybe_add(f"experience.{exp.id}.bullets.{b.id}", b.claim_id, b.label, b.text)
                for sp in exp.sub_projects:
                    for b in sp.bullets:
                        _maybe_add(
                            f"experience.{exp.id}.sub_projects.{sp.id}.bullets.{b.id}",
                            b.claim_id,
                            b.label,
                            b.text,
                        )

            for proj in content.projects:
                for b in proj.bullets:
                    _maybe_add(f"projects.{proj.id}.bullets.{b.id}", b.claim_id, b.label, b.text)

            for sk in content.skills:
                _maybe_add(f"skills.{sk.id}", sk.claim_id, sk.label, sk.text)

            for sc in content.school:
                _maybe_add(f"school.{sc.id}", sc.claim_id, sc.label, sc.text)

            for se in content.self_evaluation:
                _maybe_add(f"self_evaluation.{se.id}", se.claim_id, se.label, se.text)

        return refs
