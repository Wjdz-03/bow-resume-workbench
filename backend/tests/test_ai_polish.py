import asyncio
import json
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient
import httpx
import pytest

from app.config import AppConfig
from app.db.connection import DatabaseManager
from app.db.repositories.claims import ClaimRepository
from app.db.repositories.comments import CommentRepository
from app.db.repositories.resumes import ResumeRepository
from app.main import create_app
from app.services.ai_polish import (
    PiiRedactor,
    audit_candidate_metrics,
    extract_node_context,
    stream_polish_comment,
)
from app.services.demo_seeder import seed_demo_workspace
from app.services.env_store import (
    LlmRuntimeConfig,
    load_llm_config,
    mask_api_key,
    save_llm_config,
)
from app.services.llm_client import (
    LlmClientError,
    _build_async_client,
    fetch_models,
    fetch_models_with_base_url,
    is_loopback_url,
    normalize_base_url,
    test_connection as probe_llm_connection,
)


def _cfg(tmp_path: Path) -> AppConfig:
    return AppConfig(
        workspace_dir=tmp_path / "workspace_real",
        demo_workspace_dir=tmp_path / "workspace_demo",
        preferred_temp_dir=tmp_path / "temp",
        env_file=tmp_path / ".env",
        llm_base_url="",
        llm_api_key="",
        llm_model="",
        llm_redact_pii=True,
    )


def _parse_sse(chunks: list[str]) -> list[tuple[str, dict[str, Any]]]:
    events: list[tuple[str, dict[str, Any]]] = []
    text = "".join(chunks)
    for block in text.split("\n\n"):
        block = block.strip()
        if not block:
            continue
        ev_name = "message"
        data_lines: list[str] = []
        for line in block.splitlines():
            if line.startswith("event:"):
                ev_name = line[6:].strip()
            elif line.startswith("data:"):
                data_lines.append(line[5:].strip())
        if data_lines:
            events.append((ev_name, json.loads("\n".join(data_lines))))
    return events


def test_normalize_base_url_handles_magpie_and_relays() -> None:
    assert normalize_base_url("http://127.0.0.1:3425/v1/") == "http://127.0.0.1:3425/v1"
    assert (
        normalize_base_url("https://api.example.com/v1/chat/completions")
        == "https://api.example.com/v1"
    )
    assert (
        normalize_base_url("https://dashscope.aliyuncs.com/compatible-mode/v1/models")
        == "https://dashscope.aliyuncs.com/compatible-mode/v1"
    )
    assert normalize_base_url("") == ""

    with pytest.raises(ValueError):
        normalize_base_url("ftp://example.com/v1")
    with pytest.raises(ValueError):
        normalize_base_url("http://127.0.0.1:3425/v1 bad")


def test_loopback_urls_bypass_system_proxy_and_auto_fallback_to_v1(monkeypatch: pytest.MonkeyPatch) -> None:
    assert is_loopback_url("http://127.0.0.1:3425/v1") is True
    assert is_loopback_url("http://localhost:3425") is True
    assert is_loopback_url("http://[::1]:3425/v1") is True
    assert is_loopback_url("https://api.deepseek.com/v1") is False

    # Even with a Windows/Clash HTTP proxy in env, loopback client MUST NOT bind any proxy!
    monkeypatch.setenv("HTTP_PROXY", "http://127.0.0.1:30315")
    monkeypatch.setenv("HTTPS_PROXY", "http://127.0.0.1:30315")
    loopback_client = _build_async_client(
        "http://127.0.0.1:3425/v1", timeout=httpx.Timeout(5.0)
    )
    assert loopback_client._mounts == {}
    asyncio.run(loopback_client.aclose())

    # Root URL without /v1 falls back cleanly from /models (404) to /v1/models (200)
    seen_paths: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_paths.append(request.url.path)
        if request.url.path == "/v1/models":
            return httpx.Response(200, json={"data": [{"id": "magpie/gpt-4o"}]})
        return httpx.Response(404, json={"error": {"message": "not found"}})

    resolved_url, models = asyncio.run(
        fetch_models_with_base_url(
            LlmRuntimeConfig(base_url="http://127.0.0.1:3425", api_key="", model=""),
            transport=httpx.MockTransport(handler),
        )
    )
    assert seen_paths == ["/models", "/v1/models"]
    assert resolved_url == "http://127.0.0.1:3425/v1"
    assert models == ["magpie/gpt-4o"]


