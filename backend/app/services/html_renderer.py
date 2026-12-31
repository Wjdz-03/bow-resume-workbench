from functools import lru_cache
import html
from pathlib import Path
import re
from typing import Any, Literal, Optional
from urllib.parse import urlsplit

from pydantic import BaseModel, Field

from app.schemas.resume import (
    BulletItem,
    CanonicalResumeContent,
    EducationItem,
    ExperienceItem,
    FitSettings,
    ProjectItem,
)
from app.services.inline_markup import render_inline_html
from app.services.template_registry import TemplateMeta, get_template_meta

_SERVICE_DIR = Path(__file__).resolve().parent
_SAFE_MEDIA_NAME_RE = re.compile(r"^[A-Za-z0-9._-]+$")
_SAFE_DATA_IMAGE_RE = re.compile(
    r"^data:image/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$",
    re.IGNORECASE,
)
_SEVERITY_RANK = {"info": 1, "warning": 2, "blocker": 3}

_ASU_SECTION_TITLES: dict[str, str] = {
    "education": "教育经历",
    "experience": "实习经历",
    "projects": "项目经历",
    "skills": "技能与其他",
    "school": "校园经历",
    "self_evaluation": "自我评价",
}

_CLASSIC_SECTION_TITLES: dict[str, tuple[str, str]] = {
    "education": ("教育背景", "Education"),
    "experience": ("实习经历", "Experience"),
    "projects": ("项目经历", "Projects"),
    "skills": ("技能证书", "Skills"),
    "school": ("校园经历与荣誉", "Highlights"),
    "self_evaluation": ("自我评价", "Profile"),
}

_KNOWN_SECTIONS = tuple(_ASU_SECTION_TITLES.keys())
_LABEL_END_PUNCT = ("：", ":", "—", "|", "｜", "·")

_ASU_LAYOUT_GUARD_CSS = """/* workbench-layout-guard */
.header-grid > div {
  min-width: 0;
}
.meta-row {
  flex-wrap: wrap;
  align-items: flex-start;
  row-gap: 2px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.meta-row .meta-icon {
  margin-top: 2.5px;
}
.meta-row > strong {
  flex: 1 1 0;
  min-width: 0;
  overflow-wrap: anywhere;
}
.meta-row a {
  color: inherit;
  text-decoration: none;
}
.project-title {
  overflow-wrap: break-word;
  text-wrap: balance;
}
.wb-title-seg {
  display: inline-block;
  max-width: 100%;
}
.wb-title-seg-wrap {
  display: block;
}
.wb-title-seg-sub {
  font-size: 9.8pt;
  font-weight: 600;
  color: #365a96;
  margin-top: 1px;
}
.wb-title-sep {
  color: #8a97ab;
  font-weight: 400;
  padding: 0 5px;
}
.wb-keep-conn {
  white-space: nowrap;
}
.project-title a {
  color: var(--blue);
  font-size: 9.5pt;
  font-weight: 400;
  text-decoration: none;
  border-bottom: 1px solid rgba(36, 88, 184, 0.35);
  overflow-wrap: anywhere;
}
li,
.section div > span {
  overflow-wrap: break-word;
  text-wrap: pretty;
}
li a {
  color: var(--blue);
  text-decoration: none;
  border-bottom: 1px solid rgba(36, 88, 184, 0.3);
  overflow-wrap: anywhere;
}
.sheet[data-fit-scale] > * {
  width: 100% !important;
}
@media screen {
  body[data-page-mode="paged"] main.sheet[data-one-page="true"]:not(.wb-measuring) {
    width: 210mm;
    height: 297mm;
    min-height: 297mm;
    max-height: 297mm;
    overflow: hidden;
  }
}
main.sheet.wb-measuring {
  height: auto !important;
  min-height: 0 !important;
  max-height: none !important;
  overflow: visible !important;
}
@media print {
  main.sheet[data-one-page="true"] {
    max-height: 282mm;
    overflow: hidden;
    break-inside: avoid;
    page-break-inside: avoid;
    break-after: avoid;
    page-break-after: avoid;
  }
}
"""

_CLASSIC_LAYOUT_GUARD_CSS = """/* workbench-layout-guard */
.resume-header > .identity {
  min-width: 0;
}
.contact-grid span,
.contact-grid a,
.entry-head a,
.bullet-list li {
  overflow-wrap: anywhere;
}
.entry-head .org {
  overflow-wrap: break-word;
  word-break: normal;
}
.entry-head .role {
  text-wrap: balance;
}
.wb-title-seg {
  display: inline-block;
  max-width: 100%;
}
.wb-title-seg-wrap {
  display: block;
}
.wb-title-seg-sub {
  font-size: 0.96em;
  font-weight: 600;
  opacity: 0.88;
}
.wb-title-sep {
  opacity: 0.5;
  font-weight: 400;
  padding: 0 4px;
}
.wb-keep-conn {
  white-space: nowrap;
}
.bullet-list li,
.section-copy {
  text-wrap: pretty;
}
.contact-grid a {
  color: inherit;
  text-decoration: none;
  border-bottom: 1px solid rgba(66, 75, 86, 0.35);
}
.entry-head a {
  color: var(--blue);
  font-size: 0.86em;
  font-weight: 400;
  text-decoration: none;
  border-bottom: 1px solid rgba(44, 91, 149, 0.35);
}
.entry-link {
  margin: 1px 0 3px;
  font-size: 0.88em;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.entry-link a {
  color: var(--blue);
  text-decoration: none;
  border-bottom: 1px solid rgba(44, 91, 149, 0.35);
}
body:not(.variant-two-column):not(.variant-timeline):not(.variant-portfolio) .entry-head {
  grid-template-columns: auto minmax(110px, 1fr) fit-content(56%);
  column-gap: 10px;
}
.entry-head .date {
  min-width: 112px;
}
body.variant-sidebar .main-column .entry-head {
  grid-template-columns: auto minmax(96px, 1fr) fit-content(48%);
  column-gap: 8px;
}
body.variant-sidebar .main-column .entry-head .role {
  max-width: none;
}
body:not(.variant-two-column):not(.variant-timeline):not(.variant-portfolio) .entry-head.entry-head-stacked,
body.variant-sidebar .main-column .entry-head.entry-head-stacked {
  grid-template-columns: auto minmax(0, 1fr);
  row-gap: 2px;
}
body:not(.variant-two-column):not(.variant-timeline):not(.variant-portfolio) .entry-head.entry-head-stacked .role,
body.variant-sidebar .main-column .entry-head.entry-head-stacked .role {
  grid-column: 2 / -1;
  text-align: left;
  max-width: none;
  font-size: 0.93em;
  font-weight: 600;
  color: var(--blue);
}
body.variant-gray:not(.variant-two-column):not(.variant-timeline):not(.variant-portfolio) .entry-head.entry-head-stacked .role,
body.variant-black:not(.variant-two-column):not(.variant-timeline):not(.variant-portfolio) .entry-head.entry-head-stacked .role {
  color: #374151;
}
body.variant-sidebar .sidebar .entry-head,
body.variant-sidebar .sidebar .entry-head.entry-head-stacked {
  grid-template-columns: 1fr !important;
  row-gap: 1px;
}
body.variant-sidebar .sidebar .entry-head .date {
  min-width: 0;
}
body.variant-sidebar .sidebar .entry-head.entry-head-stacked .role {
  grid-column: 1 !important;
}
.layout-two-column > .two-col-primary,
.layout-two-column > .two-col-secondary {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
body main.resume-page[data-fit-spacing="tight"] .layout-two-column > .two-col-primary,
body main.resume-page[data-fit-spacing="tight"] .layout-two-column > .two-col-secondary {
  gap: 8px;
}
.layout-two-column > .two-col-primary > .resume-section,
.layout-two-column > .two-col-secondary > .resume-section {
  margin-top: 0 !important;
}
.wide-header .resume-header:not(:has(.photo-frame)) {
  grid-template-columns: 1fr;
}
.wide-header .resume-header:not(:has(.photo-frame)) .identity {
  grid-column: 1;
}
.variant-split .resume-header {
  position: relative;
}
.variant-split .resume-header:has(.photo-frame) {
  min-height: 162px;
}
.variant-split .resume-header:has(.photo-frame) .contact-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px 18px;
}
.variant-split .resume-header:not(:has(.photo-frame)) .identity {
  padding-right: 0;
}
.variant-split .resume-header .photo-frame {
  top: 0 !important;
  right: 0 !important;
}
.variant-portfolio .bullet-list {
  text-align: left;
}
.variant-modern .resume-page {
  counter-reset: wb-sec;
}
.variant-modern .resume-section > .section-title::before {
  counter-increment: wb-sec;
  content: counter(wb-sec, decimal-leading-zero);
}
.bullet-list li a {
  color: var(--blue);
  text-decoration: none;
  border-bottom: 1px solid rgba(44, 91, 149, 0.3);
}
.code {
  padding: 0 3px;
  border-radius: 2px;
  background: #eef1f5;
  font-family: "Cascadia Mono", Consolas, monospace;
  font-size: 0.9em;
}
.variant-top-banner .contact-grid a {
  color: #dbeafe;
  border-bottom-color: rgba(219, 234, 254, 0.45);
}
body main.resume-page[data-fit-scale] > * {
  width: 100% !important;
}
body.variant-top-banner main.resume-page[data-fit-scale] > .resume-header {
  width: auto !important;
  margin-left: calc(-12mm / var(--resume-fit-scale, 1)) !important;
  margin-right: calc(-12mm / var(--resume-fit-scale, 1)) !important;
  padding-left: calc(12mm / var(--resume-fit-scale, 1)) !important;
  padding-right: calc(12mm / var(--resume-fit-scale, 1)) !important;
}
body.wb-print-measure {
  margin: 0 !important;
  padding: 0 !important;
  font-size: 11.5px !important;
  line-height: 1.36 !important;
}
body.wb-print-measure.variant-centered:not(.variant-two-page) {
  font-size: 10.5px !important;
  line-height: 1.32 !important;
}
body.wb-print-measure main.resume-page {
  width: 210mm !important;
  min-height: 0 !important;
  max-height: none !important;
  height: auto !important;
  overflow: visible !important;
  padding: 10mm 12mm !important;
}
body.wb-print-measure.variant-centered:not(.variant-two-page) main.resume-page {
  padding: 7mm 10mm 8mm !important;
}
body.wb-print-measure.variant-top-banner main.resume-page {
  padding: 0 12mm 10mm !important;
}
body.wb-print-measure.variant-top-banner .resume-header {
  margin: 0 -12mm 12px !important;
  padding: 14mm 12mm 9mm !important;
}
body.wb-print-measure.variant-right-rail main.resume-page {
  padding-right: 10mm !important;
}
body.wb-print-measure .resume-section {
  margin-top: 12px;
}
body.wb-print-measure.variant-centered:not(.variant-two-page) .resume-section {
  margin-top: 8px;
}
body.wb-print-measure .entry {
  margin-bottom: 6px;
}
body.wb-print-measure .bullet-list li {
  margin: 1px 0;
}
body.wb-print-measure .section-title {
  margin-bottom: 7px;
  padding-bottom: 4px;
}
body.wb-print-measure main.resume-page[data-fit-spacing="tight"] .resume-header {
  padding-bottom: 10px;
}
body.wb-print-measure main.resume-page[data-fit-spacing="tight"] .resume-section {
  margin-top: 8px;
}
body.wb-print-measure main.resume-page[data-fit-spacing="tight"] .section-title {
  margin-bottom: 4px;
  padding-bottom: 2px;
}
body.wb-print-measure main.resume-page[data-fit-spacing="tight"] .entry {
  margin-bottom: 4px;
}
body.wb-print-measure main.resume-page[data-fit-spacing="tight"] .bullet-list li {
  margin: 0;
}
body.wb-print-measure main.resume-page[data-fit-lh="tight"] {
  line-height: 1.24 !important;
}
@page top-banner-page {
  size: A4;
  margin: 0 12mm 10mm;
}
@media print {
  body.variant-top-banner .resume-page {
    page: top-banner-page;
    padding-top: 0;
  }
  body.variant-top-banner .resume-header {
    margin: 0 -12mm 12px;
    padding: 14mm 12mm 9mm;
  }
  main.resume-page[data-one-page="true"] {
    max-height: 277mm;
    overflow: hidden;
    break-inside: avoid;
    page-break-inside: avoid;
    break-after: avoid;
    page-break-after: avoid;
  }
  body.variant-centered:not(.variant-two-page) main.resume-page[data-one-page="true"] {
    max-height: 282mm;
  }
  body.variant-top-banner main.resume-page[data-one-page="true"] {
    max-height: 287mm;
  }
}
"""

