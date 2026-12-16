"""Production Issue Entry (doc-designer document 213): TrnHdrPISS/TrnDtlPISS — raw material
issued from store to kitchen production, structurally identical to Food Wastage (doc 206)."""
from __future__ import annotations

import datetime as dt
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..db.engine import execute, now, one, read, rows, scalar, today, write
from ..docdesigner import numbering
from ..docdesigner.formula import compute, money
from ..docdesigner.registry import get_doc
from ..security import need_module
from . import ops

router = APIRouter(prefix="/api/production-issue", tags=["Production Issue"])
PI = need_module("production-issue")


@router.get("/items")
def item_lookup(q: str = "", _: dict = Depends(PI)) -> list[dict[str, Any]]:
    with read() as c:
        return ops.item_search(c, q)


@router.get("")
def issue_rows(start: dt.date | None = None, end: dt.date | None = None, _: dict = Depends(PI)) -> dict[str, Any]:
    end = end or dt.date.today()
    start = start or end - dt.timedelta(days=29)
    with read() as c:
        data = rows(c, """SELECT h.PISSID, h.PISSNO, h.PISSDate, h.REFNO, h.REFDT, h.RMKS1, h.TOTQTY, h.AddedBy,
                                 ISNULL(h.Cancelled,'N') Cancelled, d.PISSDtlID, d.ItemID, i.ItemName, d.PISSQty, d.RMKS, u.UOMCode
                          FROM TrnHdrPISS h JOIN TrnDtlPISS d ON d.PISSID=h.PISSID JOIN MstItem i ON i.ItemID=d.ItemID
                          LEFT JOIN MstUOM u ON u.UOMID=d.UOMID
                          WHERE h.PISSDate BETWEEN :a AND :b ORDER BY h.PISSID DESC""", a=start, b=end)
    return {"start": start, "end": end, "rows": data,
            "total": money(sum(r["PISSQty"] or 0 for r in data if (r["Cancelled"] or "N") != "Y"))}


@router.get("/{piss_id}")
def issue_detail(piss_id: int, _: dict = Depends(PI)) -> dict[str, Any]:
    with read() as c:
        h = one(c, "SELECT * FROM TrnHdrPISS WHERE PISSID=:i", i=piss_id)
        if not h:
            raise HTTPException(404, "Not found")
        d = rows(c, """SELECT d.*, i.ItemName, u.UOMCode FROM TrnDtlPISS d JOIN MstItem i ON i.ItemID=d.ItemID
                       LEFT JOIN MstUOM u ON u.UOMID=d.UOMID WHERE d.PISSID=:i ORDER BY d.SlNo""", i=piss_id)
    return {"header": h, "lines": d}


class ILine(BaseModel):
    itemId: int
    uomId: int | None = None
    qty: float = Field(gt=0)
    note: str = Field(default="", max_length=180)


class IssueIn(BaseModel):
    refNo: str = Field(default="", max_length=25)
    refDate: dt.date | None = None
    remarks: str = Field(default="", max_length=250)
    lines: list[ILine]


def _detail(doc, body: IssueIn) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    det = [{"ItemID": l.itemId, "UOMID": l.uomId, "SVTPRODQTY": l.qty, "RMKS": l.note[:250]} for l in body.lines]
    hdr = compute(doc["fields"], {"REFNO": body.refNo, "REFDT": body.refDate, "RMKS1": body.remarks}, det)
    return det, hdr


def _insert_lines(c, piss_id: int, det: list[dict[str, Any]]) -> None:
    for sl, d in enumerate(det, start=1):
        execute(c, """INSERT INTO TrnDtlPISS (PISSID, SlNo, ItemID, UOMID, ItemSlNO, PISSQty, ShortClosed, RMKS)
                      VALUES (:p, :s, :i, :u, :s, :q, 'N', :r)""",
                p=piss_id, s=sl, i=d["ItemID"], u=d["UOMID"], q=d["SVTPRODQTY"], r=d["RMKS"])


@router.post("")
def post_issue(body: IssueIn, user: dict = Depends(PI)) -> dict[str, Any]:
    if not body.lines:
        raise HTTPException(400, "Add at least one item")
    with write() as c:
        doc = get_doc(c, ops.PRODUCTION_ISSUE_DOC)
        det, hdr = _detail(doc, body)
        no = numbering.next_simple_no(c, "TrnHdrPISS", "PISSNO")
        pid = scalar(c, """INSERT INTO TrnHdrPISS (PISSNO, Prefix, PrintPISSNO, PISSDate, Authorised, Cancelled, AddedBy, AddedOn,
                                                    REFNO, REFDT, RMKS1, TOTQTY)
                           OUTPUT INSERTED.PISSID VALUES (:no, '', :pno, :d, 'Y', 'N', :by, :on, :rf, :rd, :rm, :tq)""",
                    no=str(no), pno=str(no), d=today(), by=ops.added_by(user), on=now(),
                    rf=body.refNo[:25], rd=body.refDate, rm=body.remarks[:250], tq=hdr.get("TOTQTY", 0))
        _insert_lines(c, pid, det)
        ops.audit(c, user, "production_issue.create", "TrnHdrPISS", pid, f"no {no}")
    return {"pissId": pid, "pissNo": no, "totals": {"TOTQTY": hdr.get("TOTQTY")}}


@router.put("/{piss_id}")
def put_issue(piss_id: int, body: IssueIn, user: dict = Depends(PI)) -> dict[str, Any]:
    if not body.lines:
        raise HTTPException(400, "Add at least one item")
    with write() as c:
        h = one(c, "SELECT PISSDate, Cancelled FROM TrnHdrPISS WHERE PISSID=:i", i=piss_id)
        if not h:
            raise HTTPException(404, "Not found")
        if (h["Cancelled"] or "N") == "Y":
            raise HTTPException(409, "This entry is cancelled")
        if h["PISSDate"] != today():
            raise HTTPException(409, "Only same-day entries can be edited; cancel and re-enter instead")
        doc = get_doc(c, ops.PRODUCTION_ISSUE_DOC)
        det, hdr = _detail(doc, body)
        execute(c, "DELETE FROM TrnDtlPISS WHERE PISSID=:i", i=piss_id)
        _insert_lines(c, piss_id, det)
        execute(c, "UPDATE TrnHdrPISS SET REFNO=:rf, REFDT=:rd, RMKS1=:rm, TOTQTY=:tq, EditedBy=:by, EditedOn=:on WHERE PISSID=:i",
                i=piss_id, rf=body.refNo[:25], rd=body.refDate, rm=body.remarks[:250], tq=hdr.get("TOTQTY", 0), by=ops.added_by(user), on=now())
        ops.audit(c, user, "production_issue.update", "TrnHdrPISS", piss_id)
    return {"pissId": piss_id, "totals": {"TOTQTY": hdr.get("TOTQTY")}}


class CancelIn(BaseModel):
    reason: str = Field(default="", max_length=180)


@router.post("/{piss_id}/cancel")
def cancel_issue(piss_id: int, body: CancelIn, user: dict = Depends(PI)) -> dict[str, Any]:
    with write() as c:
        n = execute(c, "UPDATE TrnHdrPISS SET Cancelled='Y', EditedBy=:by, EditedOn=:on WHERE PISSID=:i AND ISNULL(Cancelled,'N')<>'Y'",
                    i=piss_id, by=ops.added_by(user), on=now())
        if not n:
            raise HTTPException(404, "Not found or already cancelled")
        ops.audit(c, user, "production_issue.cancel", "TrnHdrPISS", piss_id, body.reason[:180])
    return {"ok": True}
