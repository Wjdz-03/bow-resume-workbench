from __future__ import annotations

import ipaddress
import re
import time
from typing import Any, Optional
from urllib.parse import urlsplit

import httpx
from pydantic import BaseModel, Field

from app.services.env_store import LlmRuntimeConfig

_THINK_BLOCK_RE = re.compile(r"<think>[\s\S]*?</think>", re.IGNORECASE)
_LOOPBACK_HOSTNAMES = frozenset({"localhost", "127.0.0.1", "::1", "0.0.0.0"})


class LlmClientError(Exception):
    """User-facing error raised when calling an OpenAI-compatible LLM endpoint."""

    def __init__(self, message: str, *, status_code: int = 502) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


class LlmTestResult(BaseModel):
    ok: bool
    latency_ms: int = 0
    base_url: str = ""
    model: str = ""
    reply_preview: str = ""
    available_models: list[str] = Field(default_factory=list)
    error: Optional[str] = None


def normalize_base_url(raw: str) -> str:
    """Validate and normalize an OpenAI-compatible base_url (e.g. Magpie http://127.0.0.1:3425/v1)."""
    cleaned = (raw or "").strip()
    if not cleaned:
        return ""
    if any(ch.isspace() for ch in cleaned):
        raise ValueError("Base URL 不能包含空格或换行符")

    parts = urlsplit(cleaned)
    if parts.scheme.lower() not in {"http", "https"} or not parts.netloc:
        raise ValueError("Base URL 必须以 http:// 或 https:// 开头并包含有效主机名")

    normalized = cleaned.rstrip("/")
    for suffix in ("/chat/completions", "/completions", "/models"):
        if normalized.lower().endswith(suffix):
            normalized = normalized[: -len(suffix)].rstrip("/")
            break
    return normalized


def is_loopback_url(url: str) -> bool:
    """Return True when the URL targets local loopback (must bypass Windows system HTTP/SOCKS proxies)."""
    host = (urlsplit(url).hostname or "").strip().lower()
    if not host:
        return False
    if host in _LOOPBACK_HOSTNAMES or host.endswith(".localhost"):
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def _build_async_client(
    base_url: str,
    *,
    timeout: httpx.Timeout,
    transport: Optional[httpx.AsyncBaseTransport] = None,
) -> httpx.AsyncClient:
    """Build an httpx.AsyncClient that bypasses system proxy for loopback gateways (e.g. Magpie/Ollama)."""
    use_env_proxy = not is_loopback_url(base_url)
    try:
        return httpx.AsyncClient(
            timeout=timeout,
            transport=transport,
            trust_env=use_env_proxy,
        )
    except ImportError:
        # Windows SOCKS proxy without optional `socksio` package: fall back to direct connection.
        return httpx.AsyncClient(
            timeout=timeout,
            transport=transport,
            trust_env=False,
        )


def _build_headers(api_key: str) -> dict[str, str]:
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "User-Agent": "BowResumeWorkbench/1.0",
    }
    cleaned = (api_key or "").strip()
    if cleaned:
        headers["Authorization"] = f"Bearer {cleaned}"
    return headers


def _extract_error_detail(resp: httpx.Response) -> str:
    try:
        data = resp.json()
        if isinstance(data, dict):
            err = data.get("error")
            if isinstance(err, dict) and err.get("message"):
                return str(err["message"])
            if isinstance(err, str) and err.strip():
                return err.strip()
            if data.get("detail"):
                return str(data["detail"])
            if data.get("message"):
                return str(data["message"])
    except Exception:
        pass
    text = (resp.text or "").strip()
    return text[:240] if text else f"HTTP {resp.status_code}"


def _map_http_error(resp: httpx.Response, *, endpoint: str) -> LlmClientError:
    detail = _extract_error_detail(resp)
    code = resp.status_code
    if code in (401, 403):
        return LlmClientError(
            f"API 鉴权失败（HTTP {code}）：请检查 API Key 是否正确或已过期。详情：{detail}",
            status_code=code,
        )
    if code == 404:
        return LlmClientError(
            f"接口地址未找到（HTTP 404，{endpoint}）：请确认 Base URL 填写至 /v1 且模型名称正确。详情：{detail}",
            status_code=404,
        )
    if code == 405:
        return LlmClientError(
            f"目标网关不支持当前请求方式（HTTP 405，{endpoint}）：请确认 Base URL 填写至 /v1；若目标网关未开放 /models 接口，可直接手动填写模型名称并点击「测试连通性」。详情：{detail}",
            status_code=405,
        )
    if code == 429:
        return LlmClientError(
            f"接口触发限流或配额不足（HTTP 429）：请稍后重试或检查账户额度。详情：{detail}",
            status_code=429,
        )
    return LlmClientError(
        f"模型服务返回错误（HTTP {code}）：{detail}",
        status_code=code if 400 <= code < 600 else 502,
    )


