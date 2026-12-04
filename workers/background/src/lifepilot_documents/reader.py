"""
Gets text and a preview image out of a document.

PDFs: embedded text when the page has it, OCR when the page is a scan.
Images: OCR, after turning them upright from their EXIF orientation.
Plain text: the text itself.
"""

from __future__ import annotations

import io
import os
import subprocess
from dataclasses import dataclass

import pypdfium2 as pdfium
from PIL import Image, ImageOps

# A 25 MB upload can still decompress to something enormous. Refuse past ~60 megapixels.
Image.MAX_IMAGE_PIXELS = 60_000_000

PREVIEW_WIDTH = 480
OCR_DPI = 300
MIN_EMBEDDED_CHARS = 25  # fewer than this on a page and we treat it as a scan
MAX_TEXT_CHARS = 500_000


class UnreadableDocument(Exception):
    """A problem with the file itself. Shown to the user, so written for them."""


@dataclass
class ReadResult:
    text: str
    source: str  # "embedded" | "ocr" | "mixed" | "plain" | "none"
    page_count: int | None
    preview: bytes | None  # WebP


@dataclass
class OcrConfig:
    command: str = os.environ.get("TESSERACT_CMD", "tesseract")
    languages: str = os.environ.get("OCR_LANGS", "eng")
    max_pages: int = int(os.environ.get("MAX_OCR_PAGES", "25"))
    timeout: int = 90


def installed_languages(command: str = "tesseract") -> list[str]:
    """Language packs Tesseract has where this worker runs (without its helper data such as "osd")."""
    try:
        out = subprocess.run([command, "--list-langs"], capture_output=True, timeout=20, check=True)
    except (FileNotFoundError, subprocess.SubprocessError):
        return []
    lines = out.stdout.decode(errors="replace").splitlines()[1:]  # first line is a heading
    return sorted(l.strip() for l in lines if l.strip() and l.strip() not in {"osd", "equ", "snum"})


def choose_languages(wanted: list[str] | None, installed: list[str], fallback: str) -> str:
    """The wanted languages that are installed, joined for Tesseract ("eng+fra"), or the fallback."""
    usable = [code for code in (wanted or []) if code in installed] if installed else list(wanted or [])
    return "+".join(dict.fromkeys(usable)) or fallback


def ocr_image(image: Image.Image, cfg: OcrConfig) -> str:
    """Runs Tesseract on one image. Small images are enlarged first; OCR misses small print."""
    img = image.convert("L")
    if img.width < 1400:
        scale = min(3.0, 1400 / img.width)
        img = img.resize((round(img.width * scale), round(img.height * scale)), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    try:
        out = subprocess.run(
            [cfg.command, "stdin", "stdout", "-l", cfg.languages, "--psm", "3"],
            input=buf.getvalue(),
            capture_output=True,
            timeout=cfg.timeout,
            check=True,
        )
    except FileNotFoundError as e:
        raise RuntimeError(f"Tesseract isn't installed or TESSERACT_CMD is wrong ({cfg.command}).") from e
    except subprocess.TimeoutExpired as e:
        raise UnreadableDocument("Reading this page took too long.") from e
    except subprocess.CalledProcessError as e:
        raise RuntimeError(f"Tesseract failed: {e.stderr.decode(errors='replace')[:300]}") from e
    return out.stdout.decode("utf-8", errors="replace")


def preview_of(image: Image.Image) -> bytes:
    img = image.convert("RGB")
    if img.width > PREVIEW_WIDTH:
        img = img.resize((PREVIEW_WIDTH, round(img.height * PREVIEW_WIDTH / img.width)), Image.Resampling.LANCZOS)
    # Very tall pages (receipts) are cropped to a 1:2 preview from the top.
    img = img.crop((0, 0, img.width, min(img.height, img.width * 2)))
    buf = io.BytesIO()
    img.save(buf, format="WEBP", quality=78, method=5)
    return buf.getvalue()


def _tidy(text: str) -> str:
    lines = [" ".join(line.split()) for line in text.replace("\r", "\n").split("\n")]
    out: list[str] = []
    for line in lines:
        if line or (out and out[-1]):
            out.append(line)
    return "\n".join(out).strip()[:MAX_TEXT_CHARS]


def read_pdf(data: bytes, cfg: OcrConfig) -> ReadResult:
    try:
        pdf = pdfium.PdfDocument(data)
    except pdfium.PdfiumError as e:
        message = str(e).lower()
        if "password" in message:
            raise UnreadableDocument("This PDF is password-protected. Remove the password and upload it again.") from e
        raise UnreadableDocument("This PDF is damaged or isn't a real PDF.") from e

    try:
        pages: list[str] = []
        used_ocr = used_embedded = False
        preview = None
        for i in range(len(pdf)):
            page = pdf[i]
            try:
                embedded = page.get_textpage().get_text_bounded().strip()
                if len(embedded) >= MIN_EMBEDDED_CHARS:
                    pages.append(embedded)
                    used_embedded = True
                elif i < cfg.max_pages:
                    bitmap = page.render(scale=OCR_DPI / 72).to_pil()
                    pages.append(ocr_image(bitmap, cfg))
                    used_ocr = True
                if i == 0:
                    preview = preview_of(page.render(scale=PREVIEW_WIDTH / page.get_width()).to_pil())
            finally:
                page.close()
        source = "mixed" if used_ocr and used_embedded else "ocr" if used_ocr else "embedded" if used_embedded else "none"
        return ReadResult(_tidy("\n\n".join(pages)), source, len(pdf), preview)
    finally:
        pdf.close()


def read_image(data: bytes, cfg: OcrConfig) -> ReadResult:
    try:
        with Image.open(io.BytesIO(data)) as raw:
            img = ImageOps.exif_transpose(raw)
            img.load()
    except Image.DecompressionBombError as e:
        raise UnreadableDocument("This image is too large to read. Try a smaller photo or scan.") from e
    except OSError as e:
        raise UnreadableDocument("This image is damaged or in a format LifePilot can't open.") from e
    text = _tidy(ocr_image(img, cfg))
    return ReadResult(text, "ocr" if text else "none", 1, preview_of(img))


def read_text(data: bytes) -> ReadResult:
    return ReadResult(_tidy(data.decode("utf-8", errors="replace")), "plain", None, None)


def read_document(data: bytes, mime_type: str, cfg: OcrConfig | None = None) -> ReadResult:
    cfg = cfg or OcrConfig()
    if mime_type == "application/pdf":
        return read_pdf(data, cfg)
    if mime_type.startswith("image/"):
        return read_image(data, cfg)
    if mime_type == "text/plain":
        return read_text(data)
    raise UnreadableDocument("LifePilot can't read this kind of file.")
