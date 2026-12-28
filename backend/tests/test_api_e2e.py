from pathlib import Path
import sqlite3
import zipfile

from fastapi.testclient import TestClient
import pytest

from app.config import AppConfig

_TINY_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15c4\x00\x00\x00\rIDATx\x9cc`\x00\x00\x00"
    b"\x02\x00\x01H\xaf\xa4q\x00\x00\x00\x00IEND\xaeB`\x82"
)

_FAKE_PREAMBLE = """% @@TEMPLATE-ONLY-START@@
% stub preamble comment
% @@TEMPLATE-ONLY-END@@
\\newlength{\\asuphotowidth}
\\newlength{\\asuheadtextwidth}
\\newcommand{\\asuphoto}[1]{\\includegraphics{#1}}
"""

_FAKE_TEX_TEMPLATE = """% !TEX program = xelatex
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
const browserIdx = args.indexOf('--browser');
const outPath = args[outIdx + 1];
const browser = browserIdx >= 0 ? args[browserIdx + 1] : '';
fs.writeFileSync(outPath, `%PDF-1.4\\n% browser=${browser} src=${htmlPath}\\n%%EOF\\n`, 'utf8');
"""

_SAMPLE_ASU_HTML = """<!doctype html>
<html lang="zh-CN">
<body>
  <main class="sheet">
    <header class="header-grid">
      <div>
        <h1>周明远</h1>
        <div class="meta-row">
          <img class="meta-icon" src="icons/phone.svg" alt="电话"><span>139-0000-0002</span>
          <span class="separator">|</span>
          <img class="meta-icon" src="icons/envelope.svg" alt="邮箱"><span>zhoumingyuan@example.com</span>
        </div>
        <div class="meta-row">2028 届 · 后端工程师 · 杭州</div>
      </div>
    </header>
    <section class="section">
      <h2 class="section-title">教育经历</h2>
      <div class="company">
        <div class="company-name">测试大学 <span class="education-major">· 计算机科学硕士</span></div>
        <div class="company-meta">2025.09 - 2028.06</div>
      </div>
    </section>
    <section class="section">
      <h2 class="section-title">项目经历</h2>
      <div class="company">
        <div class="company-name">示例实验室</div>
        <div class="company-meta">2025.10 - 2026.02</div>
      </div>
      <article class="project">
        <div class="project-title">示例任务队列　|　Python · Redis</div>
        <ul>
          <li><strong>可靠性：</strong>实现幂等重试与死信队列。</li>
        </ul>
      </article>
    </section>
  </main>
</body>
</html>
"""

_SAMPLE_CLASSIC_HTML = """<!doctype html>
<html lang="zh-CN">
<body>
  <main class="resume-page">
    <header class="resume-header">
      <h1>沈若溪</h1>
      <p class="headline">数据分析师</p>
    </header>
    <section class="resume-section">
      <h2 class="section-title">教育背景</h2>
      <article class="entry">
        <span class="date">2022.09 - 2026.06</span>
        <span class="org">示范学院</span>
        <span class="role">统计学 · 本科</span>
      </article>
    </section>
  </main>
</body>
</html>
"""


def _build_fixture_config(tmp_path: Path) -> AppConfig:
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
        _FAKE_PREAMBLE, encoding="utf-8"
    )
    for fname, variant in (
        ("template.tex", "asu"),
        ("compact.tex", "compact"),
        ("academic.tex", "academic"),
    ):
        (assets_dir / "latex-resume" / fname).write_text(
            _FAKE_TEX_TEMPLATE.format(variant=variant), encoding="utf-8"
        )

    (scripts_dir / "build-asu-resume.mjs").write_text(_STUB_ASU_BUILD_MJS, encoding="utf-8")
    (scripts_dir / "inline-template.mjs").write_text(
        _STUB_CLASSIC_INLINE_MJS, encoding="utf-8"
    )
    (scripts_dir / "export-resume-pdf.mjs").write_text(_STUB_PDF_MJS, encoding="utf-8")

    # Secret sibling file outside assets_dir for path traversal tests
    (tmp_path / "secret.txt").write_text("TOP_SECRET_MARKER", encoding="utf-8")

    return AppConfig(
        asu_assets_dir=assets_dir,
        asu_skills_dir=skills_dir,
        asu_scripts_dir=global_scripts_dir,
        workspace_dir=tmp_path / "workspace_real",
        demo_workspace_dir=tmp_path / "workspace_demo",
        preferred_temp_dir=temp_dir,
    )


