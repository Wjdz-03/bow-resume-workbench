import io
from pathlib import Path
import zipfile

from fastapi.testclient import TestClient
import pytest

from app.config import PROJECT_ROOT, AppConfig
from app.main import create_app

_LATEX_TEMPLATES = ("latex-asu", "latex-compact", "latex-academic")

_TINY_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15c4\x00\x00\x00\rIDATx\x9cc`\x00\x00\x00"
    b"\x02\x00\x01H\xaf\xa4q\x00\x00\x00\x00IEND\xaeB`\x82"
)

_STUB_PREAMBLE = """% @@TEMPLATE-ONLY-START@@
% stub preamble comment
% @@TEMPLATE-ONLY-END@@
\\newlength{\\asuphotowidth}
\\newlength{\\asuheadtextwidth}
\\newcommand{\\asuphoto}[1]{\\includegraphics{#1}}
"""

_STUB_TEX_TEMPLATE = """% !TEX program = xelatex
% variant: {variant}
\\documentclass[a4paper,10pt]{{ctexart}}
% @PREAMBLE
\\newcommand{{\\asuname}}[1]{{{{\\LARGE\\bfseries #1}}\\par}}
\\newcommand{{\\asumeta}}[1]{{{{\\small #1}}\\par}}
\\newcommand{{\\asuentry}}[2]{{\\textbf{{#1}}\\hfill{{\\small #2}}\\par}}
\\begin{{document}}
% @PHOTOWIDTH
\\begin{{minipage}}{{\\asuheadtextwidth}}
% @NAME
% @CONTACT
% @HEADLINE
\\end{{minipage}}%
% @PHOTO
% @EDUCATION
% @EXPERIENCE
% @PROJECTS
% @SCHOOL
% @SKILLS
% @SELF_EVALUATION
\\end{{document}}
"""

_STUB_ASU_BUILD_MJS = """import fs from 'node:fs';
const [shellPath, outPath] = process.argv.slice(2);
const html = fs.readFileSync(shellPath, 'utf8');
const built = html
  .replace('  <base href="../">\\n', '')
  .replace('  <link rel="stylesheet" href="frame/asu/base.css">', '  <style>body{margin:0}</style>')
  .replace('  <!-- @ASU_TOOLBAR -->', '<div class="toolbar">stub</div>')
  .replace('  <!-- @ASU_EDITOR -->', '<script>// stub</script>');
fs.writeFileSync(outPath, built, 'utf8');
"""

_STUB_CLASSIC_INLINE_MJS = """import fs from 'node:fs';
const [shellPath, outPath] = process.argv.slice(2);
const html = fs.readFileSync(shellPath, 'utf8');
const built = html
  .replace(' design-preview', '')
  .replace('<link rel="stylesheet" href="../frame/base.css">', '<style>body{margin:0}</style>');
fs.writeFileSync(outPath, built, 'utf8');
"""

_STUB_PDF_MJS = """import fs from 'node:fs';
const args = process.argv.slice(2);
const htmlPath = args[0];
const outIdx = args.indexOf('--out');
const outPath = args[outIdx + 1];
fs.writeFileSync(outPath, `%PDF-1.4\\n% ${htmlPath}\\n%%EOF\\n`, 'utf8');
"""