_ONE_PAGE_EXPORT_FIT_JS = """/* workbench-one-page-fit: strict 1-page A4 print autofit */
(function () {
  "use strict";
  var MIN_SCALE = 0.68;
  function mmToPx(mm) { return (mm * 96) / 25.4; }
  function hasDirectText(el) {
    for (var i = 0; i < el.childNodes.length; i += 1) {
      var n = el.childNodes[i];
      if (n.nodeType === 3 && n.textContent && n.textContent.trim().length > 0) return true;
    }
    return false;
  }
  function isVisible(el) {
    var s = window.getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden" || s.position === "fixed") return false;
    var r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    var t = el.tagName;
    if (t === "IMG" || t === "SVG" || t === "CANVAS" || t === "TABLE" || t === "ASIDE") return true;
    if (t === "SECTION" && (parseFloat(s.paddingBottom) || 0) > 0) return true;
    return hasDirectText(el);
  }
  function setOrDel(el, attr, val) {
    if (val !== null && val !== undefined && val !== "") el.setAttribute(attr, String(val));
    else el.removeAttribute(attr);
  }
  function applyFit(root, sp, lh, sc) {
    setOrDel(root, "data-fit-spacing", sp === "tight" ? "tight" : null);
    setOrDel(root, "data-fit-lh", lh === "tight" ? "tight" : null);
    if (sc < 0.999) {
      var s = Math.round(sc * 1000) / 1000;
      setOrDel(root, "data-fit-scale", s);
      root.style.setProperty("--resume-fit-scale", String(s));
      root.style.setProperty("--resume-fit-width", "100%");
    } else {
      setOrDel(root, "data-fit-scale", null);
      root.style.removeProperty("--resume-fit-scale");
      root.style.removeProperty("--resume-fit-width");
    }
    void root.offsetHeight;
  }
  function measure(root) {
    var rs = window.getComputedStyle(root);
    var pt = parseFloat(rs.paddingTop) || 0;
    var pb = parseFloat(rs.paddingBottom) || 0;
    var bt = parseFloat(rs.borderTopWidth) || 0;
    var bb = parseFloat(rs.borderBottomWidth) || 0;
    var avail = Math.max(1, mmToPx(297) - pt - pb - bt - bb);
    var top = root.getBoundingClientRect().top + bt + pt;
    var all = root.querySelectorAll("*");
    var last = top;
    for (var i = 0; i < all.length; i += 1) {
      if (!isVisible(all[i])) continue;
      var b = all[i].getBoundingClientRect().bottom;
      if (b > last) last = b;
    }
    var used = Math.max(0, last - top);
    return { avail: avail, used: used, overflow: used - (avail - 2) };
  }
  function runFit() {
    var root = document.querySelector('main[data-one-page="true"]');
    if (!root) return;
    var isClassic = root.classList.contains("resume-page");
    var ds = root.dataset || {};
    var uSp = ds.userFitSpacing || "normal";
    var uLh = ds.userFitLh || "normal";
    var uSc = parseFloat(ds.userFitScale || "1") || 1;
    root.classList.add("wb-measuring");
    if (isClassic && document.body) document.body.classList.add("wb-print-measure");
    try {
      applyFit(root, uSp, uLh, uSc);
      var m = measure(root);
      if (m.overflow > 0 && uSp !== "tight") {
        applyFit(root, "tight", uLh, uSc);
        m = measure(root);
      }
      if (m.overflow > 0 && uLh !== "tight") {
        applyFit(root, "tight", "tight", uSc);
        m = measure(root);
      }
      if (m.overflow > 0) {
        var minS = Math.min(MIN_SCALE, uSc);
        var low = minS, high = uSc, best = minS, target = m.avail * 0.96;
        for (var k = 0; k < 12; k += 1) {
          var mid = (low + high) / 2;
          applyFit(root, "tight", "tight", mid);
          if (measure(root).used <= target) { best = mid; low = mid; }
          else { high = mid; }
        }
        var finalS = Math.max(minS, Math.floor(best * 100) / 100);
        applyFit(root, "tight", "tight", finalS);
      }
    } finally {
      if (isClassic && document.body) document.body.classList.remove("wb-print-measure");
      root.classList.remove("wb-measuring");
    }
  }
  runFit();
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () { setTimeout(runFit, 0); }).catch(function () {});
  }
  window.addEventListener("load", runFit);
  window.addEventListener("beforeprint", runFit);
})();
"""