def _sample_claim_payload(claim_id: str = "", status: str = "已确认") -> dict:
    return {
        "id": claim_id,
        "category": "项目",
        "tags": ["Python", "API"],
        "source_fact": "实现虚构任务调度服务的幂等重试与 3 项回归测试。",
        "candidate_wording": "实现任务调度幂等重试，补充 3 项回归测试。",
        "sources": (
            [
                {
                    "type": "repository",
                    "location": "https://example.com/mock/scheduler",
                    "public": True,
                }
            ]
            if status == "已确认"
            else []
        ),
        "responsibility_level": "负责模块",
        "verification_status": status,
        "allowed_uses": ["简历"],
        "interview_details": {
            "decisions": ["采用状态表幂等键"],
            "difficulties": ["并发重放"],
            "verification": ["3 项单元测试"],
            "result": "测试通过",
        },
        "boundary": "仅负责调度核心模块。",
        "risk_notes": [],
        "last_verified": "2026-12-10" if status == "已确认" else None,
    }


@pytest.fixture()
def env(tmp_path: Path):
    from app.main import create_app

    cfg = _build_fixture_config(tmp_path)
    app = create_app(config=cfg, frontend_dist_dir=tmp_path / "no_dist")
    with TestClient(app) as client:
        yield client, cfg, tmp_path


def test_health_settings_and_mode_isolation(env) -> None:
    client, cfg, _ = env

    health = client.get("/api/health")
    assert health.status_code == 200
    body = health.json()
    assert body["status"] == "ok"
    assert body["mode"] == "real"
    assert body["asu_assets_ok"] is True
    assert body["asu_scripts_ok"] is True
    assert isinstance(body["node_ok"], bool)
    assert body["workspace_dir"] == str(cfg.workspace_dir)

    settings = client.get("/api/settings")
    assert settings.status_code == 200
    assert settings.json()["strict_evidence"] is False
    assert settings.json()["default_template_id"] == "asu-default"
    assert settings.json()["active_mode"] == "real"

    # Reject API keys and invalid types
    assert client.put("/api/settings", json={"openai_api_key": "sk-fake"}).status_code == 422
    assert client.put("/api/settings", json={"strict_evidence": "yes"}).status_code == 422
    assert client.put("/api/settings", json={"default_template_id": "unknown-tpl"}).status_code == 422

    # Valid update in real workspace
    updated = client.put(
        "/api/settings",
        json={"strict_evidence": True, "default_template_id": "classic-01"},
    )
    assert updated.status_code == 200
    assert updated.json()["strict_evidence"] is True
    assert updated.json()["default_template_id"] == "classic-01"

    # Create a real claim
    real_claim = client.post("/api/claims", json=_sample_claim_payload("real-claim-1"))
    assert real_claim.status_code == 201

    # Switch to demo workspace: auto-seeded, real claim & setting absent
    switched = client.post("/api/workspace/switch-mode", json={"mode": "demo"})
    assert switched.status_code == 200
    assert switched.json()["mode"] == "demo"
    assert switched.json()["workspace_dir"] == str(cfg.demo_workspace_dir)

    demo_claims = client.get("/api/claims").json()
    demo_ids = {c["id"] for c in demo_claims}
    assert "demo-claim-001" in demo_ids
    assert "demo-claim-005" in demo_ids
    assert "real-claim-1" not in demo_ids

    demo_settings = client.get("/api/settings").json()
    assert demo_settings["strict_evidence"] is False
    assert demo_settings["active_mode"] == "demo"

    # Mutate demo workspace then reset it
    assert client.post("/api/claims", json=_sample_claim_payload("demo-temp-99")).status_code == 201
    assert "demo-temp-99" in {c["id"] for c in client.get("/api/claims").json()}
    reset = client.post("/api/workspace/reset-demo")
    assert reset.status_code == 200
    assert reset.json() == {"status": "ok"}
    after_reset_ids = {c["id"] for c in client.get("/api/claims").json()}
    assert "demo-claim-001" in after_reset_ids
    assert "demo-temp-99" not in after_reset_ids

    # Switch back to real workspace: real claim and setting still intact
    back = client.post("/api/workspace/switch-mode", json={"mode": "real"})
    assert back.status_code == 200
    assert {c["id"] for c in client.get("/api/claims").json()} == {"real-claim-1"}
    assert client.get("/api/settings").json()["strict_evidence"] is True


