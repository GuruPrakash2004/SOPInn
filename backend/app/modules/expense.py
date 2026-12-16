"""Expense Entry (doc-designer document 205): TrnHdrEXP/TrnDtlEXP, lines against the expense
ledger master MstLed (field LEDID, already wired as a designer combo)."""
from __future__ import annotations

import datetime as dt
from collections import defaultdict
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..db.engine import execute, now, one, read, rows, scalar, today, write
from ..docdesigner import numbering
from ..docdesigner.formula import compute, money
from ..docdesigner.registry import get_doc
from ..security import need_module
from . import ops

router = APIRouter(prefix="/api/expense", tags=["Expense Entry"])
EX = need_module("expense-entry")


@router.get("")
def expense_rows(start: dt.date | None = None, end: dt.date | None = None, _: dict = Depends(EX)) -> dict[str, Any]:
    end = end or dt.date.today()
    start = start or end - dt.timedelta(days=29)
    with read() as c:
        data = rows(c, """SELECT h.EXPID, h.EXPNO, h.EXPDate, h.OUTLET, h.BILLEDBY, h.REFNO, h.RMKS1, h.AddedBy, h.TOTEXPAMT,
                                 ISNULL(h.Cancelled,'N') Cancelled, d.EXPDtlID, d.LEDID, l.LedCode, d.LEDAMT, d.RMKS
                          FROM TrnHdrEXP h JOIN TrnDtlEXP d ON d.EXPID=h.EXPID LEFT JOIN MstLed l ON l.LedID=d.LEDID
                          WHERE h.EXPDate BETWEEN :a AND :b ORDER BY h.EXPID DESC""", a=start, b=end)
    ledgers: dict[str, float] = defaultdict(float)
    for d in data:
        if (d["Cancelled"] or "N") != "Y":
            ledgers[d["LedCode"] or "Other"] += d["LEDAMT"] or 0
    return {"start": start, "end": end, "rows": data,
            "byLedger": sorted(({"ledger": k, "value": money(v)} for k, v in ledgers.items()), key=lambda r: -r["value"]),
            "total": money(sum(ledgers.values()))}


@router.get("/{exp_id}")
def expense_detail(exp_id: int, _: dict = Depends(EX)) -> dict[str, Any]:
    with read() as c:
        h = one(c, "SELECT * FROM TrnHdrEXP WHERE EXPID=:i", i=exp_id)
        if not h:
            raise HTTPException(404, "Not found")
        d = rows(c, """SELECT d.*, l.LedCode FROM TrnDtlEXP d LEFT JOIN MstLed l ON l.LedID=d.LEDID
                       WHERE d.EXPID=:i ORDER BY d.SlNo""", i=exp_id)
    return {"header": h, "lines": d}


class ELine(BaseModel):
    ledId: int
    amount: float = Field(gt=0)
    note: str = Field(default="", max_length=180)


class ExpenseIn(BaseModel):
    outlet: str = Field(default="", max_length=25)
    billedBy: str = Field(default="", max_length=50)
    refNo: str = Field(default="", max_length=25)
    remarks: str = Field(default="", max_length=250)
    lines: list[ELine]


def _detail(doc, body: ExpenseIn) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    det = [{"LEDID": l.ledId, "LEDAMT": l.amount, "RMKS": l.note[:250]} for l in body.lines]
    hdr = compute(doc["fields"], {"OUTLET": body.outlet, "BILLEDBY": body.billedBy, "REFNO": body.refNo, "RMKS1": body.remarks}, det)
    return det, hdr


@router.post("")
def post_expense(body: ExpenseIn, user: dict = Depends(EX)) -> dict[str, Any]:
    if not body.lines:
        raise HTTPException(400, "Add at least one expense line")
    with write() as c:
        doc = get_doc(c, ops.EXPENSE_DOC)
        det, hdr = _detail(doc, body)
        no = numbering.next_simple_no(c, "TrnHdrEXP", "EXPNO")
        eid = _insert_header(c, no, body, hdr, user)
        _insert_lines(c, eid, det)
        ops.audit(c, user, "expense.create", "TrnHdrEXP", eid, f"no {no}")
    return {"expId": eid, "expNo": no, "totals": {"TOTEXPAMT": hdr.get("TOTEXPAMT")}}