def _build_stub_config(tmp_path: Path) -> AppConfig:
    assets_dir = tmp_path / "asu_assets"
    skills_dir = tmp_path / "asu_skills"
    scripts_dir = skills_dir / "make-resume" / "scripts"
    global_scripts_dir = tmp_path / "asu_scripts"
    temp_dir = tmp_path / "temp"

    (assets_dir / "icons").mkdir(parents=True)
    (assets_dir / "frame" / "asu").mkdir(parents=True)
    (assets_dir / "latex-resume" / "frame").mkdir(parents=True)
    scripts_dir.mkdir(parents=True)
    global_scripts_dir.mkdir(parents=True)
    temp_dir.mkdir(parents=True)

    (assets_dir / "icons" / "phone.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg"></svg>', encoding="utf-8"
    )
    (assets_dir / "frame" / "asu" / "base.css").write_text(
        "body { color: #111; }\n", encoding="utf-8"
    )
    (assets_dir / "frame" / "base.css").write_text(
        "body { color: #222; }\n", encoding="utf-8"
    )
    (assets_dir / "fictional-resume-photo.png").write_bytes(_TINY_PNG)
    (assets_dir / "latex-resume" / "frame" / "preamble.tex").write_text(
        _STUB_PREAMBLE, encoding="utf-8"
    )
    for fname, variant in (
        ("template.tex", "asu"),
        ("compact.tex", "compact"),
        ("academic.tex", "academic"),
    ):
        (assets_dir / "latex-resume" / fname).write_text(
            _STUB_TEX_TEMPLATE.format(variant=variant), encoding="utf-8"
        )

    (scripts_dir / "build-asu-resume.mjs").write_text(_STUB_ASU_BUILD_MJS, encoding="utf-8")
    (scripts_dir / "inline-template.mjs").write_text(
        _STUB_CLASSIC_INLINE_MJS, encoding="utf-8"
    )
    (scripts_dir / "export-resume-pdf.mjs").write_text(_STUB_PDF_MJS, encoding="utf-8")

    return AppConfig(
        asu_assets_dir=assets_dir,
        asu_skills_dir=skills_dir,
        asu_scripts_dir=global_scripts_dir,
        workspace_dir=tmp_path / "workspace_real",
        demo_workspace_dir=tmp_path / "workspace_demo",
        preferred_temp_dir=temp_dir,
    )


def _assert_latex_download(dl_resp, filename: str) -> None:
    assert dl_resp.status_code == 200
    assert "attachment" in dl_resp.headers.get("content-disposition", "").lower()
    assert len(dl_resp.content) > 0
    if filename.endswith(".zip"):
        with zipfile.ZipFile(io.BytesIO(dl_resp.content), "r") as zf:
            tex_files = [name for name in zf.namelist() if name.endswith(".tex")]
            assert tex_files, f"Expected .tex entry in {filename}"
            combined = "\n".join(zf.read(name).decode("utf-8") for name in tex_files)
            assert "\\begin{document}" in combined
    else:
        assert "\\begin{document}" in dl_resp.text


def _assert_full_draft_export_matrix(client: TestClient, resume_id: str) -> None:
    # Preview returns bridge script + gate_report
    preview = client.post(f"/api/resumes/{resume_id}/preview", json={})
    assert preview.status_code == 200
    pv = preview.json()
    assert "workbench-preview-bridge" in pv["html"]
    assert "gate_report" in pv
    assert isinstance(pv["gate_report"]["blocker_count"], int)

    # Draft HTML export + download
    html_exp = client.post(
        f"/api/resumes/{resume_id}/export",
        json={"format": "html", "mode": "draft"},
    )
    assert html_exp.status_code == 200
    html_meta = html_exp.json()
    assert html_meta["filename"].endswith("-DRAFT.html")
    assert "gate_report" in html_meta
    html_dl = client.get(html_meta["download_url"])
    assert html_dl.status_code == 200
    assert "attachment" in html_dl.headers.get("content-disposition", "").lower()
    assert len(html_dl.content) > 0
    assert "<!doctype html>" in html_dl.text.lower()

    # Draft PDF export + download
    pdf_exp = client.post(
        f"/api/resumes/{resume_id}/export",
        json={"format": "pdf", "mode": "draft"},
    )
    assert pdf_exp.status_code == 200
    pdf_meta = pdf_exp.json()
    assert pdf_meta["filename"].endswith("-DRAFT.pdf")
    assert "gate_report" in pdf_meta
    pdf_dl = client.get(pdf_meta["download_url"])
    assert pdf_dl.status_code == 200
    assert "attachment" in pdf_dl.headers.get("content-disposition", "").lower()
    assert len(pdf_dl.content) > 0
    assert pdf_dl.content.startswith(b"%PDF-")

    # All 3 LaTeX templates (draft) + download
    for latex_tpl in _LATEX_TEMPLATES:
        tex_exp = client.post(
            f"/api/resumes/{resume_id}/export",
            json={
                "format": "latex",
                "mode": "draft",
                "latex_template_id": latex_tpl,
            },
        )
        assert tex_exp.status_code == 200, f"{latex_tpl} export failed: {tex_exp.text}"
        tex_meta = tex_exp.json()
        assert "gate_report" in tex_meta
        tex_dl = client.get(tex_meta["download_url"])
        _assert_latex_download(tex_dl, tex_meta["filename"])