def test_templates_asset_proxy_traversal_and_media_upload(env) -> None:
    client, _, _ = env

    tpl_resp = client.get("/api/templates")
    assert tpl_resp.status_code == 200
    tpl_body = tpl_resp.json()
    assert len(tpl_body["html"]) == 19
    assert len(tpl_body["latex"]) == 3

    # Valid readonly ASu asset proxy
    ok_asset = client.get("/api/assets/asu/icons/phone.svg")
    assert ok_asset.status_code == 200
    assert "image/svg+xml" in ok_asset.headers["content-type"]
    assert "<svg" in ok_asset.text

    assert client.get("/api/assets/asu/does-not-exist.svg").status_code == 404

    # Path traversal guards (Review Focus #1)
    for bad_path in (
        "/api/assets/asu/../../secret.txt",
        "/api/assets/asu/..%2F..%2Fsecret.txt",
        "/api/assets/asu/icons/..%5C..%5Csecret.txt",
        "/api/assets/asu/%2e%2e/%2e%2e/secret.txt",
    ):
        resp = client.get(bad_path)
        assert resp.status_code in (400, 403, 404), f"{bad_path} returned {resp.status_code}"
        assert "TOP_SECRET_MARKER" not in resp.text

    # Encoded traversal explicitly hits guard -> 400 or 403
    encoded_resp = client.get("/api/assets/asu/..%2F..%2Fsecret.txt")
    assert encoded_resp.status_code in (400, 403)

    # Media traversal & extension rejection
    assert client.get("/api/media/..%2Fworkbench.db").status_code == 400
    assert client.get("/api/media/sub/evil.png").status_code == 400

    bad_upload = client.post(
        "/api/media/upload",
        files={"file": ("payload.exe", b"MZ-fake", "application/octet-stream")},
    )
    assert bad_upload.status_code == 400

    # Valid PNG upload + GET roundtrip
    good_upload = client.post(
        "/api/media/upload",
        files={"file": ("avatar.png", _TINY_PNG, "image/png")},
    )
    assert good_upload.status_code == 201
    uploaded = good_upload.json()
    assert uploaded["url"] == f"/api/media/{uploaded['filename']}"
    assert uploaded["rel_path"] == f"media/{uploaded['filename']}"
    assert uploaded["size_bytes"] == len(_TINY_PNG)
    assert len(uploaded["sha256"]) == 64

    fetched = client.get(uploaded["url"])
    assert fetched.status_code == 200
    assert fetched.content == _TINY_PNG
    assert "image/png" in fetched.headers["content-type"]