def test_env_store_preserves_existing_lines_and_masks_keys(tmp_path: Path) -> None:
    cfg = _cfg(tmp_path)
    cfg.env_file.write_text("# User comment\nCUSTOM_FLAG=keep_me\n", encoding="utf-8")

    saved = save_llm_config(
        cfg,
        base_url="http://127.0.0.1:3425/v1",
        api_key="sk-magpie-secret-9876",
        model="gpt-4o-mini",
        redact_pii=True,
    )
    assert saved.base_url == "http://127.0.0.1:3425/v1"
    assert saved.api_key == "sk-magpie-secret-9876"
    assert saved.model == "gpt-4o-mini"
    assert saved.redact_pii is True
    assert mask_api_key(saved.api_key) == "sk-m••••9876"

    raw_env = cfg.env_file.read_text(encoding="utf-8")
    assert "# User comment" in raw_env
    assert "CUSTOM_FLAG=keep_me" in raw_env
    assert "LLM_BASE_URL=http://127.0.0.1:3425/v1" in raw_env

    # Updating model without passing api_key preserves existing key
    updated = save_llm_config(cfg, model="claude-sonnet-4-5", redact_pii=False)
    assert updated.api_key == "sk-magpie-secret-9876"
    assert updated.model == "claude-sonnet-4-5"
    assert updated.redact_pii is False

    # Explicit clear_api_key removes key
    cleared = save_llm_config(cfg, clear_api_key=True)
    assert cleared.api_key == ""
    assert load_llm_config(cfg).api_key == ""

    # Reject newline injection
    with pytest.raises(ValueError):
        save_llm_config(cfg, model="bad\nINJECTED=1")


def test_fetch_models_and_connection_with_keyless_magpie_gateway() -> None:
    captured_headers: list[dict[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured_headers.append(dict(request.headers))
        if request.url.path.endswith("/models"):
            return httpx.Response(
                200,
                json={"data": [{"id": "gpt-4o-mini"}, {"id": "claude-3-7-sonnet"}]},
            )
        if request.url.path.endswith("/chat/completions"):
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {"message": {"role": "assistant", "content": "<think>ok</think>OK"}}
                    ]
                },
            )
        return httpx.Response(404, json={"error": {"message": "not found"}})

    transport = httpx.MockTransport(handler)
    cfg = LlmRuntimeConfig(base_url="http://127.0.0.1:3425/v1", api_key="", model="")

    models = asyncio.run(fetch_models(cfg, transport=transport))
    assert models == ["claude-3-7-sonnet", "gpt-4o-mini"]
    assert "authorization" not in {k.lower() for k in captured_headers[0]}

    probe = asyncio.run(probe_llm_connection(cfg, transport=transport))
    assert probe.ok is True
    assert probe.model == "claude-3-7-sonnet"
    assert probe.reply_preview == "OK"
    assert probe.available_models == ["claude-3-7-sonnet", "gpt-4o-mini"]


def test_fetch_models_maps_401_error_clearly() -> None:
    def handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"error": {"message": "invalid token"}})

    cfg = LlmRuntimeConfig(
        base_url="https://api.example.com/v1", api_key="sk-bad", model="gpt-4o"
    )
    with pytest.raises(LlmClientError) as exc_info:
        asyncio.run(fetch_models(cfg, transport=httpx.MockTransport(handler)))
    assert exc_info.value.status_code == 401
    assert "鉴权失败" in exc_info.value.message


