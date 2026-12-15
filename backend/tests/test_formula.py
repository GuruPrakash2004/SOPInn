"""Formula engine unit tests (no database)."""
from app.docdesigner.formula import FormulaError, compute, evaluate, money, refs
from app.docdesigner.numbering import format_doc_no, print_kot_no

import datetime as dt
import pytest

INVOICE_FIELDS = [  # doc 200 as stored in UtlDocDsgrFlds
    {"code": "TOTBASICAMT", "section": "Header", "order": 3, "formula": "SVTCOLSUM(#SVTPRODAMOUNT#)", "default": None},
    {"code": "BARTOT", "section": "Header", "order": 4, "formula": "SVTCOLSUMGROUP(#SVTPRODAMOUNT#, #BCATID#, 2)", "default": None},
    {"code": "FOODTOT", "section": "Header", "order": 5, "formula": "SVTCOLSUMGROUP(#SVTPRODAMOUNT#, #BCATID#, 1)", "default": None},
    {"code": "CGSTPER", "section": "Header", "order": 6, "formula": None, "default": "2.5"},
    {"code": "CGSTAMT", "section": "Header", "order": 7, "formula": "#CGSTPER# * #FOODTOT#/100", "default": None},
    {"code": "SGSTPER", "section": "Header", "order": 8, "formula": None, "default": "2.5"},
    {"code": "SGSTAMT", "section": "Header", "order": 9, "formula": "#SGSTPER# * #FOODTOT#/100", "default": None},
    {"code": "TOTALVAL", "section": "Header", "order": 10, "formula": "#TOTBASICAMT#+ #CGSTAMT# + #SGSTAMT#", "default": None},
    {"code": "DISCAMT", "section": "Header", "order": 12, "formula": "#TOTBASICAMT# * #DISCPER# / 100", "default": None},
    {"code": "SUBTOT", "section": "Header", "order": 13, "formula": "#TOTALVAL#  -  #DISCAMT# ", "default": None},
    {"code": "RNDOFFAMT", "section": "Header", "order": 14, "formula": "SVTROUNDOFFAMT(#SUBTOT#)", "default": None},
    {"code": "INVVALUE", "section": "Header", "order": 15, "formula": "#SUBTOT#  + #RNDOFFAMT# ", "default": None},
    {"code": "CASHAMT", "section": "Header", "order": 17, "formula": "#INVVALUE#   -  #CARDAMT#  ", "default": None},
]


def test_legacy_bill_183415():
    # real invoice 26/BIL-17060: food 3385, no bar -> 3554.26 rounded to 3554
    lines = [{"SVTPRODAMOUNT": a, "BCATID": 1} for a in (580, 290, 250, 420, 70, 350, 280, 390, 195, 210, 340, 10)]
    h = compute(INVOICE_FIELDS, {"DISCPER": 0, "CARDAMT": 0}, lines)
    assert h["TOTBASICAMT"] == 3385 and h["FOODTOT"] == 3385 and h["BARTOT"] == 0
    assert h["CGSTAMT"] == 84.63 and h["SGSTAMT"] == 84.63
    assert h["TOTALVAL"] == 3554.26 and h["RNDOFFAMT"] == -0.26 and h["INVVALUE"] == 3554 and h["CASHAMT"] == 3554


def test_bar_items_are_not_taxed():
    # real invoice 26/BIL-17059: food 665, bar 60 -> 758
    h = compute(INVOICE_FIELDS, {"DISCPER": 0, "CARDAMT": 0},
                [{"SVTPRODAMOUNT": 665, "BCATID": 1}, {"SVTPRODAMOUNT": 60, "BCATID": 2}])
    assert h["FOODTOT"] == 665 and h["BARTOT"] == 60 and h["CGSTAMT"] == 16.63 and h["INVVALUE"] == 758


def test_discount_and_card_split():
    h = compute(INVOICE_FIELDS, {"DISCPER": 10, "CARDAMT": 500}, [{"SVTPRODAMOUNT": 1000, "BCATID": 1}])
    assert h["DISCAMT"] == 100 and h["SUBTOT"] == 950 and h["INVVALUE"] == 950 and h["CASHAMT"] == 450


def test_detail_formula_and_round50():
    fields = [{"code": "AMOUNT", "section": "Detail", "order": 2, "formula": "#SVTPRODQTY# *  #ITEMRATE# "},
              {"code": "GRSSAMT", "section": "Total", "order": 15, "formula": "SVTCOLSUM(#AMOUNT#)"},
              {"code": "R", "section": "Total", "order": 16, "formula": "SVTROUND50(#GRSSAMT# + 0.2)"}]
    det = [{"SVTPRODQTY": 3, "ITEMRATE": 12.5}, {"SVTPRODQTY": 2, "ITEMRATE": 10}]
    h = compute(fields, {}, det)
    assert det[0]["AMOUNT"] == 37.5 and h["GRSSAMT"] == 57.5 and h["R"] == 57.5


def test_money_half_up():
    assert money(84.625) == 84.63 and money(2.5, 0) == 3 and money(-0.255) == -0.26


def test_formula_rejects_code():
    for bad in ("__import__('os').system('x')", "#A#.real", "open('x')", "[1,2]", "#A# if 1 else 2"):
        with pytest.raises(FormulaError):
            evaluate(bad, {})


def test_refs():
    assert refs("#a# + #B#*2") == {"A", "B"}


def test_numbers():
    assert format_doc_no("<<5>>/,<<2>>-,<<7>>,,,,,,,,,,", {5: "26", 2: "BIL", 7: 17061}) == "26/BIL-17061"
    assert print_kot_no(dt.date(2026, 12, 14), 6) == "141226-6"