def test_claims_crud_references_validate_and_ledger_io(env) -> None:
    client, _, _ = env

    # Create with empty ID -> auto claim-<8 hex>
    created_resp = client.post("/api/claims", json=_sample_claim_payload(""))
    assert created_resp.status_code == 201
    created = created_resp.json()
    assert created["id"].startswith("claim-")
    assert len(created["id"]) == len("claim-") + 8
    claim_id = created["id"]

    # Create a second pending claim for filtering
    pending_payload = _sample_claim_payload("claim-pend", status="待确认")
    pending_payload["category"] = "实习"
    pending_payload["source_fact"] = "跟进灰度日志观察，待补充最终报告。"
    pending_payload["candidate_wording"] = "跟进灰度日志指标观察。"
    client.post("/api/claims", json=pending_payload)

    assert len(client.get("/api/claims").json()) == 2
    assert [c["id"] for c in client.get("/api/claims", params={"status": "待确认"}).json()] == [
        "claim-pend"
    ]
    assert [c["id"] for c in client.get("/api/claims", params={"category": "项目", "q": "幂等重试"}).json()] == [
        claim_id
    ]

    # Update via PUT
    updated_payload = _sample_claim_payload("ignored-id")
    updated_payload["candidate_wording"] = "更新后的幂等重试描述，含 3 项回归测试。"
    updated = client.put(f"/api/claims/{claim_id}", json=updated_payload)
    assert updated.status_code == 200
    assert updated.json()["id"] == claim_id
    assert "更新后" in updated.json()["candidate_wording"]

    # Create resume referencing claim_id and verify /references
    res_resp = client.post(
        "/api/resumes",
        json={
            "title": "参考测试简历",
            "content": {
                "projects": [
                    {
                        "id": "p1",
                        "name": "示例调度",
                        "bullets": [
                            {
                                "id": "b1",
                                "label": "幂等：",
                                "text": "实现 3 项回归测试。",
                                "claim_id": claim_id,
                            }
                        ],
                    }
                ]
            },
        },
    )
    assert res_resp.status_code == 201
    res_id = res_resp.json()["id"]

    refs = client.get(f"/api/claims/{claim_id}/references")
    assert refs.status_code == 200
    assert refs.json()["claim_id"] == claim_id
    assert len(refs.json()["references"]) == 1
    assert refs.json()["references"][0]["resume_id"] == res_id
    assert refs.json()["references"][0]["node_id"] == "projects.p1.bullets.b1"

    # Validate current DB claims
    val_ok = client.post("/api/claims/validate")
    assert val_ok.status_code == 200
    assert val_ok.json()["valid"] is True
    assert val_ok.json()["errors"] == []

    val_bad = client.post("/api/claims/validate", json={"schema_version": 99})
    assert val_bad.status_code == 200
    assert val_bad.json()["valid"] is False
    assert val_bad.json()["errors"]

    # Export ledger v1
    exported = client.get("/api/io/export-ledger")
    assert exported.status_code == 200
    ledger = exported.json()
    assert ledger["schema_version"] == 1
    assert len(ledger["claims"]) == 2

    # Invalid import -> 422 with errors
    bad_import = client.post(
        "/api/io/import-ledger", json={"payload": {"schema_version": 2, "claims": []}}
    )
    assert bad_import.status_code == 422
    assert bad_import.json()["errors"]

    # Valid replace import
    new_ledger = dict(ledger)
    new_ledger["claims"] = [
        {
            **_sample_claim_payload("claim-imported-1"),
            "sources": [
                {
                    "type": "repository",
                    "location": "https://example.com/mock/imported",
                    "public": True,
                }
            ],
        }
    ]
    good_import = client.post(
        "/api/io/import-ledger", json={"payload": new_ledger, "mode": "replace"}
    )
    assert good_import.status_code == 200
    assert good_import.json()["imported_count"] == 1
    assert [c["id"] for c in client.get("/api/claims").json()] == ["claim-imported-1"]

    # Delete claim + 404 on second delete
    assert client.delete("/api/claims/claim-imported-1").json() == {"deleted": True}
    assert client.delete("/api/claims/claim-imported-1").status_code == 404