def test_unknown_api_post_returns_404_instead_of_405(tmp_path: Path) -> None:
    cfg = _cfg(tmp_path)
    dist_dir = tmp_path / "dist"
    dist_dir.mkdir()
    (dist_dir / "index.html").write_text("<!doctype html><html></html>", encoding="utf-8")
    app = create_app(config=cfg, frontend_dist_dir=dist_dir)
    with TestClient(app) as client:
        resp = client.post("/api/does-not-exist", json={})
        assert resp.status_code == 404
        assert resp.json()["detail"] == "API endpoint not found"


def test_polish_stream_redacts_pii_and_retries_fabricated_numbers(tmp_path: Path) -> None:
    db = DatabaseManager(tmp_path / "demo")
    db.init_db()
    seed_demo_workspace(db)

    resume = ResumeRepository(db).get("demo-res-main")
    assert resume is not None
    claim = ClaimRepository(db).get("demo-claim-001")
    assert claim is not None
    comments = CommentRepository(db).list_by_resume("demo-res-main")
    assert len(comments) == 1

    # Verify PII redactor roundtrip directly
    redactor = PiiRedactor.from_profile(resume.content.profile)
    redacted = redactor.redact("联系林知远：138-0000-0001 / linzhiyuan@example.com")
    assert "林知远" not in redacted
    assert "138-0000-0001" not in redacted
    assert "linzhiyuan@example.com" not in redacted
    assert redactor.restore(redacted) == "联系林知远：138-0000-0001 / linzhiyuan@example.com"

    # Attempt 1 fabricates 99.9% & 500ms; Attempt 2 obeys allowed metrics from claim-001.
    sent_bodies: list[dict[str, Any]] = []
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        sent_bodies.append(json.loads(request.content.decode("utf-8")))
        if call_count == 1:
            reply = json.dumps(
                {
                    "conservative": {
                        "label": "检索链路：",
                        "text": "主导混合检索改造，将 P95 延迟由 1.8s 降至 650ms，可用性达 99.9%。",
                        "rationale": "首次尝试引入了未核实数值。",
                    },
                    "impactful": {
                        "label": "检索优化：",
                        "text": "重构检索流水线，在 120 条样本上 P95 降至 650ms，Top-5 命中率达 91%。",
                        "rationale": "强化动作与量化结果。",
                    },
                },
                ensure_ascii=False,
            )
        else:
            reply = (
                "```json\n"
                + json.dumps(
                    {
                        "conservative": {
                            "label": "检索链路：",
                            "text": "主导文档解析与混合检索链路，基于 **3 项核心回归评测集（120 条样本）** 将 P95 延迟由 **1.8s 降至 650ms**，Top-5 命中率达 **91%**。",
                            "rationale": "去除无来源数值并保持表达精炼。",
                        },
                        "impactful": {
                            "label": "检索架构：",
                            "text": "重构文档切片与向量/关键词混合召回链路，在 **3 项回归评测集（120 条样本）** 上将 P95 延迟从 **1.8s 压缩至 650ms**，**Top-5 命中率提升至 91%**。",
                            "rationale": "强化动作动词与岗位关键词，严守事实边界。",
                        },
                    },
                    ensure_ascii=False,
                )
                + "\n```"
            )
        return httpx.Response(
            200,
            json={"choices": [{"message": {"role": "assistant", "content": reply}}]},
        )

    llm_cfg = LlmRuntimeConfig(
        base_url="http://127.0.0.1:3425/v1",
        api_key="",
        model="gpt-4o-mini",
        redact_pii=True,
    )

    async def collect() -> list[str]:
        out: list[str] = []
        async for chunk in stream_polish_comment(
            llm_config=llm_cfg,
            resume=resume,
            node_id="projects.proj-1.bullets.pb-1",
            claim=claim,
            comment=comments[0],
            instruction="请帮林知远精简表达并突出核心延迟收益",
            transport=httpx.MockTransport(handler),
        ):
            out.append(chunk)
        return out

    chunks = asyncio.run(collect())
    events = _parse_sse(chunks)

    assert call_count == 2
    # PII must have been redacted before sending to LLM
    assert "林知远" not in json.dumps(sent_bodies[0], ensure_ascii=False)
    assert "[候选人姓名]" in json.dumps(sent_bodies[0], ensure_ascii=False)
    # Retry message must call out fabricated 99.9%
    assert "99.9%" in json.dumps(sent_bodies[1], ensure_ascii=False)

    warning_events = [data for name, data in events if name == "warning"]
    assert len(warning_events) == 1
    assert warning_events[0]["code"] == "NUMERIC_FABRICATION_RETRY"
    assert "99.9%" in warning_events[0]["drifted_metrics"]

    result_events = [data for name, data in events if name == "result"]
    assert len(result_events) == 1
    res = result_events[0]
    assert res["retries_used"] == 1
    assert res["redacted_pii"] is True
    assert len(res["candidates"]) == 2
    assert all(c["passed_audit"] is True for c in res["candidates"])
    assert any(name == "done" and data.get("ok") is True for name, data in events)


