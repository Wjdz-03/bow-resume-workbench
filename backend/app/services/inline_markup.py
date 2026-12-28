from dataclasses import dataclass
import html
import re
from typing import Literal, Optional
from urllib.parse import urlsplit

InlineTokenKind = Literal["text", "bold", "code", "link"]

BARE_URL_RE = re.compile(r"https?://[A-Za-z0-9\-._~:/?#@!$&()*+,;=%]+")
_UNCLOSED_MD_LINK_RE = re.compile(r"\[[^\]\n]+\]\([^\s\n)]*")
_TRAILING_ASCII_PUNCT = ".,;:!?"


@dataclass(frozen=True)
class InlineToken:
    kind: InlineTokenKind
    text: str
    url: Optional[str] = None


@dataclass(frozen=True)
class LinkToken:
    label: str
    url: str
    is_bare: bool = False


def _is_safe_url(url: str) -> bool:
    if not url or any(ch.isspace() for ch in url):
        return False
    parts = urlsplit(url)
    return parts.scheme.lower() in {"http", "https"} and bool(parts.netloc)


def _match_markdown_link(text: str, start: int) -> Optional[tuple[str, str, int]]:
    if text[start] != "[":
        return None
    label_end = text.find("]", start + 1)
    if label_end <= start + 1:
        return None
    label = text[start + 1 : label_end]
    if "\n" in label:
        return None
    if label_end + 1 >= len(text) or text[label_end + 1] != "(":
        return None

    url_start = label_end + 2
    depth = 0
    pos = url_start
    while pos < len(text):
        ch = text[pos]
        if ch in ("\n", "\r") or ch.isspace():
            return None
        if ch == "(":
            depth += 1
        elif ch == ")":
            if depth == 0:
                url = text[url_start:pos]
                if not url:
                    return None
                return label, url, pos + 1
            depth -= 1
        pos += 1
    return None


def _trim_bare_url(raw_url: str) -> str:
    url = raw_url
    while url:
        if url[-1] in _TRAILING_ASCII_PUNCT:
            url = url[:-1]
            continue
        if url[-1] == ")" and url.count(")") > url.count("("):
            url = url[:-1]
            continue
        break
    return url


def _append_text(tokens: list[InlineToken], chunk: str) -> None:
    if not chunk:
        return
    if tokens and tokens[-1].kind == "text":
        tokens[-1] = InlineToken(kind="text", text=tokens[-1].text + chunk)
    else:
        tokens.append(InlineToken(kind="text", text=chunk))


def _tokenize(text: str) -> tuple[list[InlineToken], list[LinkToken]]:
    if not text:
        return [], []

    tokens: list[InlineToken] = []
    links: list[LinkToken] = []
    n = len(text)
    i = 0

    while i < n:
        ch = text[i]

        if ch == "*" and i + 1 < n and text[i + 1] == "*":
            end = text.find("**", i + 2)
            if end > i + 2 and "\n" not in text[i + 2 : end]:
                tokens.append(InlineToken(kind="bold", text=text[i + 2 : end]))
                i = end + 2
                continue
            _append_text(tokens, "**")
            i += 2
            continue

        if ch == "`":
            end = text.find("`", i + 1)
            if end > i + 1 and "\n" not in text[i + 1 : end]:
                tokens.append(InlineToken(kind="code", text=text[i + 1 : end]))
                i = end + 1
                continue
            _append_text(tokens, "`")
            i += 1
            continue

        if ch == "[":
            matched = _match_markdown_link(text, i)
            if matched is not None:
                label, url, next_pos = matched
                if _is_safe_url(url):
                    tokens.append(InlineToken(kind="link", text=label, url=url))
                    links.append(LinkToken(label=label, url=url, is_bare=False))
                else:
                    _append_text(tokens, text[i:next_pos])
                i = next_pos
                continue
            unclosed = _UNCLOSED_MD_LINK_RE.match(text, i)
            if unclosed is not None:
                span = unclosed.group(0)
                _append_text(tokens, span)
                i += len(span)
                continue
            _append_text(tokens, "[")
            i += 1
            continue

        if ch in ("h", "H") and (
            i == 0 or not (text[i - 1].isascii() and text[i - 1].isalnum())
        ):
            m = BARE_URL_RE.match(text, i)
            if m:
                url = _trim_bare_url(m.group(0))
                if _is_safe_url(url):
                    tokens.append(InlineToken(kind="link", text=url, url=url))
                    links.append(LinkToken(label=url, url=url, is_bare=True))
                    i += len(url)
                    continue

        _append_text(tokens, ch)
        i += 1

    return tokens, links


def parse_inline(text: str) -> list[InlineToken]:
    """Parse safe inline markup (**bold**, `code`, [label](url), bare URLs)."""
    tokens, _ = _tokenize(text)
    return tokens


def extract_links(text: str) -> list[LinkToken]:
    """Extract safe HTTP(S) markdown and bare URL links outside inline code."""
    _, links = _tokenize(text)
    return links


def strip_bare_urls(text: str, repl: str = " ") -> str:
    """Replace bare HTTP(S) URLs using the same boundary and paren-trimming rules as parsing."""

    def _replace(match: re.Match[str]) -> str:
        start = match.start()
        if start > 0 and text[start - 1].isascii() and text[start - 1].isalnum():
            return match.group(0)
        raw = match.group(0)
        trimmed = _trim_bare_url(raw)
        if not _is_safe_url(trimmed):
            return raw
        return f"{repl}{raw[len(trimmed):]}"

    return BARE_URL_RE.sub(_replace, text)


def render_inline_html(text: str) -> str:
    """Render inline markup to HTML with strict escaping and safe URL checks."""
    parts: list[str] = []
    for tok in parse_inline(text):
        escaped = html.escape(tok.text, quote=True)
        if tok.kind == "bold":
            parts.append(f"<strong>{escaped}</strong>")
        elif tok.kind == "code":
            parts.append(f'<span class="code">{escaped}</span>')
        elif tok.kind == "link" and tok.url and _is_safe_url(tok.url):
            safe_href = html.escape(tok.url, quote=True)
            parts.append(
                f'<a href="{safe_href}" target="_blank" rel="noopener noreferrer">{escaped}</a>'
            )
        else:
            parts.append(escaped)
    return "".join(parts)