_PREVIEW_INTERACTION_CSS = """/* workbench-preview-interaction */
[data-node-id] {
  position: relative;
  cursor: pointer;
  transition: background-color 0.14s ease, outline-color 0.14s ease;
}
[data-node-id]:hover {
  outline: 1.5px dashed #3b82f6;
  outline-offset: 2px;
  background-color: rgba(59, 130, 246, 0.04);
}
[data-node-id].wb-selected {
  outline: 2px solid #2563eb;
  outline-offset: 2px;
  background-color: rgba(37, 99, 235, 0.07);
}
[data-node-id].wb-flash {
  animation: wb-pulse 1.5s ease-out;
}
@keyframes wb-pulse {
  0% { background-color: rgba(250, 204, 21, 0.45); outline-color: #f59e0b; }
  100% { background-color: rgba(37, 99, 235, 0.07); outline-color: #2563eb; }
}
[data-comment-count]::after {
  content: attr(data-comment-count);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 15px;
  height: 15px;
  margin-left: 5px;
  padding: 0 4px;
  border-radius: 999px;
  background: #2563eb;
  color: #fff;
  font: 700 9px/1 Arial, sans-serif;
  vertical-align: middle;
}
[data-comment-count][data-comment-severity="warning"]::after {
  background: #d97706;
}
[data-comment-count][data-comment-severity="blocker"]::after {
  background: #dc2626;
}
[data-wrap-warning="true"] {
  box-shadow: inset -2.5px 0 0 rgba(217, 119, 6, 0.55);
  padding-right: 6px;
}
span[data-wrap-warning="true"] {
  box-shadow: none;
  padding-right: 0;
  text-decoration: underline dashed rgba(217, 119, 6, 0.6);
  text-underline-offset: 3px;
}
"""


class RenderedHtml(BaseModel):
    html: str
    referenced_assets: list[str] = Field(default_factory=list)
    referenced_media: list[str] = Field(default_factory=list)


@lru_cache(maxsize=1)
def _load_preview_emulation_css() -> str:
    return (_SERVICE_DIR / "preview_print_emulation.css").read_text(encoding="utf-8")


@lru_cache(maxsize=1)
def _load_preview_bridge_js() -> str:
    return (_SERVICE_DIR / "preview_bridge.js").read_text(encoding="utf-8")


def _esc(value: str) -> str:
    return html.escape(value or "", quote=True)


def _is_safe_http_url(url: str) -> bool:
    if not url or any(ch.isspace() for ch in url):
        return False
    parts = urlsplit(url)
    return parts.scheme.lower() in {"http", "https"} and bool(parts.netloc)


def _join_url(base: str, relpath: str) -> str:
    cleaned_base = base.rstrip("/")
    return f"{cleaned_base}/{relpath}" if cleaned_base else relpath


def _sanitize_asset_relpath(raw: str) -> Optional[str]:
    norm = raw.strip().replace("\\", "/")
    if not norm:
        return None
    if norm.startswith("./"):
        norm = norm[2:]
    if norm == "../fictional-resume-photo.png":
        norm = "fictional-resume-photo.png"
    if norm.startswith("/") or ":" in norm:
        return None
    parts = norm.split("/")
    if any(part in ("", ".", "..") for part in parts):
        return None
    return "/".join(parts)


class _AssetTracker:
    def __init__(self, asset_base_url: str, media_base_url: str) -> None:
        self.asset_base_url = asset_base_url
        self.media_base_url = media_base_url
        self.referenced_assets: list[str] = []
        self.referenced_media: list[str] = []
        self._seen_assets: set[str] = set()
        self._seen_media: set[str] = set()

    def _record_asset(self, relpath: str) -> None:
        if relpath not in self._seen_assets:
            self._seen_assets.add(relpath)
            self.referenced_assets.append(relpath)

    def _record_media(self, filename: str) -> None:
        if filename not in self._seen_media:
            self._seen_media.add(filename)
            self.referenced_media.append(filename)

    def asset_url(self, relpath: str) -> str:
        safe = _sanitize_asset_relpath(relpath)
        if not safe:
            return ""
        self._record_asset(safe)
        return _join_url(self.asset_base_url, safe)

    def resolve_photo_or_logo(self, raw: str) -> str:
        trimmed = (raw or "").strip()
        if not trimmed:
            return ""
        lowered = trimmed.lower()
        if lowered.startswith(("http://", "https://")):
            return trimmed if _is_safe_http_url(trimmed) else ""
        if lowered.startswith("data:image/"):
            return trimmed if _SAFE_DATA_IMAGE_RE.fullmatch(trimmed) else ""

        safe = _sanitize_asset_relpath(trimmed)
        if not safe:
            return ""
        if safe.startswith("media/"):
            fname = safe[len("media/") :]
            if (
                not fname
                or "/" in fname
                or ".." in fname
                or not _SAFE_MEDIA_NAME_RE.fullmatch(fname)
            ):
                return ""
            self._record_media(fname)
            if self.media_base_url:
                return _join_url(self.media_base_url, fname)
            return f"media/{fname}"
        self._record_asset(safe)
        return _join_url(self.asset_base_url, safe)


def _node_attrs(
    mode: Literal["preview", "export"],
    node_id: str,
    *,
    claim_id: Optional[str] = None,
    comments_by_node: Optional[dict[str, list[dict[str, Any]]]] = None,
) -> str:
    if mode != "preview":
        return ""
    attrs = [f'data-node-id="{_esc(node_id)}"']
    if claim_id:
        attrs.append(f'data-claim-id="{_esc(claim_id)}"')
    if comments_by_node:
        open_comments = [
            c
            for c in comments_by_node.get(node_id, [])
            if isinstance(c, dict) and c.get("status", "open") == "open"
        ]
        if open_comments:
            max_sev = max(
                (str(c.get("severity", "info")) for c in open_comments),
                key=lambda s: _SEVERITY_RANK.get(s, 1),
            )
            if max_sev not in _SEVERITY_RANK:
                max_sev = "info"
            attrs.append(f'data-comment-count="{len(open_comments)}"')
            attrs.append(f'data-comment-severity="{max_sev}"')
    return " " + " ".join(attrs)


_CONN_KEEP_RE = re.compile(r"([+＋·/])\s+([^\s+＋·/|｜]{1,18})")
_PIPE_SPLIT_RE = re.compile(r"\s*[|｜]\s*")


def _visual_len(text: str) -> float:
    total = 0.0
    for ch in text:
        total += 1.0 if ord(ch) > 127 else 0.56
    return total


def _keep_connectors_html(raw_text: str) -> str:
    escaped = _esc(raw_text)
    return _CONN_KEEP_RE.sub(
        lambda m: f'<span class="wb-keep-conn">{m.group(1)} {m.group(2)}</span>',
        escaped,
    )


def _render_balanced_title_html(
    name: str, subtitle: str, url: str = "", *, wrap_threshold: float = 42.0
) -> str:
    segments: list[str] = []
    if name.strip():
        segments.append(name.strip())
    if subtitle.strip():
        for part in _PIPE_SPLIT_RE.split(subtitle.strip()):
            cleaned = part.strip()
            if cleaned:
                segments.append(cleaned)
    if not segments:
        return _render_link_suffix(url)

    joined_len = sum(_visual_len(s) for s in segments) + 2.0 * max(0, len(segments) - 1)
    should_wrap = len(segments) >= 2 and joined_len > wrap_threshold

    if should_wrap:
        parts = []
        for idx, seg in enumerate(segments):
            cls = "wb-title-seg wb-title-seg-wrap"
            if idx > 0:
                cls += " wb-title-seg-sub"
            parts.append(f'<span class="{cls}">{_keep_connectors_html(seg)}</span>')
        return "".join(parts) + _render_link_suffix(url)

    sep = '<span class="wb-title-sep">|</span>'
    inline = sep.join(
        f'<span class="wb-title-seg">{_keep_connectors_html(seg)}</span>'
        for seg in segments
    )
    return inline + _render_link_suffix(url)


def _format_label(label: str) -> str:
    cleaned = (label or "").strip()
    if not cleaned:
        return ""
    if cleaned.endswith(_LABEL_END_PUNCT):
        return cleaned
    return f"{cleaned}："