def test_ai_config_api_persists_across_demo_reset_and_never_leaks_key(tmp_path: Path) -> None:
    cfg = _cfg(tmp_path)
    app = create_app(config=cfg)
    with TestClient(app) as client:
        initial = client.get("/api/ai/config")
        assert initial.status_code == 200
        assert initial.json()["configured"] is False
        assert initial.json()["has_api_key"] is False

        saved = client.put(
            "/api/ai/config",
            json={
                "base_url": "http://127.0.0.1:3425/v1/",
                "api_key": "sk-secret-demo-1234",
                "model": "gpt-4o-mini",
                "redact_pii": True,
            },
        )
        assert saved.status_code == 200
        body = saved.json()
        assert body["base_url"] == "http://127.0.0.1:3425/v1"
        assert body["model"] == "gpt-4o-mini"
        assert body["has_api_key"] is True
        assert body["api_key_masked"] == "sk-s••••1234"
        assert "sk-secret-demo-1234" not in saved.text
        assert body["configured"] is True

        # Switch to demo mode & reset demo DB: AI config in .env must remain intact!
        assert client.post("/api/workspace/switch-mode", json={"mode": "demo"}).status_code == 200
        assert client.post("/api/workspace/reset-demo").status_code == 200
        after_reset = client.get("/api/ai/config").json()
        assert after_reset["base_url"] == "http://127.0.0.1:3425/v1"
        assert after_reset["model"] == "gpt-4o-mini"
        assert after_reset["has_api_key"] is True

        # Existing /api/settings still rejects raw openai_api_key
        assert client.put("/api/settings", json={"openai_api_key": "sk-no"}).status_code == 422


def test_node_context_and_metric_audit_helpers(tmp_path: Path) -> None:
    db = DatabaseManager(tmp_path / "demo")
    db.init_db()
    seed_demo_workspace(db)
    resume = ResumeRepository(db).get("demo-res-main")
    assert resume is not None

    ctx = extract_node_context(resume.content, "experience.exp-1.sub_projects.sub-1.bullets.sb-2")
    assert ctx is not None
    assert ctx.has_label is True
    assert ctx.claim_id == "demo-claim-002"
    assert "3 次指数退避重试" in ctx.text

    assert audit_candidate_metrics("延迟降为 650ms，命中率 91%", ["原延迟 1.8s 降至 650ms，Top-5 91%"]) == []
    assert audit_candidate_metrics("延迟降为 200ms，QPS 5000", ["原延迟 1.8s 降至 650ms"]) == [
        "200ms",
        "5000",
    ]


def test_default_llm_timeout_is_two_minutes_and_supports_env_override(tmp_path: Path) -> None:
    cfg = _cfg(tmp_path)
    assert cfg.llm_timeout_seconds == 120.0
    loaded = load_llm_config(cfg)
    assert loaded.timeout_seconds == 120.0

    cfg.env_file.write_text("LLM_TIMEOUT_SECONDS=180\n", encoding="utf-8")
    overridden = load_llm_config(cfg)
    assert overridden.timeout_seconds == 180.0
