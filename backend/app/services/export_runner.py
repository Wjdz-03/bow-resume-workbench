from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from typing import Optional
from uuid import uuid4

from app.config import AppConfig
from app.db.connection import DatabaseManager
from app.db.repositories.settings import SettingsRepository
from app.db.repositories.snapshots import SnapshotRepository
from app.schemas.claims import ClaimRecord
from app.schemas.comments import ExportRequest, ExportResult, GateReport
from app.schemas.resume import ResumeRecord
from app.services.gate_validator import evaluate_resume_gates
from app.services.html_renderer import render_resume_html
from app.services.latex_builder import build_latex_bundle
from app.services.media_service import MediaService
from app.services.template_registry import get_template_meta

_WIN_FORBIDDEN_RE = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
_HTML_BUILD_TIMEOUT_SECONDS = 30
_PDF_EXPORT_TIMEOUT_SECONDS = 60
_WIN_RESERVED_NAMES = frozenset(
    {
        "CON",
        "PRN",
        "AUX",
        "NUL",
        *(f"COM{i}" for i in range(1, 10)),
        *(f"LPT{i}" for i in range(1, 10)),
    }
)


class ExportBlockedError(Exception):
    """Raised when final export is blocked by one or more gate blockers."""

    def __init__(self, gate_report: GateReport) -> None:
        super().__init__(
            f"Final export blocked by {gate_report.blocker_count} gate blocker(s)."
        )
        self.gate_report = gate_report


def resolve_effective_browser_path(
    config: AppConfig, db: DatabaseManager
) -> Optional[Path]:
    configured = SettingsRepository(db).get("browser_path")
    if isinstance(configured, str) and configured.strip():
        candidate = Path(configured.strip())
        if candidate.is_file():
            return candidate
    return config.detect_browser_path()


def _build_filename_stem(title: str, audience: str, mode: str) -> str:
    cleaned = _WIN_FORBIDDEN_RE.sub("", title or "")
    cleaned = re.sub(r"\.{2,}", ".", cleaned).strip().strip(".")
    if not cleaned or cleaned.upper() in _WIN_RESERVED_NAMES:
        cleaned = "resume"
    if audience == "hr":
        cleaned += "-hr"
    elif audience == "tech":
        cleaned += "-tech"
    if mode == "draft":
        cleaned += "-DRAFT"
    return cleaned


def _copy_referenced_assets(
    rel_paths: list[str], assets_dir: Path, export_dir: Path
) -> None:
    assets_root = assets_dir.resolve()
    export_root = export_dir.resolve()
    for rel in rel_paths:
        norm = rel.strip().replace("\\", "/")
        if (
            not norm
            or norm.startswith("/")
            or re.match(r"^[A-Za-z]:", norm)
            or any(part in ("", ".", "..") for part in norm.split("/"))
        ):
            continue
        src = (assets_root / norm).resolve()
        dst = (export_root / norm).resolve()
        if not src.is_relative_to(assets_root) or not dst.is_relative_to(export_root):
            continue
        if src.is_file():
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)


def _copy_referenced_media(
    media_names: list[str], media_service: MediaService, export_dir: Path
) -> None:
    export_root = export_dir.resolve()
    for fname in media_names:
        src = media_service.resolve_safe_path(fname)
        if not src.is_file():
            continue
        dst = (export_root / "media" / src.name).resolve()
        if not dst.is_relative_to(export_root):
            continue
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)