def _should_stack_entry_head(org: str, role: str) -> bool:
    r = (role or "").strip()
    o = (org or "").strip()
    if not r:
        return False
    if ("|" in r or "｜" in r) and len(r) > 22:
        return True
    return len(r) > 40 or (len(o) + len(r) > 46 and len(r) > 22)


def _fit_attrs(fit: FitSettings, *, one_page: bool = False) -> str:
    parts: list[str] = []
    if one_page:
        parts.append('data-one-page="true"')
        parts.append(f'data-user-fit-spacing="{_esc(fit.spacing)}"')
        parts.append(f'data-user-fit-lh="{_esc(fit.line_height)}"')
        parts.append(f'data-user-fit-scale="{fit.scale:g}"')
    if fit.spacing == "tight":
        parts.append('data-fit-spacing="tight"')
    if fit.line_height == "tight":
        parts.append('data-fit-lh="tight"')
    if fit.scale < 0.999:
        scale = fit.scale
        scale_str = f"{scale:g}"
        parts.append(f'data-fit-scale="{scale_str}"')
        parts.append(
            f'style="--resume-fit-scale:{scale_str};--resume-fit-width:100%"'
        )
    return (" " + " ".join(parts)) if parts else ""


def _needs_classic_fit_patch(fit: FitSettings) -> bool:
    return fit.spacing == "tight" or fit.line_height == "tight" or fit.scale < 0.999


def _join_unique(parts: list[str], sep: str = " · ") -> str:
    seen: set[str] = set()
    unique: list[str] = []
    for part in parts:
        cleaned = (part or "").strip()
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            unique.append(cleaned)
    return sep.join(unique)


def _classic_fit_patch_css(*, for_preview: bool) -> str:
    rules = [
        'body main.resume-page[data-fit-spacing="tight"] .resume-header { padding-bottom: 10px; }',
        'body main.resume-page[data-fit-spacing="tight"] .resume-section { margin-top: 8px; }',
        'body.variant-two-column main.resume-page[data-fit-spacing="tight"] .layout-two-column .resume-section + .resume-section { margin-top: 10px; }',
        'body main.resume-page[data-fit-spacing="tight"] .section-title { margin-bottom: 4px; padding-bottom: 2px; }',
        'body main.resume-page[data-fit-spacing="tight"] .entry { margin-bottom: 4px; }',
        'body main.resume-page[data-fit-spacing="tight"] .bullet-list li { margin: 0; }',
        'body main.resume-page[data-fit-lh="tight"] { line-height: 1.24; }',
        "body main.resume-page[data-fit-scale] > * { width: var(--resume-fit-width, 100%); zoom: var(--resume-fit-scale, 1); }",
    ]
    body = "\n  ".join(rules)
    if for_preview:
        return "\n".join(rules)
    return f"@media print {{\n  {body}\n}}"


def _visible_sections(content: CanonicalResumeContent) -> list[str]:
    hidden = set(content.template.hidden_sections)
    result: list[str] = []
    seen: set[str] = set()
    for sec in content.template.section_order:
        if sec in _KNOWN_SECTIONS and sec not in hidden and sec not in seen:
            seen.add(sec)
            if _section_has_content(content, sec):
                result.append(sec)
    return result


def _section_has_content(content: CanonicalResumeContent, section: str) -> bool:
    return bool(getattr(content, section, []))


def _render_link_suffix(url: str) -> str:
    cleaned = (url or "").strip()
    if not _is_safe_http_url(cleaned):
        return ""
    safe = _esc(cleaned)
    return f'　<a href="{safe}" target="_blank" rel="noopener noreferrer">{safe}</a>'


def _render_bullet_html(
    b: BulletItem,
    *,
    node_id: str,
    mode: Literal["preview", "export"],
    comments_by_node: Optional[dict[str, list[dict[str, Any]]]],
    classic: bool = False,
) -> str:
    attrs = _node_attrs(
        mode, node_id, claim_id=b.claim_id, comments_by_node=comments_by_node
    )
    classes: list[str] = []
    style = ""
    if b.level == 1:
        classes.append("nested")
        if classic:
            style = ' style="margin-left:16px;list-style-type:circle;"'
    elif b.level >= 2:
        classes.append("nested-deep")
        if classic:
            style = ' style="margin-left:32px;list-style-type:square;"'
    cls_attr = f' class="{" ".join(classes)}"' if classes else ""
    formatted_label = _format_label(b.label)
    label_html = f"<strong>{_esc(formatted_label)}</strong>" if formatted_label else ""
    return f"<li{cls_attr}{style}{attrs}>{label_html}{render_inline_html(b.text)}</li>"


def _render_asu_header(
    content: CanonicalResumeContent,
    *,
    mode: Literal["preview", "export"],
    tracker: _AssetTracker,
    comments_by_node: Optional[dict[str, list[dict[str, Any]]]],
) -> str:
    p = content.profile
    portfolio_val = (p.wechat_or_portfolio or "").strip()
    is_portfolio_url = bool(portfolio_val) and (
        "github" in portfolio_val.lower() or _is_safe_http_url(portfolio_val)
    )
    name_attrs = _node_attrs(mode, "profile.name", comments_by_node=comments_by_node)
    contact_parts: list[str] = []
    if p.phone:
        icon = tracker.asset_url("icons/phone.svg")
        contact_parts.append(
            f'<img class="meta-icon" src="{_esc(icon)}" alt="电话图标"><span>{_esc(p.phone)}</span>'
        )
    if p.email:
        icon = tracker.asset_url("icons/envelope.svg")
        contact_parts.append(
            f'<img class="meta-icon" src="{_esc(icon)}" alt="邮箱图标"><span>{_esc(p.email)}</span>'
        )
    if portfolio_val and not is_portfolio_url:
        icon = tracker.asset_url("icons/wechat.svg")
        wx_attrs = _node_attrs(
            mode, "profile.wechat_or_portfolio", comments_by_node=comments_by_node
        )
        contact_parts.append(
            f'<img class="meta-icon" src="{_esc(icon)}" alt="微信图标"><span{wx_attrs}>{render_inline_html(portfolio_val)}</span>'
        )

    rows: list[str] = []
    if contact_parts:
        sep = '<span class="separator">|</span>'
        rows.append(f'        <div class="meta-row">{sep.join(contact_parts)}</div>')

    prefix_tokens = _join_unique(
        [p.city, p.birth_date, p.political_status, p.language]
    )
    suffix_tokens = _join_unique(
        [item for item in p.headline_items if item and item.strip() != (p.target_role or "").strip()]
    )
    target_role = (p.target_role or "").strip()
    if prefix_tokens or target_role or suffix_tokens:
        user_icon = tracker.asset_url("icons/user.svg")
        hl_attrs = _node_attrs(
            mode, "profile.headline", comments_by_node=comments_by_node
        )
        if mode == "preview" and target_role:
            role_attrs = _node_attrs(
                mode, "profile.target_role", comments_by_node=comments_by_node
            )
            pieces: list[str] = []
            if prefix_tokens:
                pieces.append(f"<span>{_esc(prefix_tokens)} · </span>")
            pieces.append(f"<span{role_attrs}>{_esc(target_role)}</span>")
            if suffix_tokens:
                pieces.append(f"<span> · {_esc(suffix_tokens)}</span>")
            inner_html = "".join(pieces)
        else:
            inner_html = _esc(_join_unique([prefix_tokens, target_role, suffix_tokens]))
        rows.append(
            f'        <div class="meta-row"{hl_attrs}><img class="meta-icon" src="{_esc(user_icon)}" alt="身份图标">'
            f"<strong>{inner_html}</strong></div>"
        )

    if is_portfolio_url:
        gh_icon = tracker.asset_url("logos/github.svg")
        portfolio_attrs = _node_attrs(
            mode, "profile.wechat_or_portfolio", comments_by_node=comments_by_node
        )
        rows.append(
            f'        <div class="meta-row"><img class="meta-icon" src="{_esc(gh_icon)}" alt="GitHub 图标">'
            f"<strong{portfolio_attrs}>{render_inline_html(portfolio_val)}</strong></div>"
        )

    photo_src = tracker.resolve_photo_or_logo(p.photo)
    if photo_src:
        photo_slot = (
            '      <div class="profile-photo-slot has-photo" contenteditable="false" '
            'role="button" tabindex="0" aria-label="选择或替换证件照">\n'
            f'        <img src="{_esc(photo_src)}" alt="证件照">\n'
            "      </div>"
        )
    else:
        photo_slot = (
            '      <div class="profile-photo-slot" contenteditable="false" '
            'role="button" tabindex="0" aria-label="选择或替换证件照">\n'
            '        <span class="photo-placeholder">证件照<br>预留位置</span>\n'
            "      </div>"
        )

    rows_html = "\n".join(rows)
    return (
        '    <header class="header-grid">\n'
        "      <div>\n"
        f"        <h1{name_attrs}>{_esc(p.name)}</h1>\n"
        f"{rows_html}\n"
        "      </div>\n"
        f"{photo_slot}\n"
        "    </header>"
    )


