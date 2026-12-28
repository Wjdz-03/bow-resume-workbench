import hashlib
import json
from pathlib import Path
import shutil
import threading
from typing import Optional

from fastapi import HTTPException, Request

from app.config import AppConfig
from app.db.connection import DatabaseManager
from app.db.repositories.claims import ClaimRepository
from app.db.repositories.resumes import ResumeRepository
from app.db.repositories.settings import SettingsRepository
from app.schemas.claims import ClaimRecord
from app.schemas.common import WorkspaceMode
from app.schemas.resume import CanonicalResumeContent, ResumeRecord
from app.services.demo_seeder import seed_demo_workspace
from app.services.export_runner import ExportRunner, resolve_effective_browser_path
from app.services.media_service import MediaService


class WorkspaceContext:
    """Holds isolated real and demo workspace databases and active mode state."""

    def __init__(self, config: AppConfig) -> None:
        self.config = config
        self.real_db = DatabaseManager(config.workspace_dir)
        self.demo_db = DatabaseManager(config.demo_workspace_dir)
        self._lock = threading.RLock()
        self._active_mode: WorkspaceMode = "real"
        self.real_db.init_db()

    @property
    def active_mode(self) -> WorkspaceMode:
        with self._lock:
            return self._active_mode

    @active_mode.setter
    def active_mode(self, mode: WorkspaceMode) -> None:
        with self._lock:
            self._active_mode = mode

    def active_db(self) -> DatabaseManager:
        with self._lock:
            return self.demo_db if self._active_mode == "demo" else self.real_db

    def switch_mode(self, mode: WorkspaceMode) -> DatabaseManager:
        with self._lock:
            if mode == "demo":
                self.demo_db.init_db()
                seed_demo_workspace(self.demo_db)
            else:
                self.real_db.init_db()
            self._active_mode = mode
            return self.active_db()

    def reset_demo(self) -> None:
        with self._lock:
            demo_root = self.demo_db.base_dir.resolve()
            real_root = self.real_db.base_dir.resolve()
            if (
                demo_root == real_root
                or real_root.is_relative_to(demo_root)
                or demo_root.is_relative_to(real_root)
            ):
                raise RuntimeError(
                    "Demo workspace directory overlaps real workspace directory."
                )
            if demo_root.exists():
                shutil.rmtree(demo_root)
            self.demo_db.init_db()
            seed_demo_workspace(self.demo_db)

    def media_service(self) -> MediaService:
        return MediaService(self.active_db().media_dir)

    def export_runner(self) -> ExportRunner:
        return ExportRunner(self.config, self.active_db())


def get_workspace(request: Request) -> WorkspaceContext:
    return request.app.state.workspace


def get_strict_evidence(db: DatabaseManager) -> bool:
    return bool(SettingsRepository(db).get("strict_evidence", False))


def get_resume_or_404(db: DatabaseManager, resume_id: str) -> ResumeRecord:
    resume = ResumeRepository(db).get(resume_id)
    if resume is None:
        raise HTTPException(status_code=404, detail="Resume not found")
    return resume


def load_gate_inputs(
    db: DatabaseManager, resume: ResumeRecord
) -> tuple[dict[str, ClaimRecord], Optional[ResumeRecord], bool]:
    claims_by_id = {c.id: c for c in ClaimRepository(db).list_all()}
    paired = (
        ResumeRepository(db).get(resume.paired_resume_id)
        if resume.paired_resume_id
        else None
    )
    strict_evidence = get_strict_evidence(db)
    return claims_by_id, paired, strict_evidence


def serialize_content_and_hash(
    content: CanonicalResumeContent, template_id: str, audience: str
) -> tuple[str, str]:
    content_dump = content.model_dump(mode="json")
    canonical_json = json.dumps(
        content_dump, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    )
    hash_payload = json.dumps(
        {
            "content": content_dump,
            "template_id": template_id,
            "audience": audience,
        },
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    content_hash = hashlib.sha256(hash_payload.encode("utf-8")).hexdigest()
    return canonical_json, content_hash


def has_traversal_encoding(raw_path: str, decoded: str) -> bool:
    lowered_raw = raw_path.lower()
    if any(
        token in lowered_raw
        for token in ("%2e%2e", "..%2f", "..%5c", "%2f..", "%5c..", "%00")
    ):
        return True
    if "\x00" in decoded or "\\" in decoded:
        return True
    return False