def _extract_assistant_content(payload: dict[str, Any]) -> str:
    choices = payload.get("choices")
    if not isinstance(choices, list) or not choices:
        raise LlmClientError("模型响应缺少 choices 字段，请检查接口是否兼容 OpenAI Chat Completions 协议。")
    first = choices[0]
    if not isinstance(first, dict):
        raise LlmClientError("模型响应格式异常（choices[0] 非对象）。")
    message = first.get("message")
    if isinstance(message, dict):
        content = message.get("content")
        if isinstance(content, str) and content.strip():
            return _THINK_BLOCK_RE.sub("", content).strip()
        if isinstance(content, list):
            parts = [
                str(part.get("text", ""))
                for part in content
                if isinstance(part, dict) and part.get("type") in (None, "text", "output_text")
            ]
            joined = "".join(parts).strip()
            if joined:
                return _THINK_BLOCK_RE.sub("", joined).strip()
    text = first.get("text")
    if isinstance(text, str) and text.strip():
        return _THINK_BLOCK_RE.sub("", text).strip()
    raise LlmClientError("模型返回了空内容，请尝试更换模型或重试。")


def _can_try_v1_fallback(base_url: str) -> bool:
    path = urlsplit(base_url).path.strip("/")
    return path == ""


async def fetch_models_with_base_url(
    cfg: LlmRuntimeConfig,
    *,
    transport: Optional[httpx.AsyncBaseTransport] = None,
) -> tuple[str, list[str]]:
    """Call GET {base_url}/models (with automatic /v1 fallback when root URL returns 404)."""
    try:
        base_url = normalize_base_url(cfg.base_url)
    except ValueError as exc:
        raise LlmClientError(str(exc), status_code=422) from exc

    if not base_url:
        raise LlmClientError(
            "请先填写 Base URL（例如 Magpie 本地网关 http://127.0.0.1:3425/v1）。",
            status_code=422,
        )

    candidates = [base_url]
    if _can_try_v1_fallback(base_url):
        candidates.append(f"{base_url}/v1")

    timeout = httpx.Timeout(min(cfg.timeout_seconds, 20.0), connect=10.0)
    last_resp: Optional[httpx.Response] = None
    used_base_url = base_url

    try:
        async with _build_async_client(
            base_url, timeout=timeout, transport=transport
        ) as client:
            for idx, candidate_base in enumerate(candidates):
                url = f"{candidate_base}/models"
                resp = await client.get(url, headers=_build_headers(cfg.api_key))
                last_resp = resp
                used_base_url = candidate_base
                if resp.status_code == 404 and idx + 1 < len(candidates):
                    continue
                break
    except httpx.ConnectError as exc:
        raise LlmClientError(
            f"无法连接到 {base_url}：请确认 Magpie 或目标网关服务已启动，并核对监听端口（Magpie 默认 3425）。",
            status_code=502,
        ) from exc
    except httpx.TimeoutException as exc:
        raise LlmClientError(f"请求模型列表超时（{base_url}/models）。", status_code=504) from exc
    except httpx.HTTPError as exc:
        raise LlmClientError(f"请求模型列表网络异常：{exc}", status_code=502) from exc

    assert last_resp is not None
    if last_resp.status_code >= 400:
        raise _map_http_error(last_resp, endpoint=f"{used_base_url}/models")

    try:
        payload = last_resp.json()
    except ValueError as exc:
        raise LlmClientError("模型列表接口返回的不是合法 JSON。", status_code=502) from exc

    items = payload.get("data") if isinstance(payload, dict) else payload
    if not isinstance(items, list):
        raise LlmClientError("模型列表接口缺少 data 数组。", status_code=502)

    models: list[str] = []
    seen: set[str] = set()
    for item in items:
        model_id = (
            item.get("id")
            if isinstance(item, dict)
            else (item if isinstance(item, str) else None)
        )
        if isinstance(model_id, str) and model_id.strip() and model_id.strip() not in seen:
            seen.add(model_id.strip())
            models.append(model_id.strip())
    models.sort(key=lambda s: s.lower())
    return used_base_url, models


async def fetch_models(
    cfg: LlmRuntimeConfig,
    *,
    transport: Optional[httpx.AsyncBaseTransport] = None,
) -> list[str]:
    """Call GET {base_url}/models on an OpenAI-compatible gateway (e.g. Magpie)."""
    _, models = await fetch_models_with_base_url(cfg, transport=transport)
    return models


