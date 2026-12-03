import io
import shutil

import pytest
from PIL import Image, ImageDraw, ImageFont

from lifepilot_documents.findings import find_dates
from lifepilot_documents.reader import UnreadableDocument, read_document

needs_tesseract = pytest.mark.skipif(not shutil.which("tesseract"), reason="Tesseract isn't installed")

LINES = ["NATIONAL HEALTH INSURANCE", "Member: Ama Mensah", "Date of expiry", "30 JUN 2027"]


def scanned_page() -> Image.Image:
    img = Image.new("RGB", (1240, 900), "white")
    draw = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=44)
    for i, line in enumerate(LINES):
        draw.text((90, 90 + i * 110), line, fill="black", font=font)
    return img


def encode(img: Image.Image, fmt: str) -> bytes:
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


def text_pdf(text: str) -> bytes:
    """A one-page PDF with real (embedded) text."""
    stream = f"BT /F1 18 Tf 72 720 Td ({text}) Tj ET".encode()
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out, offsets = io.BytesIO(), []
    out.write(b"%PDF-1.4\n")
    for i, body in enumerate(objs, 1):
        offsets.append(out.tell())
        out.write(b"%d 0 obj\n" % i + body + b"\nendobj\n")
    xref = out.tell()
    out.write(b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1))
    for o in offsets:
        out.write(b"%010d 00000 n \n" % o)
    out.write(b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref))
    return out.getvalue()


@needs_tesseract
def test_photo_is_read_with_ocr_and_gets_a_preview():
    result = read_document(encode(scanned_page(), "PNG"), "image/png")
    assert result.source == "ocr"
    assert "HEALTH INSURANCE" in result.text
    assert ("expiry", "2027-06-30") in [(f.kind, f.date) for f in find_dates(result.text)]
    assert result.preview and result.preview[:4] == b"RIFF"


@needs_tesseract
def test_scanned_pdf_falls_back_to_ocr():
    result = read_document(encode(scanned_page(), "PDF"), "application/pdf")
    assert result.source == "ocr"
    assert result.page_count == 1
    assert "30 JUN 2027" in result.text


def test_pdf_with_text_uses_it_directly():
    result = read_document(text_pdf("Lease ends on 31 December 2027 unless renewed."), "application/pdf")
    assert result.source == "embedded"
    assert "31 December 2027" in result.text
    assert result.preview is not None


def test_plain_text_and_broken_files():
    assert read_document("Due date: 14/12/2026".encode(), "text/plain").text == "Due date: 14/12/2026"
    with pytest.raises(UnreadableDocument):
        read_document(b"%PDF-1.4 not really", "application/pdf")
    with pytest.raises(UnreadableDocument):
        read_document(b"\x89PNG\r\n\x1a\n broken", "image/png")
