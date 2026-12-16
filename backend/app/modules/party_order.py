"""Party Order (doc-designer document 202): TrnHdrPORD/TrnDtlPORD — a banquet/function booking
with item-based lines and GST totals (GRSSAMT/CGSTAMT/SGSTAMT/TOT), all via docdesigner formulas."""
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

router = APIRouter(prefix="/api/party-order", tags=["Party Order"])
PO = need_module("party-order")


@router.get("")
def party_rows(start: dt.date | None = None, end: dt.date | None = None, _: dict = Depends(PO)) -> dict[str, Any]:
    end = end or dt.date.today() + dt.timedelta(days=60)
    start = start or dt.date.today() - dt.timedelta(days=29)
    with read() as c:
        data = rows(c, """SELECT PORDID, PORDNO, PORDDate, Name, PHNO, MBLNO, NoOfPax, FNDT, FNTIME, PCAT,
                                 GRSSAMT, CGSTAMT, SGSTAMT, OTHAMT, TOT, ORDTKN, AddedBy, ISNULL(Cancelled,'N') Cancelled
                          FROM TrnHdrPORD WHERE PORDDate BETWEEN :a AND :b ORDER BY PORDID DESC""", a=start, b=end)
    return {"start": start, "end": end, "rows": data, "total": money(sum(r["TOT"] or 0 for r in data if (r["Cancelled"] or "N") != "Y"))}


@router.get("/{pord_id}")
def party_detail(pord_id: int, _: dict = Depends(PO)) -> dict[str, Any]:
    with read() as c:
        h = one(c, "SELECT * FROM TrnHdrPORD WHERE PORDID=:i", i=pord_id)
        if not h:
            raise HTTPException(404, "Not found")
        d = rows(c, """SELECT d.*, i.ItemName FROM TrnDtlPORD d JOIN MstItem i ON i.ItemID=d.ItemID
                       WHERE d.PORDID=:i ORDER BY d.SlNo""", i=pord_id)
    return {"header": h, "lines": d}


class PLine(BaseModel):
    itemId: int
    qty: float = Field(gt=0)
    rate: float = Field(ge=0)


class PartyIn(BaseModel):
    name: str = Field(default="", max_length=100)
    address: str = Field(default="", max_length=200)
    kindAttn: str = Field(default="", max_length=50)
    phone: str = Field(default="", max_length=20)
    mobile: str = Field(default="", max_length=20)
    landmark: str = Field(default="", max_length=100)
    funDate: dt.date
    funTime: str = Field(default="", max_length=20)
    priceCat: str = Field(default="", max_length=20)
    noOfPax: int = Field(default=0, ge=0)
    orderTakenBy: str = Field(default="", max_length=50)
    noOfWaiters: float = Field(default=0, ge=0)
    cgstPer: float = Field(default=0, ge=0)
    sgstPer: float = Field(default=0, ge=0)
    otherAmt: float = Field(default=0)
    remarks1: str = Field(default="", max_length=250)
    remarks2: str = Field(default="", max_length=250)
    remarks3: str = Field(default="", max_length=250)
    lines: list[PLine]


def _detail(doc, body: PartyIn) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    det = [{"ItemID": l.itemId, "SVTPRODQTY": l.qty, "ITEMRATE": l.rate} for l in body.lines]
    hdr = compute(doc["fields"], {
        "KINDATTN": body.kindAttn, "PHNO": body.phone, "MBLNO": body.mobile, "LANDMRK": body.landmark,
        "FNDT": body.funDate, "FNTIME": body.funTime, "PCAT": body.priceCat,
        "ORDTKN": body.orderTakenBy, "NOWTR": body.noOfWaiters, "RMKS1": body.remarks1, "RMKS2": body.remarks2, "RMKS3": body.remarks3,
        "CGSTPER": body.cgstPer, "SGSTPER": body.sgstPer, "OTHAMT": body.otherAmt,
    }, det)
    return det, hdr


def _insert_lines(c, pord_id: int, det: list[dict[str, Any]]) -> None:
    for sl, d in enumerate(det, start=1):
        execute(c, """INSERT INTO TrnDtlPORD (PORDID, SlNo, ItemID, ItemSlNO, PORDQty, ShortClosed, ITEMRATE, AMOUNT)
                      VALUES (:p, :s, :i, :s, :q, 'N', :r, :a)""",
                p=pord_id, s=sl, i=d["ItemID"], q=d["SVTPRODQTY"], r=d["ITEMRATE"], a=d.get("AMOUNT", 0))