def test_resumes_clone_import_html_snapshots_restore_and_comments(env) -> None:
    client, _, _ = env

    # Create resume with classic-01 derives template_family="classic-18" and syncs content.template
    classic_created = client.post(
        "/api/resumes",
        json={
            "title": "经典模板测试",
            "template_id": "classic-01",
            "content": {"profile": {"name": "模板同步测试"}},
        },
    )
    assert classic_created.status_code == 201
    cc = classic_created.json()
    assert cc["template_id"] == "classic-01"
    assert cc["template_family"] == "classic-18"
    assert cc["content"]["template"]["template_id"] == "classic-01"
    assert cc["content"]["template"]["family"] == "classic-18"

    # Mismatched template_id + template_family rejected with 422 on POST and PUT
    bad_post = client.post(
        "/api/resumes",
        json={"title": "冲突模板", "template_id": "classic-01", "template_family": "asu"},
    )
    assert bad_post.status_code == 422
    bad_put = client.put(
        f"/api/resumes/{cc['id']}",
        json={"template_id": "classic-01", "template_family": "asu"},
    )
    assert bad_put.status_code == 422
    bad_put_family_only = client.put(
        f"/api/resumes/{cc['id']}",
        json={"template_family": "asu"},
    )
    assert bad_put_family_only.status_code == 422

    # Updating content without template keeps content.template synced, snapshot + switch + restore preserves classic-01
    cc_upd = client.put(
        f"/api/resumes/{cc['id']}",
        json={"content": {"profile": {"name": "经典一版"}}},
    )
    assert cc_upd.status_code == 200
    assert cc_upd.json()["content"]["template"]["template_id"] == "classic-01"
    assert cc_upd.json()["content"]["template"]["family"] == "classic-18"

    cc_snap = client.post(f"/api/resumes/{cc['id']}/snapshots", json={"label": "classic-01 快照"})
    assert cc_snap.status_code == 201

    switched = client.put(f"/api/resumes/{cc['id']}", json={"template_id": "classic-02"})
    assert switched.status_code == 200
    assert switched.json()["template_id"] == "classic-02"
    assert switched.json()["content"]["template"]["template_id"] == "classic-02"
    assert switched.json()["content"]["template"]["family"] == "classic-18"

    restored_cc = client.post(
        f"/api/resumes/{cc['id']}/snapshots/{cc_snap.json()['id']}/restore"
    )
    assert restored_cc.status_code == 200
    rc = restored_cc.json()
    assert rc["template_id"] == "classic-01"
    assert rc["template_family"] == "classic-18"
    assert rc["content"]["template"]["template_id"] == "classic-01"
    assert rc["content"]["template"]["family"] == "classic-18"

    assert client.delete(f"/api/resumes/{cc['id']}").status_code == 200

    # Create resume
    created = client.post(
        "/api/resumes",
        json={"title": "主版本简历", "target_role": "后端工程师", "audience": "general"},
    )
    assert created.status_code == 201
    r1 = created.json()
    r1_id = r1["id"]

    # Get & Update
    assert client.get(f"/api/resumes/{r1_id}").status_code == 200
    assert client.get("/api/resumes/missing").status_code == 404
    upd = client.put(
        f"/api/resumes/{r1_id}",
        json={
            "title": "主版本简历 v1",
            "content": {
                "profile": {"name": "陈星河", "target_role": "后端工程师"},
                "projects": [
                    {
                        "id": "proj-1",
                        "name": "示例网关",
                        "bullets": [
                            {
                                "id": "b1",
                                "label": "限流：",
                                "text": "实现令牌桶限流。",
                            }
                        ],
                    }
                ],
            },
        },
    )
    assert upd.status_code == 200
    assert upd.json()["title"] == "主版本简历 v1"

    # Manual snapshot (must omit huge content_json)
    snap_resp = client.post(f"/api/resumes/{r1_id}/snapshots", json={"label": "初稿存档"})
    assert snap_resp.status_code == 201
    snap = snap_resp.json()
    assert snap["trigger_type"] == "manual"
    assert snap["label"] == "初稿存档"
    assert "content_json" not in snap

    snaps = client.get(f"/api/resumes/{r1_id}/snapshots").json()
    assert len(snaps) == 1
    assert "content_json" not in snaps[0]

    # Modify resume then restore -> auto snapshot created before overwrite
    client.put(
        f"/api/resumes/{r1_id}",
        json={"content": {"profile": {"name": "修改后的姓名"}}},
    )
    restored = client.post(f"/api/resumes/{r1_id}/snapshots/{snap['id']}/restore")
    assert restored.status_code == 200
    assert restored.json()["content"]["profile"]["name"] == "陈星河"

    snaps_after = client.get(f"/api/resumes/{r1_id}/snapshots").json()
    assert len(snaps_after) == 2
    assert any(
        s["trigger_type"] == "auto" and "恢复前自动快照" in s["label"] for s in snaps_after
    )

    # Clone with bidirectional pairing
    cloned_resp = client.post(
        f"/api/resumes/{r1_id}/clone",
        json={"title": "主版本简历（技术面）", "audience": "tech", "pair_with_source": True},
    )
    assert cloned_resp.status_code == 201
    cloned = cloned_resp.json()
    assert cloned["audience"] == "tech"
    assert cloned["paired_resume_id"] == r1_id
    r1_refreshed = client.get(f"/api/resumes/{r1_id}").json()
    assert r1_refreshed["paired_resume_id"] == cloned["id"]

    # Import ASu HTML & classic-18 HTML (normalizes "01" -> "classic-01")
    imp_asu = client.post("/api/resumes/import-html", json={"html": _SAMPLE_ASU_HTML})
    assert imp_asu.status_code == 201
    assert imp_asu.json()["content"]["profile"]["name"] == "周明远"
    assert imp_asu.json()["template_id"] == "asu-default"

    imp_classic = client.post(
        "/api/resumes/import-html",
        json={"html": _SAMPLE_CLASSIC_HTML, "title": "经典模板导入"},
    )
    assert imp_classic.status_code == 201
    assert imp_classic.json()["content"]["profile"]["name"] == "沈若溪"
    assert imp_classic.json()["template_id"] == "classic-01"

    # Comments CRUD + cross-resume guard + sync-gates preserving user comments
    cm_resp = client.post(
        f"/api/resumes/{r1_id}/comments",
        json={
            "node_id": "projects.proj-1.bullets.b1",
            "body": "用户手工批注：补充压测环境。",
            "severity": "info",
        },
    )
    assert cm_resp.status_code == 201
    cm_id = cm_resp.json()["id"]

    # Cross-resume PUT/DELETE returns 404
    assert (
        client.put(f"/api/resumes/{cloned['id']}/comments/{cm_id}", json={"status": "resolved"}).status_code
        == 404
    )
    assert client.delete(f"/api/resumes/{cloned['id']}/comments/{cm_id}").status_code == 404

    upd_cm = client.put(
        f"/api/resumes/{r1_id}/comments/{cm_id}",
        json={"status": "resolved", "body": "已补充说明"},
    )
    assert upd_cm.status_code == 200
    assert upd_cm.json()["status"] == "resolved"

    synced = client.post(f"/api/resumes/{r1_id}/comments/sync-gates")
    assert synced.status_code == 200
    all_comments = synced.json()
    assert any(c["id"] == cm_id and c["author_type"] == "user" for c in all_comments)
    assert any(c["author_type"] == "gate" for c in all_comments)

    # Delete comment & resume
    assert client.delete(f"/api/resumes/{r1_id}/comments/{cm_id}").json() == {"deleted": True}
    assert client.delete(f"/api/resumes/{cloned['id']}").json() == {"deleted": True}
    assert client.delete(f"/api/resumes/{cloned['id']}").status_code == 404