def _require_live_asu_assets(cfg: AppConfig) -> None:
    probe_paths = (
        cfg.asu_assets_dir / "frame" / "asu" / "base.css",
        cfg.asu_assets_dir / "latex-resume" / "frame" / "preamble.tex",
        cfg.asu_assets_dir / "latex-resume" / "template.tex",
        cfg.asu_assets_dir / "latex-resume" / "compact.tex",
        cfg.asu_assets_dir / "latex-resume" / "academic.tex",
        cfg.asu_skills_dir / "make-resume" / "scripts" / "build-asu-resume.mjs",
        cfg.asu_skills_dir / "make-resume" / "scripts" / "inline-template.mjs",
        cfg.asu_skills_dir / "make-resume" / "scripts" / "export-resume-pdf.mjs",
    )
    try:
        for path in probe_paths:
            if not path.is_file():
                pytest.skip(f"Live ASu asset unavailable: {path}")
            with path.open("rb") as fh:
                fh.read(16)
    except PermissionError as exc:
        pytest.skip(f"Sandbox denied read access to ASu assets: {exc}")


def test_start_and_dev_scripts_exist_and_reference_local_server() -> None:
    start_bat = PROJECT_ROOT / "start.bat"
    dev_bat = PROJECT_ROOT / "dev.bat"
    assert start_bat.is_file(), "start.bat must exist at repo root"
    assert dev_bat.is_file(), "dev.bat must exist at repo root"

    start_text = start_bat.read_text(encoding="utf-8")
    assert "chcp 65001" in start_text.lower()
    assert "8765" in start_text
    assert "app.main:app" in start_text
    assert "/api/health" in start_text
    assert "frontend\\dist\\index.html" in start_text

    dev_text = dev_bat.read_text(encoding="utf-8")
    assert "chcp 65001" in dev_text.lower()
    assert "8765" in dev_text
    assert "5173" in dev_text
    assert "app.main:app" in dev_text
    assert "--reload" in dev_text
    assert "npm --prefix frontend run dev -- --host 127.0.0.1" in dev_text


def test_milestone1_dist_hosting_and_demo_full_stack_smoke(tmp_path: Path) -> None:
    dist_index = PROJECT_ROOT / "frontend" / "dist" / "index.html"
    assert dist_index.is_file(), "frontend/dist/index.html must be built before smoke test"

    cfg = _build_stub_config(tmp_path)
    # Leave frontend_dist_dir=None to verify default PROJECT_ROOT/frontend/dist serving.
    app = create_app(config=cfg)
    with TestClient(app) as client:
        for spa_route in ("/", "/studio"):
            resp = client.get(spa_route)
            assert resp.status_code == 200
            assert "text/html" in resp.headers.get("content-type", "")
            assert "<!doctype html>" in resp.text.lower()

        missing_api = client.get("/api/nonexistent")
        assert missing_api.status_code == 404
        assert missing_api.headers.get("content-type", "").startswith("application/json")

        switched = client.post("/api/workspace/switch-mode", json={"mode": "demo"})
        assert switched.status_code == 200
        assert switched.json()["mode"] == "demo"

        resumes = client.get("/api/resumes")
        assert resumes.status_code == 200
        resume_list = resumes.json()
        assert len(resume_list) >= 1
        resume_id = resume_list[0]["id"]

        _assert_full_draft_export_matrix(client, resume_id)


def test_live_milestone1_full_export_matrix(tmp_path: Path) -> None:
    cfg = AppConfig(
        workspace_dir=tmp_path / "workspace_real",
        demo_workspace_dir=tmp_path / "workspace_demo",
        preferred_temp_dir=tmp_path / "temp",
    )
    _require_live_asu_assets(cfg)

    app = create_app(config=cfg)
    with TestClient(app) as client:
        root = client.get("/")
        assert root.status_code == 200
        assert "<!doctype html>" in root.text.lower()

        health = client.get("/api/health")
        assert health.status_code == 200
        h = health.json()
        assert h["status"] == "ok"
        assert h["asu_assets_ok"] is True
        assert h["asu_scripts_ok"] is True
        assert h["node_ok"] is True

        css = client.get("/api/assets/asu/frame/asu/base.css")
        assert css.status_code == 200
        assert len(css.content) > 0

        switched = client.post("/api/workspace/switch-mode", json={"mode": "demo"})
        assert switched.status_code == 200
        resume_id = client.get("/api/resumes").json()[0]["id"]

        if cfg.detect_browser_path() is None:
            pytest.skip("No Edge/Chrome executable detected for live PDF export")

        _assert_full_draft_export_matrix(client, resume_id)