def _render_asu_edu_entry(
    edu: EducationItem,
    *,
    mode: Literal["preview", "export"],
    tracker: _AssetTracker,
    comments_by_node: Optional[dict[str, list[dict[str, Any]]]],
) -> str:
    head_attrs = _node_attrs(
        mode, f"education.{edu.id}.head", comments_by_node=comments_by_node
    )
    logo_html = ""
    if edu.logo:
        logo_src = tracker.resolve_photo_or_logo(edu.logo)
        if logo_src:
            logo_html = (
                f'<img class="company-logo" src="{_esc(logo_src)}" alt="{_esc(edu.school)} Logo">'
            )
    major_html = (
        f'<span class="education-major">· {_esc(edu.major_degree)}</span>'
        if edu.major_degree
        else ""
    )
    out = [
        f'      <div class="company"{head_attrs}>{logo_html}'
        f'<div class="company-name education-name">{_esc(edu.school)}{major_html}</div>'
        f'<div class="company-meta">{_esc(edu.dates)}</div></div>'
    ]
    if edu.bullets:
        items = [
            _render_bullet_html(
                b,
                node_id=f"education.{edu.id}.bullets.{b.id}",
                mode=mode,
                comments_by_node=comments_by_node,
            )
            for b in edu.bullets
        ]
        out.append("      <ul>" + "".join(items) + "</ul>")
    return "\n".join(out)


def _render_asu_exp_block(
    exp: ExperienceItem,
    *,
    mode: Literal["preview", "export"],
    tracker: _AssetTracker,
    comments_by_node: Optional[dict[str, list[dict[str, Any]]]],
) -> str:
    head_attrs = _node_attrs(
        mode, f"experience.{exp.id}.head", comments_by_node=comments_by_node
    )
    logo_html = ""
    if exp.logo:
        logo_src = tracker.resolve_photo_or_logo(exp.logo)
        if logo_src:
            logo_html = (
                f'<img class="company-logo" src="{_esc(logo_src)}" alt="{_esc(exp.organization)} Logo">'
            )
    title_text = (
        f"{exp.organization} · {exp.role}" if exp.role else exp.organization
    )
    parts = [
        f'      <div class="company"{head_attrs}>{logo_html}'
        f'<div class="company-name">{_esc(title_text)}</div>'
        f'<div class="company-meta">{_esc(exp.dates)}</div></div>'
    ]
    if exp.bullets:
        lis = [
            _render_bullet_html(
                b,
                node_id=f"experience.{exp.id}.bullets.{b.id}",
                mode=mode,
                comments_by_node=comments_by_node,
            )
            for b in exp.bullets
        ]
        parts.append("      <ul>" + "".join(lis) + "</ul>")
    for sp in exp.sub_projects:
        sp_head_attrs = _node_attrs(
            mode,
            f"experience.{exp.id}.sub_projects.{sp.id}.head",
            comments_by_node=comments_by_node,
        )
        sp_title = _render_balanced_title_html(sp.name, sp.subtitle, sp.url)
        sp_lis = [
            _render_bullet_html(
                sb,
                node_id=f"experience.{exp.id}.sub_projects.{sp.id}.bullets.{sb.id}",
                mode=mode,
                comments_by_node=comments_by_node,
            )
            for sb in sp.bullets
        ]
        parts.append(
            '      <article class="project">\n'
            f'        <div class="project-title"{sp_head_attrs}>{sp_title}</div>\n'
            f'        <ul>{"".join(sp_lis)}</ul>\n'
            "      </article>"
        )
    return "\n".join(parts)


def _render_asu_proj_block(
    proj: ProjectItem,
    *,
    mode: Literal["preview", "export"],
    tracker: _AssetTracker,
    comments_by_node: Optional[dict[str, list[dict[str, Any]]]],
) -> str:
    head_attrs = _node_attrs(
        mode, f"projects.{proj.id}.head", comments_by_node=comments_by_node
    )
    logo_html = ""
    if proj.logo:
        logo_src = tracker.resolve_photo_or_logo(proj.logo)
        if logo_src:
            logo_html = (
                f'<img class="company-logo" src="{_esc(logo_src)}" alt="{_esc(proj.name)} Logo">'
            )
    org_clean = (proj.organization or "").strip()
    name_clean = (proj.name or "").strip()
    org_label = org_clean or name_clean
    display_name = name_clean if (org_clean and org_clean != name_clean) else ""
    proj_title = _render_balanced_title_html(display_name, proj.subtitle, proj.url)
    lis = [
        _render_bullet_html(
            b,
            node_id=f"projects.{proj.id}.bullets.{b.id}",
            mode=mode,
            comments_by_node=comments_by_node,
        )
        for b in proj.bullets
    ]
    title_html = f'        <div class="project-title">{proj_title}</div>\n' if proj_title else ""
    return (
        f'      <div class="company"{head_attrs}>{logo_html}'
        f'<div class="company-name">{_esc(org_label)}</div>'
        f'<div class="company-meta">{_esc(proj.dates)}</div></div>\n'
        '      <article class="project">\n'
        f"{title_html}"
        f'        <ul>{"".join(lis)}</ul>\n'
        "      </article>"
    )