def test_preview_export_gate_block_and_download_guard(env) -> None:
    client, cfg, tmp_path = env

    # Switch to demo workspace for realistic fictional resumes
    assert client.post("/api/workspace/switch-mode", json={"mode": "demo"}).status_code == 200

    # Preview returns bridge script + gate report + supports unsaved override
    preview = client.post(
        "/api/resumes/demo-res-hr/preview",
        json={"template_id": "asu-default"},
    )
    assert preview.status_code == 200
    pv = preview.json()
    assert "workbench-preview-bridge" in pv["html"]
    assert "/api/assets/asu/" in pv["html"]
    assert pv["gate_report"]["can_export_final"] is False
    assert pv["gate_report"]["blocker_count"] >= 1
    assert isinstance(pv["referenced_assets"], list)
    assert isinstance(pv["referenced_media"], list)

    # Preview supports unsaved live content override without mutating DB
    unsaved_preview = client.post(
        "/api/resumes/demo-res-hr/preview",
        json={
            "template_id": "classic-01",
            "content": {"profile": {"name": "未保存预览姓名"}},
        },
    )
    assert unsaved_preview.status_code == 200
    assert "未保存预览姓名" in unsaved_preview.json()["html"]
    assert client.get("/api/resumes/demo-res-hr").json()["content"]["profile"]["name"] == "林知远"

    # Formal export on demo-res-hr is blocked with 422 EXPORT_BLOCKED
    blocked = client.post(
        "/api/resumes/demo-res-hr/export",
        json={"format": "html", "mode": "final"},
    )
    assert blocked.status_code == 422
    blocked_body = blocked.json()
    assert blocked_body["code"] == "EXPORT_BLOCKED"
    assert blocked_body["detail"] == "正式导出被门禁拦截"
    assert blocked_body["gate_report"]["blocker_count"] >= 1

    # Draft HTML export succeeds on demo-res-hr and downloads cleanly
    draft_export = client.post(
        "/api/resumes/demo-res-hr/export",
        json={"format": "html", "mode": "draft"},
    )
    assert draft_export.status_code == 200
    draft_res = draft_export.json()
    assert draft_res["filename"].endswith("-DRAFT.html")
    assert draft_res["download_url"] == f"/api/exports/{draft_res['snapshot_id']}/download"

    dl_html = client.get(draft_res["download_url"])
    assert dl_html.status_code == 200
    assert "attachment" in dl_html.headers.get("content-disposition", "").lower()
    assert "林知远" in dl_html.text

    # Formal LaTeX export succeeds on clean demo-res-main and downloads valid file
    latex_export = client.post(
        "/api/resumes/demo-res-main/export",
        json={"format": "latex", "mode": "final", "latex_template_id": "latex-asu"},
    )
    assert latex_export.status_code == 200
    latex_res = latex_export.json()
    dl_latex = client.get(latex_res["download_url"])
    assert dl_latex.status_code == 200
    if latex_res["filename"].endswith(".zip"):
        with zipfile.ZipFile(latex_res["latex_path"], "r") as zf:
            assert any(name.endswith(".tex") for name in zf.namelist())
    else:
        assert "\\begin{document}" in dl_latex.text

    # Containment guard: snapshot pointing outside exports_dir must return 403
    outside_file = tmp_path / "secret.txt"
    conn = sqlite3.connect(cfg.demo_workspace_dir / "workbench.db")
    try:
        conn.execute(
            """
            INSERT INTO resume_snapshots (
                id, resume_id, trigger_type, label, content_hash,
                content_json, artifact_format, primary_artifact_path,
                export_dir, pdf_path, created_at
            ) VALUES (?, ?, 'export', 'evil', 'hash', '{}', 'html', ?, ?, NULL, '2026-12-01T00:00:00+00:00')
            """,
            ("snap-evil", "demo-res-main", str(outside_file), str(tmp_path)),
        )
        conn.commit()
    finally:
        conn.close()

    evil_dl = client.get("/api/exports/snap-evil/download")
    assert evil_dl.status_code == 403
    assert "TOP_SECRET_MARKER" not in evil_dl.text


