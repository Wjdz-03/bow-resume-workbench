from datetime import datetime, timezone
import sqlite3
from typing import Optional
from uuid import uuid4

from app.db.connection import DatabaseManager
from app.schemas.comments import (
    CommentCreateRequest,
    CommentUpdateRequest,
    GateIssue,
    ResumeCommentRecord,
)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _row_to_comment(row: sqlite3.Row) -> ResumeCommentRecord:
    return ResumeCommentRecord(
        id=row["id"],
        resume_id=row["resume_id"],
        node_id=row["node_id"],
        claim_id=row["claim_id"],
        quote_text=row["quote_text"],
        author_type=row["author_type"],
        severity=row["severity"],
        body=row["body"],
        suggested_text=row["suggested_text"],
        status=row["status"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


class CommentRepository:
    def __init__(self, db: DatabaseManager) -> None:
        self.db = db

    def list_by_resume(
        self,
        resume_id: str,
        status: Optional[str] = None,
        author_type: Optional[str] = None,
    ) -> list[ResumeCommentRecord]:
        clauses = ["resume_id = ?"]
        params: list[str] = [resume_id]
        if status is not None:
            clauses.append("status = ?")
            params.append(status)
        if author_type is not None:
            clauses.append("author_type = ?")
            params.append(author_type)

        sql = (
            "SELECT * FROM resume_comments WHERE "
            + " AND ".join(clauses)
            + " ORDER BY created_at ASC, rowid ASC"
        )
        with self.db.connect() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [_row_to_comment(row) for row in rows]

    def get(self, comment_id: str) -> Optional[ResumeCommentRecord]:
        with self.db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM resume_comments WHERE id = ?", (comment_id,)
            ).fetchone()
        return _row_to_comment(row) if row is not None else None

    def create(
        self, resume_id: str, req: CommentCreateRequest
    ) -> ResumeCommentRecord:
        comment_id = f"cm-{uuid4().hex[:12]}"
        now = _utc_now_iso()
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO resume_comments (
                    id, resume_id, node_id, claim_id, quote_text,
                    author_type, severity, body, suggested_text,
                    status, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)
                """,
                (
                    comment_id,
                    resume_id,
                    req.node_id,
                    req.claim_id,
                    req.quote_text,
                    req.author_type,
                    req.severity,
                    req.body,
                    req.suggested_text,
                    now,
                    now,
                ),
            )
            row = conn.execute(
                "SELECT * FROM resume_comments WHERE id = ?", (comment_id,)
            ).fetchone()
        return _row_to_comment(row)

    def update(
        self, comment_id: str, req: CommentUpdateRequest
    ) -> Optional[ResumeCommentRecord]:
        updates: dict[str, Optional[str]] = {}
        for field in ("body", "severity", "suggested_text", "status"):
            if field in req.model_fields_set:
                value = getattr(req, field)
                if field == "suggested_text" or value is not None:
                    updates[field] = value

        with self.db.connect() as conn:
            existing = conn.execute(
                "SELECT * FROM resume_comments WHERE id = ?", (comment_id,)
            ).fetchone()
            if existing is None:
                return None

            if updates:
                updates["updated_at"] = _utc_now_iso()
                set_sql = ", ".join(f"{col} = ?" for col in updates)
                params = list(updates.values()) + [comment_id]
                conn.execute(
                    f"UPDATE resume_comments SET {set_sql} WHERE id = ?", params
                )
            row = conn.execute(
                "SELECT * FROM resume_comments WHERE id = ?", (comment_id,)
            ).fetchone()
        return _row_to_comment(row)

    def delete(self, comment_id: str) -> bool:
        with self.db.connect() as conn:
            cursor = conn.execute(
                "DELETE FROM resume_comments WHERE id = ?", (comment_id,)
            )
        return cursor.rowcount > 0

    def sync_gate_comments(
        self, resume_id: str, issues: list[GateIssue]
    ) -> list[ResumeCommentRecord]:
        """Replace/update open gate comments while preserving user/ai_match and closed comments."""
        now = _utc_now_iso()
        with self.db.connect() as conn:
            existing_rows = conn.execute(
                """
                SELECT * FROM resume_comments
                WHERE resume_id = ? AND author_type = 'gate' AND status = 'open'
                """,
                (resume_id,),
            ).fetchall()
            existing_by_key = {
                (row["node_id"], row["claim_id"], row["body"]): row
                for row in existing_rows
            }
            kept_ids: set[str] = set()

            for issue in issues:
                body = f"[{issue.code}] {issue.message}"
                key = (issue.node_id, issue.claim_id, body)
                existing = existing_by_key.get(key)
                if existing is not None and existing["id"] not in kept_ids:
                    kept_ids.add(existing["id"])
                    conn.execute(
                        """
                        UPDATE resume_comments
                        SET severity = ?, updated_at = ?
                        WHERE id = ?
                        """,
                        (issue.severity, now, existing["id"]),
                    )
                else:
                    new_id = f"cm-{uuid4().hex[:12]}"
                    kept_ids.add(new_id)
                    conn.execute(
                        """
                        INSERT INTO resume_comments (
                            id, resume_id, node_id, claim_id, quote_text,
                            author_type, severity, body, suggested_text,
                            status, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, '', 'gate', ?, ?, NULL, 'open', ?, ?)
                        """,
                        (
                            new_id,
                            resume_id,
                            issue.node_id,
                            issue.claim_id,
                            issue.severity,
                            body,
                            now,
                            now,
                        ),
                    )

            for row in existing_rows:
                if row["id"] not in kept_ids:
                    conn.execute(
                        "DELETE FROM resume_comments WHERE id = ?", (row["id"],)
                    )

            final_rows = conn.execute(
                """
                SELECT * FROM resume_comments
                WHERE resume_id = ? AND author_type = 'gate' AND status = 'open'
                ORDER BY created_at ASC, rowid ASC
                """,
                (resume_id,),
            ).fetchall()
        return [_row_to_comment(row) for row in final_rows]
