from dataclasses import dataclass
import hashlib
from pathlib import Path, PureWindowsPath
import re

ALLOWED_MEDIA_EXTENSIONS: frozenset[str] = frozenset(
    {".png", ".jpg", ".jpeg", ".webp", ".svg"}
)
MAX_MEDIA_BYTES: int = 10 * 1024 * 1024
_SAFE_MEDIA_FILENAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
_WINDOWS_DRIVE_RE = re.compile(r"^[A-Za-z]:")


@dataclass(frozen=True)
class MediaAsset:
    filename: str
    rel_path: str
    abs_path: Path
    size_bytes: int
    sha256: str


class MediaService:
    """Content-addressed, immutable local media store with strict path validation."""

    def __init__(self, media_dir: Path) -> None:
        self.media_dir = Path(media_dir)

    def save_upload(self, filename: str, data: bytes) -> MediaAsset:
        if not data:
            raise ValueError("Uploaded media file is empty.")
        if len(data) > MAX_MEDIA_BYTES:
            raise ValueError(
                f"Uploaded media exceeds maximum allowed size of {MAX_MEDIA_BYTES} bytes."
            )

        base_name = PureWindowsPath(filename or "").name.strip()
        ext = Path(base_name).suffix.lower()
        if ext not in ALLOWED_MEDIA_EXTENSIONS:
            raise ValueError(
                f"Unsupported media file extension: {ext!r}. "
                f"Allowed: {', '.join(sorted(ALLOWED_MEDIA_EXTENSIONS))}."
            )

        digest = hashlib.sha256(data).hexdigest()
        stored_name = f"{digest[:12]}{ext}"

        self.media_dir.mkdir(parents=True, exist_ok=True)
        root = self.media_dir.resolve()
        dest = (root / stored_name).resolve()
        if dest == root or not dest.is_relative_to(root):
            raise ValueError("Resolved media destination escapes media directory.")

        try:
            with dest.open("xb") as fh:
                fh.write(data)
        except FileExistsError:
            # Content-addressed store is immutable: never overwrite existing files.
            pass

        return MediaAsset(
            filename=stored_name,
            rel_path=f"media/{stored_name}",
            abs_path=dest,
            size_bytes=dest.stat().st_size,
            sha256=digest,
        )

    def resolve_safe_path(self, filename_or_rel: str) -> Path:
        if not isinstance(filename_or_rel, str):
            raise ValueError("Media path must be a string.")
        raw = filename_or_rel.strip()
        if not raw or "\x00" in raw:
            raise ValueError("Media path is empty or contains invalid characters.")
        if "\\" in raw or raw.startswith("/") or _WINDOWS_DRIVE_RE.match(raw):
            raise ValueError(f"Unsafe media path: {filename_or_rel!r}")

        candidate = raw[len("media/") :] if raw.startswith("media/") else raw
        if (
            not candidate
            or "/" in candidate
            or candidate in (".", "..")
            or ".." in candidate
            or not _SAFE_MEDIA_FILENAME_RE.fullmatch(candidate)
        ):
            raise ValueError(f"Unsafe media filename: {filename_or_rel!r}")

        root = self.media_dir.resolve()
        resolved = (root / candidate).resolve()
        if resolved == root or not resolved.is_relative_to(root):
            raise ValueError(f"Media path escapes media directory: {filename_or_rel!r}")
        return resolved
