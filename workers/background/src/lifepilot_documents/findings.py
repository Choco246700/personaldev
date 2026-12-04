"""
Finds dates in a document's text and says what each one is: an expiry, a
renewal or end date, a due date, an issue date, a start date, or just a date.

Deliberately conservative. A date is labelled only by words written right
before it, on the same line or the line above (forms often put the label on
its own line). Dates of birth are left out. Nothing here changes a document:
the app shows these as suggestions the user can accept.
"""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass
from datetime import date

MONTHS = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3, "apr": 4, "april": 4,
    "may": 5, "jun": 6, "june": 6, "jul": 7, "july": 7, "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9, "oct": 10, "october": 10, "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}
_MONTH = r"(?P<mon>[A-Za-z]{3,9})\.?(?:\s*/\s*[A-Za-z]{3,9}\.?)?"  # "MAR" or bilingual "MAR /MARS"
_ORD = r"(?:st|nd|rd|th)?"

DATE_PATTERNS = [
    # 2027-03-12
    re.compile(r"(?<!\d)(?P<y>\d{4})-(?P<m>\d{1,2})-(?P<d>\d{1,2})(?!\d)"),
    # 12 Mar 2027, 12th of March, 2027, 12 MAR /MARS 2027
    re.compile(rf"(?<!\d)(?P<d>\d{{1,2}}){_ORD}\s*(?:of\s+)?{_MONTH}\s*,?\s*(?P<y>\d{{4}}|\d{{2}})(?!\d)", re.I),
    # March 12, 2027
    re.compile(rf"\b{_MONTH}\s+(?P<d>\d{{1,2}}){_ORD},?\s+(?P<y>\d{{4}})(?!\d)", re.I),
    # 12/03/2027, 12.03.27, 12-03-2027 (order from the user's preference)
    # (a full stop may end the sentence: "payable by 20/12/2026.")
    re.compile(r"(?<![\d/.-])(?P<a>\d{1,2})(?P<sep>[/.-])(?P<b>\d{1,2})(?P=sep)(?P<y>\d{4}|\d{2})(?![\d/-])(?!\.\d)"),
    # 12MAR2031 (machine-readable passports and some IDs)
    re.compile(r"(?<![A-Za-z0-9])(?P<d>\d{2})(?P<mon>[A-Z]{3})(?P<y>\d{4}|\d{2})(?![A-Za-z0-9])"),
]

# Checked against the words just before a date. Later in this list wins a tie.
KIND_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("start", re.compile(r"\b(start(s|ing)?|commenc\w*|effective|begin\w*|valid\s+from|from)\b", re.I)),
    ("issue", re.compile(r"\b(issue[ds]?|date\s+of\s+issue|dated|made\s+on|signed(\s+on)?|entered\s+into|invoice\s+date|receipt\s+date|purchase\s+date|date\s+of\s+purchase|delivered)\b", re.I)),
    ("due", re.compile(r"\b(due|pay(ment)?\s+by|payable\s+(by|on|before)|deadline|submit\s+by|settle\s+by)\b", re.I)),
    ("renewal", re.compile(r"\b(renew\w*|end\s+date|ends?\b|ending|terminat\w*|lease\s+(end|expir)\w*|term\s+ends?|until|till)\b", re.I)),
    ("expiry", re.compile(r"\b(expir\w*|exp\.?(\s+date)?|valid\s+(until|till|thru|through|to)|not\s+valid\s+after|use\s+by|best\s+before)\b", re.I)),
]
BIRTH = re.compile(r"\b(birth|born|d\.?o\.?b\.?)\b", re.I)
RANGE_LINK = re.compile(r"(to|until|till|through|thru|-|–|—)", re.I)

KIND_ORDER = {"expiry": 0, "renewal": 1, "due": 2, "start": 3, "issue": 4, "date": 5}
MAX_FINDINGS = 12


@dataclass(frozen=True)
class Finding:
    kind: str
    date: str  # YYYY-MM-DD
    context: str

    def as_dict(self) -> dict[str, str]:
        return asdict(self)


def _year(y: str) -> int:
    n = int(y)
    if len(y) == 2:
        n += 2000 if n < 70 else 1900
    return n


def _build(y: int, m: int, d: int) -> date | None:
    if not (1900 <= y <= 2200):
        return None
    try:
        return date(y, m, d)
    except ValueError:
        return None


def _parse(match: re.Match[str], date_order: str) -> date | None:
    g = match.groupdict()
    if g.get("mon"):
        month = MONTHS.get(g["mon"].lower().rstrip("."))
        if not month:
            return None
        return _build(_year(g["y"]), month, int(g["d"]))
    if g.get("a"):
        a, b = int(g["a"]), int(g["b"])
        if a > 12 and b <= 12:
            day, month = a, b
        elif b > 12 and a <= 12:
            day, month = b, a
        elif date_order == "MDY":
            day, month = b, a
        else:
            day, month = a, b
        return _build(_year(g["y"]), month, day)
    return _build(int(g["y"]), int(g["m"]), int(g["d"]))


