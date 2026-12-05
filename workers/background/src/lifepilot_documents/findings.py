"""
Finds dates in a document's text and says what each one is: an expiry, a
renewal or end date, a due date, an issue date, a start date, or just a date.

Deliberately conservative. A date is labelled only by words written right
before it, on the same line or the line above (forms often put the label on
its own line). Dates of birth are left out. Nothing here changes a document:
the app shows these as suggestions the user can accept.

Labels and month names are known in English, French, Spanish, Portuguese and
German. They're matched with accents removed, since OCR often drops them.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import asdict, dataclass
from datetime import date


def fold(s: str) -> str:
    """Lower-case, accents removed, curly quotes straightened: "Échéance" -> "echeance"."""
    s = s.replace("\u2019", "'").replace("\u2018", "'").replace("\u00b4", "'")
    return "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c)).lower()

_MONTH_NAMES = {
    1: "jan january janv janvier ene enero janeiro januar",
    2: "feb february fev fevr fevrier febrero fevereiro februar",
    3: "mar march mars marzo marco marz maerz",
    4: "apr april avr avril abr abril",
    5: "may mai mayo maio",
    6: "jun june juin junio junho juni",
    7: "jul july juil juillet julio julho juli",
    8: "aug august aou aout ago agosto",
    9: "sep sept september septembre septiembre setiembre set setembro",
    10: "oct october octobre octubre out outubro okt oktober",
    11: "nov november novembre noviembre novembro",
    12: "dec december decembre dic diciembre dez dezembro dezember",
}
# Keys are folded (see fold()).
MONTHS = {name: n for n, names in _MONTH_NAMES.items() for name in names.split()}
_MONTH = r"(?P<mon>[^\W\d_]{3,10})\.?(?:\s*/\s*[^\W\d_]{3,10}\.?)?"  # "MAR" or bilingual "MAR /MARS"
_ORD = r"(?:st|nd|rd|th|er|º|°)?"  # 1st, 1er

DATE_PATTERNS = [
    # 2027-03-12
    re.compile(r"(?<!\d)(?P<y>\d{4})-(?P<m>\d{1,2})-(?P<d>\d{1,2})(?!\d)"),
    # 12 Mar 2027, 12th of March, 2027, 12 MAR /MARS 2027, 1er janvier 2027, 12 de marzo de 2027, 12. März 2027
    # (OCR often reads the French "1er" as "ler" or "Ier".)
    re.compile(rf"(?<![\d\w])(?P<d>\d{{1,2}}|[lI](?=er\b)){_ORD}\.?\s*(?:(?:of|de)\s+)?{_MONTH}\s*(?:,|de\b)?\s*(?P<y>\d{{4}}|\d{{2}})(?!\d)", re.IGNORECASE),
    # March 12, 2027
    re.compile(rf"\b{_MONTH}\s+(?P<d>\d{{1,2}}){_ORD},?\s+(?P<y>\d{{4}})(?!\d)", re.IGNORECASE),
    # 12/03/2027, 12.03.27, 12-03-2027 (order from the user's preference)
    # (a full stop may end the sentence: "payable by 20/12/2026.")
    re.compile(r"(?<![\d/.-])(?P<a>\d{1,2})(?P<sep>[/.-])(?P<b>\d{1,2})(?P=sep)(?P<y>\d{4}|\d{2})(?![\d/-])(?!\.\d)"),
    # 12MAR2031 (machine-readable passports and some IDs)
    re.compile(r"(?<![A-Za-z0-9])(?P<d>\d{2})(?P<mon>[A-Z]{3})(?P<y>\d{4}|\d{2})(?![A-Za-z0-9])"),
]

# Checked against the folded words just before a date. Later in this list wins a tie,
# so "valid until" (expiry) beats "until" (renewal).
KIND_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("start", re.compile(
        r"\b(start(s|ing)?|commenc\w*|effective|begin\w*|valid\s+from|from"
        r"|date\s+de\s+debut|a\s+compter\s+du|valable\s+a\s+partir\s+du|debut"  # fr
        r"|fecha\s+de\s+inicio|desde|a\s+partir\s+de|inicio"  # es / pt
        r"|data\s+de\s+inicio"  # pt
        r"|gultig\s+ab|beginn|ab\s+dem)\b", re.IGNORECASE)),  # de
    ("issue", re.compile(
        r"\b(issue[ds]?|date\s+of\s+issue|dated|made\s+on|signed(\s+on)?|entered\s+into|invoice\s+date|receipt\s+date|purchase\s+date|date\s+of\s+purchase|delivered"
        r"|date\s+de\s+delivrance|delivre(e)?(\s+le)?|emis(e)?\s+le|date\s+d'emission|fait\s+le|date\s+de\s+(la\s+)?facture"  # fr
        r"|fecha\s+de\s+(expedicion|emision|factura)|expedid[oa]|emitid[oa]"  # es
        r"|data\s+de\s+emissao|emissao"  # pt
        r"|ausgestellt(\s+am)?|ausstellungsdatum|rechnungsdatum)\b", re.IGNORECASE)),  # de
    ("due", re.compile(
        r"\b(due|pay(ment)?\s+by|payable\s+(by|on|before)|deadline|submit\s+by|settle\s+by"
        r"|date\s+d'echeance|echeance|a\s+payer\s+(avant|le)|payable\s+(avant|le)|date\s+limite"  # fr
        r"|fecha\s+de\s+vencimiento|vencimiento|pagar\s+antes\s+de|fecha\s+limite"  # es
        r"|vencimento|pagar\s+ate|data\s+limite"  # pt
        r"|fallig(keitsdatum)?|zahlbar\s+bis)\b", re.IGNORECASE)),  # de
    ("renewal", re.compile(
        r"\b(renew\w*|end\s+date|ends?\b|ending|terminat\w*|lease\s+(end|expir)\w*|term\s+ends?|until|till"
        r"|date\s+de\s+fin|fin\s+du\s+bail|jusqu'au|resiliation|renouvel\w*"  # fr
        r"|fecha\s+de\s+(fin|terminacion)|hasta|terminacion|renovacion"  # es
        r"|data\s+de\s+termino|termino|ate|renovacao"  # pt
        r"|enddatum|bis|kundigung|laufzeit\s+bis|verlangerung)\b", re.IGNORECASE)),  # de
    ("expiry", re.compile(
        r"\b(expir\w*|exp\.?(\s+date)?|valid\s+(until|till|thru|through|to)|not\s+valid\s+after|use\s+by|best\s+before"
        r"|date\s+d'expiration|expire\s+le|valable\s+jusqu'au|date\s+de\s+validite|a\s+consommer\s+avant"  # fr
        r"|fecha\s+de\s+caducidad|caduca|caducidad|valido\s+hasta"  # es
        r"|validade|data\s+de\s+validade|valido\s+ate|expira"  # pt
        r"|gultig\s+bis|ablaufdatum|lauft\s+ab|verfallsdatum|haltbar\s+bis)\b", re.IGNORECASE)),  # de
]
BIRTH = re.compile(r"\b(birth|born|d\.?o\.?b\.?|naissance|ne\(?e?\)?\s+le|nacimiento|nascimento|geburt\w*|geboren|geb\.)", re.IGNORECASE)
RANGE_LINK = re.compile(r"(to|until|till|through|thru|au|al|a|ate|bis|-|–|—)", re.IGNORECASE)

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
        month = MONTHS.get(fold(g["mon"]).rstrip("."))
        if not month:
            return None
        day = 1 if g["d"] in ("l", "I") else int(g["d"])
        return _build(_year(g["y"]), month, day)
    if g.get("a"):
        a, b = int(g["a"]), int(g["b"])
        if a > 12 and b <= 12:
            day, month = a, b
        elif (b > 12 and a <= 12) or date_order == "MDY":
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
    return len(re.sub(r"[\W\d_]", "", s)) >= 3


def _label_window(text: str, start: int) -> str:
    """The words before a date: the rest of its line, plus the line above if this one has no words yet."""
    line_start = text.rfind("\n", 0, start) + 1
    before = text[line_start:start]
    if not _has_words(before):
        before = _line_above(text, line_start) + " " + before
    return before[-70:]


def _kind(window: str) -> str | None:
    window = fold(window)
    best: tuple[int, int, int, str] | None = None
    for rank, (kind, pattern) in enumerate(KIND_PATTERNS):
        for m in pattern.finditer(window):
            # Nearest the date wins; then the longer, more specific label ("zahlbar bis" over "bis"); then list order.
            candidate = (m.end(), m.end() - m.start(), rank, kind)
            if best is None or candidate > best:
                best = candidate
    birth = None
    for m in BIRTH.finditer(window):
        birth = m.end()
    if birth is not None and (best is None or birth >= best[0]):
        return None
    return best[3] if best else "date"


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
            if "\n" not in between and RANGE_LINK.fullmatch(fold(between.strip())):
                kind = "renewal"
        prev_end = end
        if kind is None:
            continue
        key = (kind, d.isoformat())
        if key not in found:
            found[key] = Finding(kind, d.isoformat(), _context(text, start, end))

    return sorted(found.values(), key=lambda f: (KIND_ORDER[f.kind], f.date))[:MAX_FINDINGS]


CATEGORY_WORDS: dict[str, list[tuple[str, int]]] = {
    "identity": [("passport", 3), ("ghana card", 3), ("national identification", 3), ("national id", 3), ("driver's licen", 3), ("drivers licen", 3), ("driving licen", 3), ("voter", 2), ("birth certificate", 3), ("residence permit", 3), ("visa", 2), ("ecowas", 2), ("nationality", 2), ("surname", 1), ("given names", 2), ("passeport", 3), ("identite", 3), ("identidad", 3), ("permis de conduire", 3), ("pasaporte", 3), ("documento nacional", 3), ("bilhete de identidade", 3), ("reisepass", 3), ("personalausweis", 3)],
    "vehicle": [("roadworthy", 3), ("dvla", 3), ("vehicle", 2), ("chassis", 3), ("registration no", 1), ("motor insurance", 3), ("engine no", 2)],
    "health": [("prescription", 3), ("hospital", 2), ("clinic", 2), ("patient", 2), ("diagnosis", 3), ("nhis", 3), ("health insurance", 3), ("laboratory", 2), ("vaccin", 3), ("dosage", 2), ("ordonnance", 3), ("receta", 2), ("rezept", 3)],
    "home": [("tenancy", 3), ("lease", 3), ("landlord", 3), ("tenant", 3), ("premises", 2), ("rent", 1), ("property", 1), ("contrat de bail", 3), ("locataire", 3), ("bailleur", 3), ("arrendamiento", 3), ("arrendamento", 3), ("mietvertrag", 3)],
    "finance": [("invoice", 3), ("receipt", 3), ("bank statement", 3), ("account number", 2), ("amount due", 3), ("total", 1), ("subtotal", 2), ("vat", 1), ("tax", 1), ("ghs", 1), ("gh₵", 1), ("bill", 1), ("payment", 1), ("balance", 1), ("facture", 3), ("recu", 2), ("factura", 3), ("fatura", 3), ("recibo", 3), ("rechnung", 3), ("quittung", 3)],
    "education": [("transcript", 3), ("university", 2), ("semester", 2), ("student", 2), ("tuition", 3), ("certificate of", 1), ("degree", 2), ("school", 1), ("admission", 2), ("grade", 1)],
    "work": [("payslip", 3), ("pay slip", 3), ("employment", 3), ("employer", 2), ("employee", 2), ("offer letter", 3), ("salary", 2), ("appointment letter", 3)],
}


def guess_category(text: str, file_name: str = "") -> str | None:
    """The category whose words appear most, if the evidence is clear."""
    haystack = fold(f"{file_name}\n{text[:20000]}")
    scores = {cat: sum(w for word, w in words if word in haystack) for cat, words in CATEGORY_WORDS.items()}
    ranked = sorted(scores.items(), key=lambda kv: kv[1], reverse=True)
    (best, top), (_, second) = ranked[0], ranked[1]
    if top >= 3 and top >= second + 2:
        return best
    return None
