"""Date labels and month names in French, Spanish, Portuguese and German."""

from lifepilot_documents.findings import find_dates, fold, guess_category
from lifepilot_documents.reader import choose_languages


def kinds(text: str, order: str = "DMY") -> list[tuple[str, str]]:
    return [(f.kind, f.date) for f in find_dates(text, order)]


def test_fold_removes_accents_and_curly_quotes():
    assert fold("Date d’Échéance") == "date d'echeance"


def test_french_identity_card_with_accents_lost_by_ocr():
    text = """REPUBLIQUE FRANCAISE
CARTE NATIONALE D'IDENTITE
Ne(e) le : 04 juin 1998
Date de delivrance : 1er fevrier 2021
Date d'expiration
31 janvier 2031
"""
    found = kinds(text)
    assert ("expiry", "2031-01-31") in found
    assert ("issue", "2021-02-01") in found
    assert all(d != "1998-06-04" for _, d in found), "date of birth left out"
    assert guess_category(text) == "identity"


def test_french_invoice_due_date_with_accents():
    found = kinds("FACTURE N° 2026-114\nDate de facture : 02/12/2026\nÉchéance : 31 décembre 2026")
    assert ("due", "2026-12-31") in found
    assert ("issue", "2026-12-02") in found


def test_french_lease_range_uses_au():
    found = kinds("Le bail court du 1er janvier 2026 au 31 décembre 2026.")
    assert ("renewal", "2026-12-31") in found


def test_french_first_of_the_month_misread_by_ocr():
    found = kinds("Le bail court du ler janvier 2026 au 31 décembre 2026.")
    assert ("start", "2026-01-01") in found or ("date", "2026-01-01") in found
    assert ("renewal", "2026-12-31") in found
    assert kinds("Valable jusqu'au Ier mars 2030") == [("expiry", "2030-03-01")]


def test_spanish_long_dates_with_de():
    found = kinds("Fecha de expedición: 12 de marzo de 2021\nVálido hasta: 11 de marzo de 2031")
    assert ("issue", "2021-03-12") in found
    assert ("expiry", "2031-03-11") in found


def test_portuguese_bill_and_id():
    assert ("due", "2026-12-10") in kinds("Fatura de eletricidade\nVencimento: 10/12/2026")
    assert ("expiry", "2030-07-05") in kinds("Bilhete de identidade\nVálido até 05 julho 2030")
    assert ("expiry", "2029-10-01") in kinds("Validade: 01 OUT 2029")


def test_german_dates_with_a_dot_after_the_day():
    found = kinds("Reisepass\nAusgestellt am 3. März 2022\nGültig bis 2. März 2032\nGeburtsdatum 14. Mai 1990")
    assert ("issue", "2022-03-03") in found
    assert ("expiry", "2032-03-02") in found
    assert all(d != "1990-05-14" for _, d in found), "date of birth left out"
    assert ("due", "2027-01-15") in kinds("Rechnung\nZahlbar bis 15.01.2027")


def test_english_still_works_alongside():
    assert kinds("Date of expiry: 14 MAR 2031") == [("expiry", "2031-03-14")]


def test_choose_languages_keeps_only_installed_ones():
    assert choose_languages(["eng", "fra"], ["eng", "fra", "deu"], "eng") == "eng+fra"
    assert choose_languages(["eng", "yor"], ["eng", "fra"], "eng") == "eng"
    assert choose_languages(["yor"], ["eng"], "eng") == "eng", "falls back when none is installed"
    assert choose_languages(None, ["eng"], "eng") == "eng"
    assert choose_languages(["fra"], [], "eng") == "fra", "trusts the request when the list is unknown"