def test_spa_fallback_hosting_and_api_404(tmp_path: Path) -> None:
    from app.main import create_app

    cfg = _build_fixture_config(tmp_path)
    dist_dir = tmp_path / "dist"
    (dist_dir / "assets").mkdir(parents=True)
    (dist_dir / "index.html").write_text(
        "<!doctype html><html><body><div id='app'>SPA_SHELL_OK</div></body></html>",
        encoding="utf-8",
    )
    (dist_dir / "assets" / "app.js").write_text("console.log('bundle');", encoding="utf-8")

    app = create_app(config=cfg, frontend_dist_dir=dist_dir)
    with TestClient(app) as client:
        root = client.get("/")
        assert root.status_code == 200
        assert "SPA_SHELL_OK" in root.text

        nested = client.get("/studio/r1")
        assert nested.status_code == 200
        assert "SPA_SHELL_OK" in nested.text

        asset = client.get("/assets/app.js")
        assert asset.status_code == 200
        assert asset.headers["content-type"].startswith("text/javascript")
        assert "console.log('bundle')" in asset.text

        missing_api = client.get("/api/nonexistent")
        assert missing_api.status_code == 404
        assert missing_api.headers["content-type"].startswith("application/json")

        traversal = client.get("/..%2Fsecret.txt")
        assert traversal.status_code in (400, 403, 404)
        assert "TOP_SECRET_MARKER" not in traversal.text


def test_settings_browser_path_wired_to_health_and_pdf_export(env) -> None:
    client, cfg, tmp_path = env
    fake_browser = tmp_path / "custom-chromium.exe"
    fake_browser.write_bytes(b"fake")

    res = client.put("/api/settings", json={"browser_path": str(fake_browser)})
    assert res.status_code == 200
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["browser_path"] == str(fake_browser)

    assert client.post("/api/workspace/switch-mode", json={"mode": "demo"}).status_code == 200
    assert client.put("/api/settings", json={"browser_path": str(fake_browser)}).status_code == 200
    demo_health = client.get("/api/health")
    assert demo_health.json()["browser_path"] == str(fake_browser)

    pdf_export = client.post(
        "/api/resumes/demo-res-main/export",
        json={"format": "pdf", "mode": "final"},
    )
    assert pdf_export.status_code == 200
    pdf_path = Path(pdf_export.json()["pdf_path"])
    assert f"browser={fake_browser}" in pdf_path.read_text(encoding="utf-8")

    # Nonexistent path falls back to config.detect_browser_path().
    assert (
        client.put(
            "/api/settings",
            json={"browser_path": str(tmp_path / "missing-browser.exe")},
        ).status_code
        == 200
    )
    expected = cfg.detect_browser_path()
    assert client.get("/api/health").json()["browser_path"] == (
        str(expected) if expected is not None else None
    )