class ExportRunner:
    """Orchestrates gate checks, ASu Node HTML/PDF rendering, LaTeX bundling, and snapshots."""

    def __init__(self, config: AppConfig, db: DatabaseManager) -> None:
        self.config = config
        self.db = db

    def export_resume(
        self,
        resume: ResumeRecord,
        req: ExportRequest,
        claims_by_id: dict[str, ClaimRecord],
        paired_resume: Optional[ResumeRecord] = None,
        strict_evidence: bool = False,
    ) -> ExportResult:
        gate_report = evaluate_resume_gates(
            resume,
            claims_by_id,
            paired_resume=paired_resume,
            strict_evidence=strict_evidence,
        )
        if req.mode == "final" and not gate_report.can_export_final:
            raise ExportBlockedError(gate_report)

        stem = _build_filename_stem(resume.title, resume.audience, req.mode)
        timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        exports_root = self.db.exports_dir.resolve()
        export_dir = (exports_root / f"{resume.id}-{timestamp}-{uuid4().hex[:8]}").resolve()
        if not export_dir.is_relative_to(exports_root):
            raise ValueError(f"Export directory escapes exports root for resume {resume.id!r}")
        export_dir.mkdir(parents=True, exist_ok=True)

        out_html_path: Optional[Path] = None
        out_pdf_path: Optional[Path] = None
        latex_path: Optional[Path] = None
        primary_path: Path
        effective_template_id: str

        try:
            if req.format in ("html", "pdf"):
                node_bin = shutil.which("node")
                if not node_bin:
                    raise RuntimeError("Node.js executable ('node') not found in PATH.")

                meta = get_template_meta(resume.template_id)
                rendered = render_resume_html(resume.content, resume.template_id, mode="export")
                effective_template_id = resume.template_id

                scripts_dir = self.config.asu_skills_dir / "make-resume" / "scripts"
                if meta.family == "asu":
                    build_script = scripts_dir / "build-asu-resume.mjs"
                elif meta.family == "classic-18":
                    build_script = scripts_dir / "inline-template.mjs"
                else:
                    raise ValueError(
                        f"Template {resume.template_id!r} ({meta.family!r}) cannot be exported as {req.format}."
                    )

                out_html_path = export_dir / f"{stem}.html"
                temp_dir = self.config.resolve_temp_dir()
                shell_path: Optional[Path] = None
                try:
                    with tempfile.NamedTemporaryFile(
                        mode="w",
                        encoding="utf-8",
                        newline="\n",
                        suffix=".html",
                        prefix="wb-shell-",
                        dir=temp_dir,
                        delete=False,
                    ) as tmp_file:
                        tmp_file.write(rendered.html)
                        shell_path = Path(tmp_file.name)

                    subprocess.run(
                        [node_bin, str(build_script), str(shell_path), str(out_html_path)],
                        check=True,
                        capture_output=True,
                        text=True,
                        encoding="utf-8",
                        errors="replace",
                        timeout=_HTML_BUILD_TIMEOUT_SECONDS,
                    )
                finally:
                    if shell_path is not None:
                        shell_path.unlink(missing_ok=True)

                _copy_referenced_assets(
                    rendered.referenced_assets, self.config.asu_assets_dir, export_dir
                )
                _copy_referenced_media(
                    rendered.referenced_media, MediaService(self.db.media_dir), export_dir
                )

                if req.format == "pdf":
                    pdf_script = scripts_dir / "export-resume-pdf.mjs"
                    out_pdf_path = export_dir / f"{stem}.pdf"
                    cmd = [node_bin, str(pdf_script), str(out_html_path), "--out", str(out_pdf_path)]
                    browser = resolve_effective_browser_path(self.config, self.db)
                    if browser is not None:
                        cmd.extend(["--browser", str(browser)])
                    subprocess.run(
                        cmd,
                        check=True,
                        capture_output=True,
                        text=True,
                        encoding="utf-8",
                        errors="replace",
                        timeout=_PDF_EXPORT_TIMEOUT_SECONDS,
                    )
                    primary_path = out_pdf_path
                else:
                    primary_path = out_html_path
            else:
                effective_template_id = req.latex_template_id
                artifact = build_latex_bundle(
                    content=resume.content,
                    latex_template_id=req.latex_template_id,
                    assets_dir=self.config.asu_assets_dir,
                    media_dir=self.db.media_dir,
                    out_dir=export_dir,
                    filename_stem=stem,
                )
                latex_path = artifact.bundle_path
                primary_path = artifact.bundle_path

            content_dump = resume.content.model_dump(mode="json")
            canonical_json = json.dumps(
                content_dump, ensure_ascii=False, sort_keys=True, separators=(",", ":")
            )
            hash_payload = json.dumps(
                {
                    "content": content_dump,
                    "template_id": effective_template_id,
                    "audience": resume.audience,
                },
                ensure_ascii=False,
                sort_keys=True,
                separators=(",", ":"),
            )
            content_hash = hashlib.sha256(hash_payload.encode("utf-8")).hexdigest()

            snapshot = SnapshotRepository(self.db).create(
                resume_id=resume.id,
                trigger_type="export",
                label=f"{req.format}:{req.mode}:{primary_path.name}",
                content_json=canonical_json,
                content_hash=content_hash,
                export_dir=str(export_dir),
                pdf_path=str(out_pdf_path) if out_pdf_path is not None else None,
                artifact_format=req.format,
                primary_artifact_path=str(primary_path),
            )
        except Exception:
            shutil.rmtree(export_dir, ignore_errors=True)
            raise

        return ExportResult(
            snapshot_id=snapshot["id"],
            format=req.format,
            mode=req.mode,
            filename=primary_path.name,
            export_dir=str(export_dir),
            html_path=str(out_html_path) if out_html_path is not None else None,
            pdf_path=str(out_pdf_path) if out_pdf_path is not None else None,
            latex_path=str(latex_path) if latex_path is not None else None,
            download_url=f"/api/exports/{snapshot['id']}/download",
            gate_report=gate_report,
        )