def _render_asu(
    content: CanonicalResumeContent,
    meta: TemplateMeta,
    *,
    mode: Literal["preview", "export"],
    asset_base_url: str,
    media_base_url: str,
    comments_by_node: Optional[dict[str, list[dict[str, Any]]]],
) -> RenderedHtml:
    tracker = _AssetTracker(asset_base_url, media_base_url)
    is_one_page = content.template.layout != "two-page"
    page_mode = (
        "paged"
        if is_one_page
        else ("continuous" if content.template.page_mode == "continuous" else "paged")
    )
    editable = "true" if mode == "export" else "false"
    fit_attr = _fit_attrs(content.template.fit, one_page=is_one_page)
    break_set = set() if is_one_page else set(content.template.page_break_before)

    sheets: list[list[str]] = [[]]

    def current_sheet() -> list[str]:
        return sheets[-1]

    def start_new_sheet() -> None:
        if current_sheet():
            sheets.append([])

    header_html = _render_asu_header(
        content, mode=mode, tracker=tracker, comments_by_node=comments_by_node
    )
    current_sheet().append(header_html)

    for sec in _visible_sections(content):
        if sec in break_set and len(current_sheet()) > 1:
            start_new_sheet()
        title = _ASU_SECTION_TITLES[sec]
        heading = f'      <h2 class="section-title">{_esc(title)}</h2>'

        if sec == "education":
            chunks: list[str] = []
            heading_pending = True
            for edu in content.education:
                if edu.id in break_set and (chunks or len(current_sheet()) > 1):
                    if chunks:
                        current_sheet().append(
                            '    <section class="section">\n'
                            + "\n".join(chunks)
                            + "\n    </section>"
                        )
                        chunks = []
                    start_new_sheet()
                if heading_pending:
                    chunks.append(heading)
                    heading_pending = False
                chunks.append(
                    _render_asu_edu_entry(
                        edu,
                        mode=mode,
                        tracker=tracker,
                        comments_by_node=comments_by_node,
                    )
                )
            if chunks:
                current_sheet().append(
                    '    <section class="section">\n'
                    + "\n".join(chunks)
                    + "\n    </section>"
                )

        elif sec == "experience":
            heading_emitted = False
            for exp in content.experience:
                if exp.id in break_set and (heading_emitted or len(current_sheet()) > 1):
                    start_new_sheet()
                lines: list[str] = []
                if not heading_emitted:
                    lines.append(heading)
                    heading_emitted = True
                lines.append(
                    _render_asu_exp_block(
                        exp,
                        mode=mode,
                        tracker=tracker,
                        comments_by_node=comments_by_node,
                    )
                )
                current_sheet().append(
                    '    <section class="section">\n'
                    + "\n".join(lines)
                    + "\n    </section>"
                )

        elif sec == "projects":
            heading_emitted = False
            for proj in content.projects:
                if proj.id in break_set and (heading_emitted or len(current_sheet()) > 1):
                    start_new_sheet()
                lines = []
                if not heading_emitted:
                    lines.append(heading)
                    heading_emitted = True
                lines.append(
                    _render_asu_proj_block(
                        proj,
                        mode=mode,
                        tracker=tracker,
                        comments_by_node=comments_by_node,
                    )
                )
                current_sheet().append(
                    '    <section class="section">\n'
                    + "\n".join(lines)
                    + "\n    </section>"
                )

        elif sec == "skills":
            lines_html: list[str] = []
            for sk in content.skills:
                attrs = _node_attrs(
                    mode,
                    f"skills.{sk.id}",
                    claim_id=sk.claim_id,
                    comments_by_node=comments_by_node,
                )
                formatted_sk = _format_label(sk.label)
                label_html = f"<strong>{_esc(formatted_sk)}</strong>" if formatted_sk else ""
                lines_html.append(
                    f"        <span{attrs}>{label_html}{render_inline_html(sk.text)}</span>"
                )
            body = "<br>\n".join(lines_html)
            current_sheet().append(
                '    <section class="section">\n'
                f"{heading}\n"
                f'      <div contenteditable="{editable}">\n{body}\n      </div>\n'
                "    </section>"
            )

        elif sec == "school":
            lis = []
            for item in content.school:
                attrs = _node_attrs(
                    mode,
                    f"school.{item.id}",
                    claim_id=item.claim_id,
                    comments_by_node=comments_by_node,
                )
                formatted_sc = _format_label(item.label)
                label_html = (
                    f"<strong>{_esc(formatted_sc)}</strong>" if formatted_sc else ""
                )
                lis.append(f"<li{attrs}>{label_html}{render_inline_html(item.text)}</li>")
            current_sheet().append(
                '    <section class="section">\n'
                f"{heading}\n"
                f'      <ul>{"".join(lis)}</ul>\n'
                "    </section>"
            )

        elif sec == "self_evaluation":
            lis = []
            for item in content.self_evaluation:
                attrs = _node_attrs(
                    mode,
                    f"self_evaluation.{item.id}",
                    claim_id=item.claim_id,
                    comments_by_node=comments_by_node,
                )
                formatted_se = _format_label(item.label)
                label_html = (
                    f"<strong>{_esc(formatted_se)}</strong>" if formatted_se else ""
                )
                lis.append(f"<li{attrs}>{label_html}{render_inline_html(item.text)}</li>")
            current_sheet().append(
                '    <section class="section">\n'
                f"{heading}\n"
                f'      <ul>{"".join(lis)}</ul>\n'
                "    </section>"
            )

    mains: list[str] = []
    for idx, blocks in enumerate(sheets):
        cls = "sheet" if idx == 0 else "sheet page-break"
        inner = "\n\n".join(blocks)
        mains.append(
            f'  <main class="{cls}" contenteditable="{editable}"{fit_attr}>\n'
            f"{inner}\n"
            "  </main>"
        )

    title_str = _esc(
        f"{content.profile.name}｜{content.profile.target_role}"
        if content.profile.target_role
        else (content.profile.name or meta.name)
    )
    mains_html = "\n\n".join(mains)

    if mode == "export":
        one_page_script = (
            f"  <script data-workbench-one-page-fit>\n{_ONE_PAGE_EXPORT_FIT_JS}  </script>\n"
            if is_one_page
            else ""
        )
        doc = (
            "<!doctype html>\n"
            '<html lang="zh-CN">\n'
            "<head>\n"
            '  <meta charset="utf-8">\n'
            '  <meta name="viewport" content="width=device-width, initial-scale=1">\n'
            '  <base href="../">\n'
            f"  <title>{title_str}</title>\n"
            '  <link rel="stylesheet" href="frame/asu/base.css">\n'
            f"  <style data-workbench-layout-guard>\n{_ASU_LAYOUT_GUARD_CSS}  </style>\n"
            "</head>\n"
            f'<body data-page-mode="{page_mode}">\n'
            "  <!-- @ASU_TOOLBAR -->\n\n"
            f"{mains_html}\n"
            "  <!-- @ASU_EDITOR -->\n"
            f"{one_page_script}"
            "</body>\n"
            "</html>\n"
        )
    else:
        css_href = _join_url(asset_base_url, "frame/asu/base.css")
        bridge_js = _load_preview_bridge_js()
        doc = (
            "<!doctype html>\n"
            '<html lang="zh-CN">\n'
            "<head>\n"
            '  <meta charset="utf-8">\n'
            '  <meta name="viewport" content="width=device-width, initial-scale=1">\n'
            f"  <title>{title_str}</title>\n"
            f'  <link rel="stylesheet" href="{_esc(css_href)}">\n'
            f"  <style data-workbench-layout-guard>\n{_ASU_LAYOUT_GUARD_CSS}  </style>\n"
            f"  <style data-workbench-preview-interaction>\n{_PREVIEW_INTERACTION_CSS}</style>\n"
            "</head>\n"
            f'<body data-page-mode="{page_mode}">\n'
            f"{mains_html}\n"
            f"  <script data-workbench-preview-bridge>\n{bridge_js}\n  </script>\n"
            "</body>\n"
            "</html>\n"
        )

    return RenderedHtml(
        html=doc,
        referenced_assets=tracker.referenced_assets,
        referenced_media=tracker.referenced_media,
    )


def _render_classic_heading(meta: TemplateMeta, sec: str) -> str:
    zh, en = _CLASSIC_SECTION_TITLES[sec]
    if meta.english_subtitles:
        return f'<h2 class="section-title"><span>{_esc(zh)}</span><span class="section-en">{_esc(en)}</span></h2>'
    return f'<h2 class="section-title"><span>{_esc(zh)}</span></h2>'


def _render_classic_header(
    content: CanonicalResumeContent,
    *,
    mode: Literal["preview", "export"],
    tracker: _AssetTracker,
    comments_by_node: Optional[dict[str, list[dict[str, Any]]]],
) -> str:
    p = content.profile
    name_attrs = _node_attrs(mode, "profile.name", comments_by_node=comments_by_node)
    role_text = (p.target_role or "").strip()
    extra_headline = _join_unique(
        [item for item in p.headline_items if item and item.strip() != role_text]
    )
    headline_text = _join_unique([role_text, extra_headline])
    if mode == "preview":
        role_attrs = _node_attrs(
            mode, "profile.target_role", comments_by_node=comments_by_node
        )
        hl_attrs = _node_attrs(
            mode, "profile.headline", comments_by_node=comments_by_node
        )
        if role_text and extra_headline:
            headline_html = (
                f'<p class="headline"><span{role_attrs}>{_esc(role_text)}</span>'
                f" · <span{hl_attrs}>{_esc(extra_headline)}</span></p>"
            )
        elif role_text:
            headline_html = f'<p class="headline"{role_attrs}>{_esc(role_text)}</p>'
        elif extra_headline:
            headline_html = f'<p class="headline"{hl_attrs}>{_esc(extra_headline)}</p>'
        else:
            headline_html = '<p class="headline"></p>'
    else:
        headline_html = f'<p class="headline">{_esc(headline_text)}</p>'

    contacts: list[str] = []
    city_status = " · ".join(x for x in (p.city, p.political_status) if x)
    if city_status:
        contacts.append(f"<span>{_esc(city_status)}</span>")
    if p.birth_date:
        contacts.append(f"<span>出生年月：{_esc(p.birth_date)}</span>")
    if p.phone:
        contacts.append(f"<span>电话：{_esc(p.phone)}</span>")
    if p.email:
        contacts.append(f"<span>邮箱：{_esc(p.email)}</span>")
    if p.wechat_or_portfolio:
        portfolio_attrs = _node_attrs(
            mode, "profile.wechat_or_portfolio", comments_by_node=comments_by_node
        )
        contacts.append(
            f"<span>主页：<span{portfolio_attrs}>{render_inline_html(p.wechat_or_portfolio)}</span></span>"
        )
    if p.language:
        contacts.append(f"<span>英语：{_esc(p.language)}</span>")

    photo_src = tracker.resolve_photo_or_logo(p.photo)
    photo_html = (
        f'<figure class="photo-frame has-photo"><img src="{_esc(photo_src)}" alt="证件照"></figure>'
        if photo_src
        else ""
    )

    return (
        '  <header class="resume-header">\n'
        f'    <div class="identity"><h1{name_attrs}>{_esc(p.name)}</h1>'
        f"{headline_html}"
        f'<div class="contact-grid">{"".join(contacts)}</div></div>\n'
        + (f"    {photo_html}\n" if photo_html else "")
        + "  </header>"
    )