def test_media_headers_and_svg_csp_hardening(env) -> None:
    client, _, _ = env
    png_up = client.post(
        "/api/media/upload",
        files={"file": ("avatar.png", _TINY_PNG, "image/png")},
    )
    assert png_up.status_code == 201
    png_res = client.get(png_up.json()["url"])
    assert png_res.status_code == 200
    assert png_res.headers.get("x-content-type-options") == "nosniff"
    assert "content-security-policy" not in png_res.headers

    svg_up = client.post(
        "/api/media/upload",
        files={
            "file": (
                "badge.svg",
                b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
                "image/svg+xml",
            )
        },
    )
    assert svg_up.status_code == 201
    svg_res = client.get(svg_up.json()["url"])
    assert svg_res.status_code == 200
    assert svg_res.headers.get("x-content-type-options") == "nosniff"
    assert (
        svg_res.headers.get("content-security-policy")
        == "default-src 'none'; style-src 'unsafe-inline'; sandbox"
    )


def test_workspace_reset_demo_rejects_nested_demo_root(tmp_path: Path) -> None:
    from app.api.deps import WorkspaceContext

    real_dir = tmp_path / "real"
    nested_demo = real_dir / "demo_nested"
    cfg = _build_fixture_config(tmp_path).model_copy(
        update={"workspace_dir": real_dir, "demo_workspace_dir": nested_demo}
    )
    ws = WorkspaceContext(cfg)
    with pytest.raises(RuntimeError, match="overlaps"):
        ws.reset_demo()


def test_import_ledger_replace_is_atomic_and_clone_clears_stale_pairing(
    env, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.db.repositories.claims import ClaimRepository

    client, _, _ = env
    assert client.post("/api/claims", json=_sample_claim_payload("CLM-KEEP")).status_code == 201
    assert client.post("/api/claims", json=_sample_claim_payload("CLM-OLD")).status_code == 201

    # Simulate failure midway through replace import; existing rows must stay intact.
    orig_upsert = ClaimRepository._upsert_in_conn
    calls = {"n": 0}

    def _fail_second(self, conn, claim, now):
        calls["n"] += 1
        if calls["n"] == 2:
            raise RuntimeError("mid-import failure")
        return orig_upsert(self, conn, claim, now)

    base_ledger = client.get("/api/io/export-ledger").json()
    monkeypatch.setattr(ClaimRepository, "_upsert_in_conn", _fail_second)
    with pytest.raises(RuntimeError, match="mid-import failure"):
        client.post(
            "/api/io/import-ledger",
            json={
                "mode": "replace",
                "payload": {
                    **base_ledger,
                    "claims": [
                        _sample_claim_payload("CLM-NEW-1"),
                        _sample_claim_payload("CLM-NEW-2"),
                    ],
                },
            },
        )
    monkeypatch.setattr(ClaimRepository, "_upsert_in_conn", orig_upsert)
    ids_after_fail = {c["id"] for c in client.get("/api/claims").json()}
    assert ids_after_fail == {"CLM-KEEP", "CLM-OLD"}

    ok_replace = client.post(
        "/api/io/import-ledger",
        json={
            "mode": "replace",
            "payload": {
                **base_ledger,
                "claims": [_sample_claim_payload("CLM-NEW-1")],
            },
        },
    )
    assert ok_replace.status_code == 200
    assert {c["id"] for c in client.get("/api/claims").json()} == {"CLM-NEW-1"}

    # Clone pairing must clear stale back-pointer from previous paired resume.
    imp = client.post(
        "/api/resumes/import-html",
        json={"title": "主简历A", "html": _SAMPLE_ASU_HTML, "audience": "hr"},
    )
    assert imp.status_code == 201
    res_a_id = imp.json()["id"]

    clone_b = client.post(
        f"/api/resumes/{res_a_id}/clone",
        json={"title": "版本B", "audience": "tech", "pair_with_source": True},
    )
    assert clone_b.status_code == 201
    res_b_id = clone_b.json()["id"]
    assert client.get(f"/api/resumes/{res_a_id}").json()["paired_resume_id"] == res_b_id
    assert client.get(f"/api/resumes/{res_b_id}").json()["paired_resume_id"] == res_a_id

    clone_c = client.post(
        f"/api/resumes/{res_a_id}/clone",
        json={"title": "版本C", "audience": "tech", "pair_with_source": True},
    )
    assert clone_c.status_code == 201
    res_c_id = clone_c.json()["id"]
    assert client.get(f"/api/resumes/{res_a_id}").json()["paired_resume_id"] == res_c_id
    assert client.get(f"/api/resumes/{res_c_id}").json()["paired_resume_id"] == res_a_id
    assert client.get(f"/api/resumes/{res_b_id}").json()["paired_resume_id"] is None