@router.post("")
def post_party(body: PartyIn, user: dict = Depends(PO)) -> dict[str, Any]:
    if not body.lines:
        raise HTTPException(400, "Add at least one item")
    if not body.name.strip():
        raise HTTPException(400, "Guest / party name is required")
    with write() as c:
        doc = get_doc(c, ops.PARTY_ORDER_DOC)
        det, hdr = _detail(doc, body)
        no = numbering.next_simple_no(c, "TrnHdrPORD", "PORDNO")
        pid = scalar(c, """INSERT INTO TrnHdrPORD (PORDNO, Prefix, PrintPORDNO, PORDDate, Authorised, Cancelled, AddedBy, AddedOn,
                                                    Name, Address, KINDATTN, PHNO, MBLNO, LANDMRK, FNDT, FNTIME, PCAT, NoOfPax,
                                                    ORDTKN, NOWTR, RMKS1, RMKS2, RMKS3, GRSSAMT, CGSTPER, CGSTAMT, SGSTPER, SGSTAMT, OTHAMT, TOT)
                           OUTPUT INSERTED.PORDID
                           VALUES (:no, '', :pno, :d, 'Y', 'N', :by, :on,
                                   :nm, :ad, :ka, :ph, :mb, :lm, :fd, :ft, :pc, :np,
                                   :ot, :nw, :r1, :r2, :r3, :grs, :cgp, :cga, :sgp, :sga, :oth, :tot)""",
                    no=str(no), pno=str(no), d=today(), by=ops.added_by(user), on=now(),
                    nm=body.name[:100], ad=body.address[:200], ka=body.kindAttn[:50], ph=body.phone[:20], mb=body.mobile[:20],
                    lm=body.landmark[:100], fd=body.funDate, ft=body.funTime[:20], pc=body.priceCat[:20], np=body.noOfPax,
                    ot=body.orderTakenBy[:50], nw=body.noOfWaiters, r1=body.remarks1[:250], r2=body.remarks2[:250], r3=body.remarks3[:250],
                    grs=hdr.get("GRSSAMT", 0), cgp=body.cgstPer, cga=hdr.get("CGSTAMT", 0), sgp=body.sgstPer, sga=hdr.get("SGSTAMT", 0),
                    oth=body.otherAmt, tot=hdr.get("TOT", 0))
        _insert_lines(c, pid, det)
        ops.audit(c, user, "party.create", "TrnHdrPORD", pid, f"no {no}")
    return {"pordId": pid, "pordNo": no, "totals": {"GRSSAMT": hdr.get("GRSSAMT"), "TOT": hdr.get("TOT")}}


@router.put("/{pord_id}")
def put_party(pord_id: int, body: PartyIn, user: dict = Depends(PO)) -> dict[str, Any]:
    if not body.lines:
        raise HTTPException(400, "Add at least one item")
    with write() as c:
        h = one(c, "SELECT PORDDate, Cancelled FROM TrnHdrPORD WHERE PORDID=:i", i=pord_id)
        if not h:
            raise HTTPException(404, "Not found")
        if (h["Cancelled"] or "N") == "Y":
            raise HTTPException(409, "This order is cancelled")
        doc = get_doc(c, ops.PARTY_ORDER_DOC)
        det, hdr = _detail(doc, body)
        execute(c, "DELETE FROM TrnDtlPORD WHERE PORDID=:i", i=pord_id)
        _insert_lines(c, pord_id, det)
        execute(c, """UPDATE TrnHdrPORD SET Name=:nm, Address=:ad, KINDATTN=:ka, PHNO=:ph, MBLNO=:mb, LANDMRK=:lm,
                                            FNDT=:fd, FNTIME=:ft, PCAT=:pc, NoOfPax=:np, ORDTKN=:ot, NOWTR=:nw,
                                            RMKS1=:r1, RMKS2=:r2, RMKS3=:r3, GRSSAMT=:grs, CGSTPER=:cgp, CGSTAMT=:cga,
                                            SGSTPER=:sgp, SGSTAMT=:sga, OTHAMT=:oth, TOT=:tot, EditedBy=:by, EditedOn=:on
                      WHERE PORDID=:i""",
                i=pord_id, nm=body.name[:100], ad=body.address[:200], ka=body.kindAttn[:50], ph=body.phone[:20], mb=body.mobile[:20],
                lm=body.landmark[:100], fd=body.funDate, ft=body.funTime[:20], pc=body.priceCat[:20], np=body.noOfPax,
                ot=body.orderTakenBy[:50], nw=body.noOfWaiters, r1=body.remarks1[:250], r2=body.remarks2[:250], r3=body.remarks3[:250],
                grs=hdr.get("GRSSAMT", 0), cgp=body.cgstPer, cga=hdr.get("CGSTAMT", 0), sgp=body.sgstPer, sga=hdr.get("SGSTAMT", 0),
                oth=body.otherAmt, tot=hdr.get("TOT", 0), by=ops.added_by(user), on=now())
        ops.audit(c, user, "party.update", "TrnHdrPORD", pord_id)
    return {"pordId": pord_id, "totals": {"GRSSAMT": hdr.get("GRSSAMT"), "TOT": hdr.get("TOT")}}


class CancelIn(BaseModel):
    reason: str = Field(default="", max_length=180)


@router.post("/{pord_id}/cancel")
def cancel_party(pord_id: int, body: CancelIn, user: dict = Depends(PO)) -> dict[str, Any]:
    with write() as c:
        n = execute(c, "UPDATE TrnHdrPORD SET Cancelled='Y', EditedBy=:by, EditedOn=:on WHERE PORDID=:i AND ISNULL(Cancelled,'N')<>'Y'",
                    i=pord_id, by=ops.added_by(user), on=now())
        if not n:
            raise HTTPException(404, "Not found or already cancelled")
        ops.audit(c, user, "party.cancel", "TrnHdrPORD", pord_id, body.reason[:180])
    return {"ok": True}