def _render_classic_entry_edu(
    edu: EducationItem,
    *,
    mode: Literal["preview", "export"],
    comments_by_node: Optional[dict[str, list[dict[str, Any]]]],
) -> str:
    head_attrs = _node_attrs(
        mode, f"education.{edu.id}.head", comments_by_node=comments_by_node
    )
    head_cls = (
        "entry-head entry-head-stacked"
        if _should_stack_entry_head(edu.school, edu.major_degree)
        else "entry-head"
    )
    ul_html = ""
    if edu.bullets:
        lis = [
            _render_bullet_html(
                b,
                node_id=f"education.{edu.id}.bullets.{b.id}",
                mode=mode,
                comments_by_node=comments_by_node,
                classic=True,
            )
            for b in edu.bullets
        ]
        ul_html = f'<ul class="bullet-list">{"".join(lis)}</ul>'
    return (
        '<article class="entry">'
        f'<div class="{head_cls}"{head_attrs}>'
        f'<span class="date">{_esc(edu.dates)}</span>'
        f'<strong class="org">{_esc(edu.school)}</strong>'
        f'<strong class="role">{_esc(edu.major_degree)}</strong>'
        "</div>"
        f"{ul_html}</article>"
    )


def _render_classic_entry_exp(
    exp: ExperienceItem,
    *,
    mode: Literal["preview", "export"],
    comments_by_node: Optional[dict[str, list[dict[str, Any]]]],
) -> str:
    head_attrs = _node_attrs(
        mode, f"experience.{exp.id}.head", comments_by_node=comments_by_node
    )
    head_cls = (
        "entry-head entry-head-stacked"
        if _should_stack_entry_head(exp.organization, exp.role)
        else "entry-head"
    )
    lis: list[str] = [
        _render_bullet_html(
            b,
            node_id=f"experience.{exp.id}.bullets.{b.id}",
            mode=mode,
            comments_by_node=comments_by_node,
            classic=True,
        )
        for b in exp.bullets
    ]
    for sp in exp.sub_projects:
        sp_head_attrs = _node_attrs(
            mode,
            f"experience.{exp.id}.sub_projects.{sp.id}.head",
            comments_by_node=comments_by_node,
        )
        sub_title = f"<strong>{_esc(sp.name)}</strong>"
        if sp.subtitle:
            sub_title += f"　|　{_esc(sp.subtitle)}"
        sub_title += _render_link_suffix(sp.url)
        lis.append(
            f'<li class="sub-project-item" style="list-style:none;margin-left:-14px;margin-top:4px;"{sp_head_attrs}>{sub_title}</li>'
        )
        for sb in sp.bullets:
            lis.append(
                _render_bullet_html(
                    sb,
                    node_id=f"experience.{exp.id}.sub_projects.{sp.id}.bullets.{sb.id}",
                    mode=mode,
                    comments_by_node=comments_by_node,
                    classic=True,
                )
            )
    ul_html = f'<ul class="bullet-list">{"".join(lis)}</ul>' if lis else ""
    return (
        '<article class="entry">'
        f'<div class="{head_cls}"{head_attrs}>'
        f'<span class="date">{_esc(exp.dates)}</span>'
        f'<strong class="org">{_esc(exp.organization)}</strong>'
        f'<strong class="role">{_esc(exp.role)}</strong>'
        "</div>"
        f"{ul_html}</article>"
    )


def _render_classic_entry_proj(
    proj: ProjectItem,
    *,
    mode: Literal["preview", "export"],
    comments_by_node: Optional[dict[str, list[dict[str, Any]]]],
) -> str:
    head_attrs = _node_attrs(
        mode, f"projects.{proj.id}.head", comments_by_node=comments_by_node
    )
    role_text = _join_unique([proj.organization, proj.subtitle])
    head_cls = (
        "entry-head entry-head-stacked"
        if _should_stack_entry_head(proj.name, role_text)
        else "entry-head"
    )
    org_html = _esc(proj.name)
    cleaned_url = (proj.url or "").strip()
    link_html = ""
    if _is_safe_http_url(cleaned_url):
        safe_url = _esc(cleaned_url)
        link_html = (
            f'<div class="entry-link">'
            f'<a href="{safe_url}" target="_blank" rel="noopener noreferrer">{safe_url}</a>'
            "</div>"
        )
    lis = [
        _render_bullet_html(
            b,
            node_id=f"projects.{proj.id}.bullets.{b.id}",
            mode=mode,
            comments_by_node=comments_by_node,
            classic=True,
        )
        for b in proj.bullets
    ]
    ul_html = f'<ul class="bullet-list">{"".join(lis)}</ul>' if lis else ""
    role_html = _render_balanced_title_html(
        "",
        role_text,
        "",
        wrap_threshold=34.0 if "entry-head-stacked" in head_cls else 48.0,
    )
    return (
        '<article class="entry">'
        f'<div class="{head_cls}"{head_attrs}>'
        f'<span class="date">{_esc(proj.dates)}</span>'
        f'<strong class="org">{org_html}</strong>'
        f'<strong class="role">{role_html}</strong>'
        "</div>"
        f"{link_html}"
        f"{ul_html}</article>"
    )


def _render_classic_section_chunks(
    content: CanonicalResumeContent,
    meta: TemplateMeta,
    sec: str,
    *,
    mode: Literal["preview", "export"],
    comments_by_node: Optional[dict[str, list[dict[str, Any]]]],
    break_set: set[str],
    allow_mid_breaks: bool,
) -> list[str]:
    """Render one section; may return multiple fragments separated by mid-section page breaks."""
    heading = _render_classic_heading(meta, sec)

    if sec in ("education", "experience", "projects"):
        items = getattr(content, sec)
        fragments: list[str] = []
        current_entries: list[str] = []
        first_fragment = True

        for idx, entry in enumerate(items):
            if allow_mid_breaks and idx > 0 and entry.id in break_set and current_entries:
                head_prefix = heading if first_fragment else ""
                fragments.append(
                    f'<section class="resume-section">{head_prefix}{"".join(current_entries)}</section>'
                )
                first_fragment = False
                current_entries = []

            if sec == "education":
                current_entries.append(
                    _render_classic_entry_edu(
                        entry, mode=mode, comments_by_node=comments_by_node
                    )
                )
            elif sec == "experience":
                current_entries.append(
                    _render_classic_entry_exp(
                        entry, mode=mode, comments_by_node=comments_by_node
                    )
                )
            else:
                current_entries.append(
                    _render_classic_entry_proj(
                        entry, mode=mode, comments_by_node=comments_by_node
                    )
                )

        if current_entries:
            head_prefix = heading if first_fragment else ""
            fragments.append(
                f'<section class="resume-section">{head_prefix}{"".join(current_entries)}</section>'
            )
        return fragments

    if sec in ("skills", "school"):
        lis = []
        for item in getattr(content, sec):
            attrs = _node_attrs(
                mode,
                f"{sec}.{item.id}",
                claim_id=item.claim_id,
                comments_by_node=comments_by_node,
            )
            formatted_lbl = _format_label(item.label)
            label_html = f"<strong>{_esc(formatted_lbl)}</strong>" if formatted_lbl else ""
            lis.append(f"<li{attrs}>{label_html}{render_inline_html(item.text)}</li>")
        return [
            f'<section class="resume-section">{heading}<ul class="bullet-list standalone">{"".join(lis)}</ul></section>'
        ]

    if sec == "self_evaluation":
        paras = []
        for item in content.self_evaluation:
            attrs = _node_attrs(
                mode,
                f"self_evaluation.{item.id}",
                claim_id=item.claim_id,
                comments_by_node=comments_by_node,
            )
            formatted_lbl = _format_label(item.label)
            label_html = f"<strong>{_esc(formatted_lbl)}</strong>" if formatted_lbl else ""
            paras.append(
                f'<p class="section-copy"{attrs}>{label_html}{render_inline_html(item.text)}</p>'
            )
        return [f'<section class="resume-section">{heading}{"".join(paras)}</section>']

    return []