def _line_above(text: str, line_start: int) -> str:
    """The nearest non-blank line above, within two lines (OCR often leaves a blank line between label and value)."""
    end = line_start - 1
    for _ in range(3):
        if end <= 0:
            return ""
        start = text.rfind("\n", 0, end) + 1
        line = text[start:end].strip()
        if line:
            return line
        end = start - 1
    return ""


def _has_words(s: str) -> bool:
    return len(re.sub(r"[^A-Za-z]", "", s)) >= 3


def _label_window(text: str, start: int) -> str:
    """The words before a date: the rest of its line, plus the line above if this one has no words yet."""
    line_start = text.rfind("\n", 0, start) + 1
    before = text[line_start:start]
    if not _has_words(before):
        before = _line_above(text, line_start) + " " + before
    return before[-70:]


def _kind(window: str) -> str | None:
    best: tuple[int, int, str] | None = None
    for rank, (kind, pattern) in enumerate(KIND_PATTERNS):
        for m in pattern.finditer(window):
            candidate = (m.end(), rank, kind)
            if best is None or candidate > best:
                best = candidate
    birth = None
    for m in BIRTH.finditer(window):
        birth = m.end()
    if birth is not None and (best is None or birth >= best[0]):
        return None
    return best[2] if best else "date"


def _context(text: str, start: int, end: int) -> str:
    line_start = text.rfind("\n", 0, start) + 1
    line_end = text.find("\n", end)
    line = text[line_start: line_end if line_end != -1 else len(text)]
    if not _has_words(line[: start - line_start]):
        line = _line_above(text, line_start) + " " + line
    return re.sub(r"\s+", " ", line).strip()[:140]


def find_dates(text: str, date_order: str = "DMY") -> list[Finding]:
    spans: list[tuple[int, int, date]] = []
    for pattern in DATE_PATTERNS:
        for m in pattern.finditer(text):
            if any(s < m.end() and m.start() < e for s, e, _ in spans):
                continue  # already read as part of another date
            parsed = _parse(m, date_order)
            if parsed:
                spans.append((m.start(), m.end(), parsed))
    spans.sort()

    found: dict[tuple[str, str], Finding] = {}
    prev_end: int | None = None
    for start, end, d in spans:
        kind = _kind(_label_window(text, start))
        # "1 Jan 2026 to 31 Dec 2026": the second date of a range is when it ends.
        if prev_end is not None and kind in ("date", "start"):
            between = text[prev_end:start]
            if "\n" not in between and RANGE_LINK.fullmatch(between.strip()):
                kind = "renewal"
        prev_end = end
        if kind is None:
            continue
        key = (kind, d.isoformat())
        if key not in found:
            found[key] = Finding(kind, d.isoformat(), _context(text, start, end))

    return sorted(found.values(), key=lambda f: (KIND_ORDER[f.kind], f.date))[:MAX_FINDINGS]


CATEGORY_WORDS: dict[str, list[tuple[str, int]]] = {
    "identity": [("passport", 3), ("ghana card", 3), ("national identification", 3), ("national id", 3), ("driver's licen", 3), ("drivers licen", 3), ("driving licen", 3), ("voter", 2), ("birth certificate", 3), ("residence permit", 3), ("visa", 2), ("ecowas", 2), ("nationality", 2), ("surname", 1), ("given names", 2)],
    "vehicle": [("roadworthy", 3), ("dvla", 3), ("vehicle", 2), ("chassis", 3), ("registration no", 1), ("motor insurance", 3), ("engine no", 2)],
    "health": [("prescription", 3), ("hospital", 2), ("clinic", 2), ("patient", 2), ("diagnosis", 3), ("nhis", 3), ("health insurance", 3), ("laboratory", 2), ("vaccin", 3), ("dosage", 2)],
    "home": [("tenancy", 3), ("lease", 3), ("landlord", 3), ("tenant", 3), ("premises", 2), ("rent", 1), ("property", 1)],
    "finance": [("invoice", 3), ("receipt", 3), ("bank statement", 3), ("account number", 2), ("amount due", 3), ("total", 1), ("subtotal", 2), ("vat", 1), ("tax", 1), ("ghs", 1), ("gh₵", 1), ("bill", 1), ("payment", 1), ("balance", 1)],
    "education": [("transcript", 3), ("university", 2), ("semester", 2), ("student", 2), ("tuition", 3), ("certificate of", 1), ("degree", 2), ("school", 1), ("admission", 2), ("grade", 1)],
    "work": [("payslip", 3), ("pay slip", 3), ("employment", 3), ("employer", 2), ("employee", 2), ("offer letter", 3), ("salary", 2), ("appointment letter", 3)],
}


def guess_category(text: str, file_name: str = "") -> str | None:
    """The category whose words appear most, if the evidence is clear."""
    haystack = f"{file_name}\n{text[:20000]}".lower()
    scores = {cat: sum(w for word, w in words if word in haystack) for cat, words in CATEGORY_WORDS.items()}
    ranked = sorted(scores.items(), key=lambda kv: kv[1], reverse=True)
    (best, top), (_, second) = ranked[0], ranked[1]
    if top >= 3 and top >= second + 2:
        return best
    return None
