from lifepilot_documents.findings import find_dates, guess_category


def kinds(text: str, order: str = "DMY") -> list[tuple[str, str]]:
    return [(f.kind, f.date) for f in find_dates(text, order)]


def test_passport_page_with_labels_on_the_line_above():
    text = """REPUBLIC OF GHANA PASSPORT
Surname
MENSAH
Date of birth
04 JUN 1998
Date of issue / Date de délivrance
15 MAR /MARS 2021
Date of expiry / Date d'expiration
14 MAR /MARS 2031
"""
    found = kinds(text)
    assert ("expiry", "2031-03-14") in found
    assert ("issue", "2021-03-15") in found
    assert all(d != "1998-06-04" for _, d in found), "dates of birth are left out"
    assert found[0] == ("expiry", "2031-03-14"), "expiries come first"


def test_tenancy_term_range_and_rent_due():
    text = "This tenancy runs from 1st January 2026 to 31st December 2026.\nRent is payable by 05/01/2026 each year."
    found = kinds(text)
    assert ("renewal", "2026-12-31") in found
    assert ("start", "2026-01-01") in found
    assert ("due", "2026-01-05") in found


def test_numeric_dates_follow_the_users_order_unless_unambiguous():
    assert kinds("Expiry date: 03/04/2027") == [("expiry", "2027-04-03")]
    assert kinds("Expiry date: 03/04/2027", "MDY") == [("expiry", "2027-03-04")]
    assert kinds("Valid until 25/12/2027", "MDY") == [("expiry", "2027-12-25")]


def test_other_formats():
    assert kinds("Invoice date 2026-11-30\nDue date: December 14, 2026") == [("due", "2026-12-14"), ("issue", "2026-11-30")]
    assert kinds("EXP 12MAR31") == [("expiry", "2031-03-12")]
    assert kinds("Meeting notes from 4 Feb 2026") == [("start", "2026-02-04")]
    assert kinds("Signed 4 Feb 2026") == [("issue", "2026-02-04")]
    assert kinds("Received 4 Feb 2026") == [("date", "2026-02-04")]


def test_a_date_can_end_a_sentence():
    assert kinds("The first year's rent is payable by 20/12/2026.") == [("due", "2026-12-20")]
    assert kinds("This agreement is made on 15 December 2026 between") == [("issue", "2026-12-15")]


def test_ignores_impossible_dates_and_non_dates():
    assert kinds("Call 0244-123-456 or ref 31/02/2026, total 12.50.2") == []
    assert kinds("Version 1.2.3 of 2026") == []


def test_context_is_the_line_with_its_label():
    [f] = find_dates("Policy no. 88123\nExpiry date\n30 Jun 2027\n")
    assert f.context == "Expiry date 30 Jun 2027"


def test_category_guess_needs_clear_evidence():
    assert guess_category("REPUBLIC OF GHANA PASSPORT Surname Given names Nationality") == "identity"
    assert guess_category("TENANCY AGREEMENT between landlord and tenant") == "home"
    assert guess_category("Receipt no. 4411 Subtotal GHS 40.00 Total GHS 46.00") == "finance"
    assert guess_category("Hello world") is None