def _render_classic_two_column_block(
    content: CanonicalResumeContent,
    meta: TemplateMeta,
    sec_list: list[str],
    *,
    mode: Literal["preview", "export"],
    comments_by_node: Optional[dict[str, list[dict[str, Any]]]],
) -> str:
    if not sec_list:
        return ""
    primary_set = {"experience", "projects"}
    primary_secs = [s for s in sec_list if s in primary_set]
    secondary_secs = [s for s in sec_list if s not in primary_set]
    if len(sec_list) >= 2 and (not primary_secs or not secondary_secs):
        mid = max(1, (len(sec_list) + 1) // 2)
        primary_secs = sec_list[:mid]
        secondary_secs = sec_list[mid:]

    def _join_secs(target_secs: list[str]) -> str:
        return "".join(
            "".join(
                _render_classic_section_chunks(
                    content,
                    meta,
                    sec,
                    mode=mode,
                    comments_by_node=comments_by_node,
                    break_set=set(),
                    allow_mid_breaks=False,
                )
            )
            for sec in target_secs
        )

    primary_html = _join_secs(primary_secs)
    secondary_html = _join_secs(secondary_secs)
    return (
        '<div class="layout-two-column">'
        f'<div class="two-col-primary">{primary_html}</div>'
        f'<div class="two-col-secondary">{secondary_html}</div>'
        "</div>"
    )


def _render_classic(
    content: CanonicalResumeContent,
    meta: TemplateMeta,
    *,
    mode: Literal["preview", "export"],
    asset_base_url: str,
    media_base_url: str,
    comments_by_node: Optional[dict[str, list[dict[str, Any]]]],
) -> RenderedHtml:
    tracker = _AssetTracker(asset_base_url, media_base_url)
    sections = _visible_sections(content)
    is_one_page = content.template.layout != "two-page"
    break_set = set() if is_one_page else set(content.template.page_break_before)
    if (
        not is_one_page
        and meta.layout_mode == "single"
        and meta.default_pages == "two-page"
        and not break_set
        and "skills" in sections
    ):
        break_set = {"skills"}

    header_html = _render_classic_header(
        content, mode=mode, tracker=tracker, comments_by_node=comments_by_node
    )

    if meta.layout_mode == "sidebar":
        sidebar_set = set(content.template.sidebar_sections)
        sidebar_html = "".join(
            "".join(
                _render_classic_section_chunks(
                    content,
                    meta,
                    sec,
                    mode=mode,
                    comments_by_node=comments_by_node,
                    break_set=set(),
                    allow_mid_breaks=False,
                )
            )
            for sec in sections
            if sec in sidebar_set
        )
        main_html = "".join(
            "".join(
                _render_classic_section_chunks(
                    content,
                    meta,
                    sec,
                    mode=mode,
                    comments_by_node=comments_by_node,
                    break_set=set(),
                    allow_mid_breaks=False,
                )
            )
            for sec in sections
            if sec not in sidebar_set
        )
        body_inner = (
            f'  <div class="layout-sidebar">'
            f'<aside class="sidebar">{sidebar_html}</aside>'
            f'<div class="main-column">{main_html}</div>'
            "</div>"
        )
    elif meta.layout_mode == "two-column":
        if is_one_page:
            body_inner = "  " + _render_classic_two_column_block(
                content,
                meta,
                sections,
                mode=mode,
                comments_by_node=comments_by_node,
            )
        else:
            split_idx: Optional[int] = None
            for idx, sec in enumerate(sections):
                if idx > 0 and sec in break_set:
                    split_idx = idx
                    break
            if split_idx is not None:
                page1_secs = sections[:split_idx]
                page2_secs = sections[split_idx:]
            else:
                default_p1 = {"education", "experience", "skills"}
                page1_secs = [s for s in sections if s in default_p1]
                page2_secs = [s for s in sections if s not in default_p1]
                if not page1_secs:
                    page1_secs, page2_secs = page2_secs, []

            p1_block = _render_classic_two_column_block(
                content,
                meta,
                page1_secs,
                mode=mode,
                comments_by_node=comments_by_node,
            )
            p2_block = _render_classic_two_column_block(
                content,
                meta,
                page2_secs,
                mode=mode,
                comments_by_node=comments_by_node,
            )
            body_inner = f"  {p1_block}"
            if p2_block:
                body_inner += f'<div class="page-break"></div>{p2_block}'
    else:
        parts: list[str] = []
        for idx, sec in enumerate(sections):
            if idx > 0 and sec in break_set:
                parts.append('<div class="page-break"></div>')
            fragments = _render_classic_section_chunks(
                content,
                meta,
                sec,
                mode=mode,
                comments_by_node=comments_by_node,
                break_set=break_set,
                allow_mid_breaks=not is_one_page,
            )
            parts.append('<div class="page-break"></div>'.join(fragments))
        body_inner = "  " + "".join(parts)

    title_str = _esc(
        f"{content.profile.name}｜{content.profile.target_role}"
        if content.profile.target_role
        else (content.profile.name or meta.name)
    )
    fit_attr = _fit_attrs(content.template.fit, one_page=is_one_page)
    raw_tokens = meta.body_classes.split()
    if is_one_page:
        raw_tokens = [tok for tok in raw_tokens if tok != "variant-two-page"]
    body_class = " ".join([*raw_tokens, "design-preview"]).strip()

    if mode == "export":
        fit_style = (
            f"\n<style data-workbench-fit>\n{_classic_fit_patch_css(for_preview=False)}\n</style>"
        )
        one_page_script = (
            f"<script data-workbench-one-page-fit>\n{_ONE_PAGE_EXPORT_FIT_JS}</script>\n"
            if is_one_page
            else ""
        )
        doc = (
            "<!doctype html>\n"
            f'<html lang="zh-CN"><head><meta charset="utf-8">'
            f'<meta name="viewport" content="width=device-width, initial-scale=1">'
            f"<title>{title_str}</title>"
            f'<link rel="stylesheet" href="../frame/base.css">'
            f"\n<style data-workbench-layout-guard>\n{_CLASSIC_LAYOUT_GUARD_CSS}</style>{fit_style}</head>\n"
            f'<body class="{body_class}">\n'
            f'<main class="resume-page" contenteditable="false"{fit_attr}>\n'
            f"{header_html}\n"
            f"{body_inner}\n"
            "</main>\n"
            f"{one_page_script}"
            "</body></html>\n"
        )
    else:
        css_href = _join_url(asset_base_url, "frame/base.css")
        emulation_css = _load_preview_emulation_css()
        fit_style = (
            f"<style data-workbench-fit>\n{_classic_fit_patch_css(for_preview=True)}\n</style>\n"
        )
        bridge_js = _load_preview_bridge_js()
        doc = (
            "<!doctype html>\n"
            '<html lang="zh-CN"><head><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width, initial-scale=1">'
            f"<title>{title_str}</title>"
            f'<link rel="stylesheet" href="{_esc(css_href)}">\n'
            f"<style data-workbench-preview-emulation>\n{emulation_css}</style>\n"
            f"<style data-workbench-layout-guard>\n{_CLASSIC_LAYOUT_GUARD_CSS}</style>\n"
            f"{fit_style}"
            f"<style data-workbench-preview-interaction>\n{_PREVIEW_INTERACTION_CSS}</style>\n"
            "</head>\n"
            f'<body class="{body_class}">\n'
            f'<main class="resume-page" contenteditable="false"{fit_attr}>\n'
            f"{header_html}\n"
            f"{body_inner}\n"
            "</main>\n"
            f"<script data-workbench-preview-bridge>\n{bridge_js}\n</script>\n"
            "</body></html>\n"
        )

    return RenderedHtml(
        html=doc,
        referenced_assets=tracker.referenced_assets,
        referenced_media=tracker.referenced_media,
    )


def render_resume_html(
    content: CanonicalResumeContent,
    template_id: str,
    *,
    mode: Literal["preview", "export"],
    asset_base_url: str = "",
    media_base_url: str = "",
    comments_by_node: Optional[dict[str, list[dict[str, Any]]]] = None,
) -> RenderedHtml:
    """Render CanonicalResumeContent to preview or clean export HTML."""
    meta = get_template_meta(template_id)
    if meta.family == "asu":
        return _render_asu(
            content,
            meta,
            mode=mode,
            asset_base_url=asset_base_url,
            media_base_url=media_base_url,
            comments_by_node=comments_by_node,
        )
    if meta.family == "classic-18":
        return _render_classic(
            content,
            meta,
            mode=mode,
            asset_base_url=asset_base_url,
            media_base_url=media_base_url,
            comments_by_node=comments_by_node,
        )
    raise ValueError(f"Template {template_id!r} belongs to family {meta.family!r}, not HTML.")