async def chat_completion(
    cfg: LlmRuntimeConfig,
    messages: list[dict[str, str]],
    *,
    temperature: float = 0.35,
    max_tokens: int = 1400,
    transport: Optional[httpx.AsyncBaseTransport] = None,
) -> str:
    """Invoke OpenAI-compatible POST {base_url}/chat/completions."""
    try:
        base_url = normalize_base_url(cfg.base_url)
    except ValueError as exc:
        raise LlmClientError(str(exc), status_code=422) from exc

    if not base_url:
        raise LlmClientError("尚未配置模型 Base URL，请先前往「设置」页配置大模型 API。", status_code=400)
    if not cfg.model.strip():
        raise LlmClientError("尚未配置模型名称，请先前往「设置」页拉取或填写模型名。", status_code=400)

    candidates = [base_url]
    if _can_try_v1_fallback(base_url):
        candidates.append(f"{base_url}/v1")

    body: dict[str, Any] = {
        "model": cfg.model.strip(),
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    timeout = httpx.Timeout(cfg.timeout_seconds, connect=10.0)
    last_resp: Optional[httpx.Response] = None
    used_url = f"{base_url}/chat/completions"

    try:
        async with _build_async_client(
            base_url, timeout=timeout, transport=transport
        ) as client:
            for idx, candidate_base in enumerate(candidates):
                used_url = f"{candidate_base}/chat/completions"
                resp = await client.post(
                    used_url, headers=_build_headers(cfg.api_key), json=body
                )
                last_resp = resp
                if resp.status_code == 404 and idx + 1 < len(candidates):
                    continue
                break
    except httpx.ConnectError as exc:
        raise LlmClientError(
            f"无法连接到 {base_url}：请确认 Magpie 本地网关或代理服务正在运行。",
            status_code=502,
        ) from exc
    except httpx.TimeoutException as exc:
        raise LlmClientError(
            f"模型响应超时（>{int(cfg.timeout_seconds)}s），请检查网络或切换更快的模型。",
            status_code=504,
        ) from exc
    except httpx.HTTPError as exc:
        raise LlmClientError(f"调用模型网络异常：{exc}", status_code=502) from exc

    assert last_resp is not None
    if last_resp.status_code >= 400:
        raise _map_http_error(last_resp, endpoint=used_url)

    try:
        payload = last_resp.json()
    except ValueError as exc:
        raise LlmClientError("模型接口返回的不是合法 JSON。", status_code=502) from exc

    return _extract_assistant_content(payload)


async def test_connection(
    cfg: LlmRuntimeConfig,
    *,
    transport: Optional[httpx.AsyncBaseTransport] = None,
) -> LlmTestResult:
    """Verify gateway reachability, optional model discovery, and real chat completion roundtrip."""
    started = time.perf_counter()
    try:
        base_url = normalize_base_url(cfg.base_url)
    except ValueError as exc:
        return LlmTestResult(ok=False, error=str(exc))

    if not base_url:
        return LlmTestResult(ok=False, error="请先填写 Base URL。")

    available_models: list[str] = []
    effective_base_url = base_url
    try:
        effective_base_url, available_models = await fetch_models_with_base_url(
            cfg, transport=transport
        )
    except LlmClientError as exc:
        # Some relays disable /models even when /chat/completions works; only fail early if no model set.
        if not cfg.model.strip():
            elapsed = int((time.perf_counter() - started) * 1000)
            return LlmTestResult(
                ok=False,
                latency_ms=elapsed,
                base_url=base_url,
                error=exc.message,
            )

    target_model = cfg.model.strip() or (available_models[0] if available_models else "")
    if not target_model:
        elapsed = int((time.perf_counter() - started) * 1000)
        return LlmTestResult(
            ok=False,
            latency_ms=elapsed,
            base_url=effective_base_url,
            available_models=available_models,
            error="网关可访问，但未返回可用模型且未填写模型名称，请手动填写模型名后重试。",
        )

    probe_cfg = cfg.model_copy(
        update={"base_url": effective_base_url, "model": target_model}
    )
    try:
        reply = await chat_completion(
            probe_cfg,
            [{"role": "user", "content": "请仅回复 OK"}],
            temperature=0.0,
            max_tokens=16,
            transport=transport,
        )
    except LlmClientError as exc:
        elapsed = int((time.perf_counter() - started) * 1000)
        return LlmTestResult(
            ok=False,
            latency_ms=elapsed,
            base_url=effective_base_url,
            model=target_model,
            available_models=available_models,
            error=exc.message,
        )

    elapsed = int((time.perf_counter() - started) * 1000)
    return LlmTestResult(
        ok=True,
        latency_ms=elapsed,
        base_url=effective_base_url,
        model=target_model,
        reply_preview=reply[:60],
        available_models=available_models,
    )


test_connection.__test__ = False  # type: ignore[attr-defined]