def _insert_header(c, no: int, body: ExpenseIn, hdr: dict[str, Any], user: dict[str, Any]) -> int:
    return scalar(c, """INSERT INTO TrnHdrEXP (EXPNO, Prefix, PrintEXPNO, EXPDate, Authorised, Cancelled, AddedBy, AddedOn,
                                                 OUTLET, BILLEDBY, REFNO, RMKS1, TOTEXPAMT)
                          OUTPUT INSERTED.EXPID VALUES (:no, '', :pno, :d, 'Y', 'N', :by, :on, :ou, :bb, :rf, :rm, :ta)""",
                   no=str(no), pno=str(no), d=today(), by=ops.added_by(user), on=now(),
                   ou=body.outlet[:25], bb=body.billedBy[:50], rf=body.refNo[:25], rm=body.remarks[:250], ta=hdr.get("TOTEXPAMT", 0))


def _insert_lines(c, exp_id: int, det: list[dict[str, Any]]) -> None:
    for sl, d in enumerate(det, start=1):
        execute(c, """INSERT INTO TrnDtlEXP (EXPID, SlNo, ItemSlNO, LEDID, LEDAMT, RMKS)
                      VALUES (:e, :s, :s, :l, :a, :r)""", e=exp_id, s=sl, l=d["LEDID"], a=d["LEDAMT"], r=d["RMKS"])


class ExpenseEdit(BaseModel):
    outlet: str = Field(default="", max_length=25)
    billedBy: str = Field(default="", max_length=50)
    refNo: str = Field(default="", max_length=25)
    remarks: str = Field(default="", max_length=250)
    lines: list[ELine]


@router.put("/{exp_id}")
def put_expense(exp_id: int, body: ExpenseEdit, user: dict = Depends(EX)) -> dict[str, Any]:
    if not body.lines:
        raise HTTPException(400, "Add at least one expense line")
    with write() as c:
        h = one(c, "SELECT EXPDate, Cancelled FROM TrnHdrEXP WHERE EXPID=:i", i=exp_id)
        if not h:
            raise HTTPException(404, "Not found")
        if (h["Cancelled"] or "N") == "Y":
            raise HTTPException(409, "This entry is cancelled")
        if h["EXPDate"] != today():
            raise HTTPException(409, "Only same-day entries can be edited; cancel and re-enter instead")
        doc = get_doc(c, ops.EXPENSE_DOC)
        det, hdr = _detail(doc, ExpenseIn(**body.model_dump()))
        execute(c, "DELETE FROM TrnDtlEXP WHERE EXPID=:i", i=exp_id)
        _insert_lines(c, exp_id, det)
        execute(c, """UPDATE TrnHdrEXP SET OUTLET=:ou, BILLEDBY=:bb, REFNO=:rf, RMKS1=:rm, TOTEXPAMT=:ta,
                                           EditedBy=:by, EditedOn=:on WHERE EXPID=:i""",
                i=exp_id, ou=body.outlet[:25], bb=body.billedBy[:50], rf=body.refNo[:25], rm=body.remarks[:250],
                ta=hdr.get("TOTEXPAMT", 0), by=ops.added_by(user), on=now())
        ops.audit(c, user, "expense.update", "TrnHdrEXP", exp_id)
    return {"expId": exp_id, "totals": {"TOTEXPAMT": hdr.get("TOTEXPAMT")}}


class CancelIn(BaseModel):
    reason: str = Field(default="", max_length=180)


@router.post("/{exp_id}/cancel")
def cancel_expense(exp_id: int, body: CancelIn, user: dict = Depends(EX)) -> dict[str, Any]:
    with write() as c:
        n = execute(c, "UPDATE TrnHdrEXP SET Cancelled='Y', EditedBy=:by, EditedOn=:on WHERE EXPID=:i AND ISNULL(Cancelled,'N')<>'Y'",
                    i=exp_id, by=ops.added_by(user), on=now())
        if not n:
            raise HTTPException(404, "Not found or already cancelled")
        ops.audit(c, user, "expense.cancel", "TrnHdrEXP", exp_id, body.reason[:180])
    return {"ok": True}
