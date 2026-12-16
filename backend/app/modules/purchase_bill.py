"""Purchase Bill (doc-designer document 215): TrnHdrPB/TrnDtlPB against a supplier (MstSupp).
SuppID is a plain header column, not a designer combo field, so it gets its own lookup endpoint."""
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

router = APIRouter(prefix="/api/purchase", tags=["Purchase Bill"])
PB = need_module("purchase-bill")


@router.get("/items")
def item_lookup(q: str = "", _: dict = Depends(PB)) -> list[dict[str, Any]]:
    with read() as c:
        return ops.item_search(c, q)


@router.get("/suppliers")
def supplier_lookup(q: str = "", _: dict = Depends(PB)) -> list[dict[str, Any]]:
    with read() as c:
        where, params = ["ISNULL(InActive,'N')<>'Y'"], {}
        if q:
            where.append("(SuppName LIKE :q OR SuppCode LIKE :q)")
            params["q"] = f"%{q}%"
        return rows(c, f"""SELECT TOP 50 SuppID, SuppCode, SuppName, GSTNO, MOBNO FROM MstSupp
                           WHERE {' AND '.join(where)} ORDER BY SuppName""", **params)


@router.get("")
def purchase_rows(start: dt.date | None = None, end: dt.date | None = None, _: dict = Depends(PB)) -> dict[str, Any]:
    end = end or dt.date.today()
    start = start or end - dt.timedelta(days=29)
    with read() as c:
        data = rows(c, """SELECT h.PBID, h.PBNO, h.PBDate, h.SuppID, s.SuppName, h.SUPPDOCNO, h.SUPPDOCDATE,
                                 h.TOTQTY, h.NETTOT, h.RMKS, h.AddedBy, ISNULL(h.Cancelled,'N') Cancelled
                          FROM TrnHdrPB h LEFT JOIN MstSupp s ON s.SuppID=h.SuppID
                          WHERE h.PBDate BETWEEN :a AND :b ORDER BY h.PBID DESC""", a=start, b=end)
    return {"start": start, "end": end, "rows": data, "total": money(sum(r["NETTOT"] or 0 for r in data if (r["Cancelled"] or "N") != "Y"))}


@router.get("/{pb_id}")
def purchase_detail(pb_id: int, _: dict = Depends(PB)) -> dict[str, Any]:
    with read() as c:
        h = one(c, "SELECT h.*, s.SuppName FROM TrnHdrPB h LEFT JOIN MstSupp s ON s.SuppID=h.SuppID WHERE h.PBID=:i", i=pb_id)
        if not h:
            raise HTTPException(404, "Not found")
        d = rows(c, """SELECT d.*, i.ItemName, u.UOMCode FROM TrnDtlPB d JOIN MstItem i ON i.ItemID=d.ItemID
                       LEFT JOIN MstUOM u ON u.UOMID=d.UOMID WHERE d.PBID=:i ORDER BY d.SlNo""", i=pb_id)
    return {"header": h, "lines": d}


class PBLine(BaseModel):
    itemId: int
    uomId: int | None = None
    qty: float = Field(gt=0)
    convFact: float = Field(default=1, gt=0)
    rate: float = Field(ge=0)


class PurchaseIn(BaseModel):
    supplierId: int
    addressId: int = Field(default=0)  # MstAddress.AddID; 0 = no alternate delivery address on file
    suppDocNo: str = Field(default="", max_length=25)
    suppDocDate: dt.date | None = None
    remarks: str = Field(default="", max_length=250)
    lines: list[PBLine]


def _detail(doc, body: PurchaseIn) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    det = [{"ItemID": l.itemId, "UOMID": l.uomId, "SVTPRODQTY": l.qty, "CONVFACT": l.convFact, "RATE": l.rate} for l in body.lines]
    hdr = compute(doc["fields"], {"SUPPDOCNO": body.suppDocNo, "SUPPDOCDATE": body.suppDocDate, "RMKS": body.remarks}, det)
    return det, hdr


def _insert_lines(c, pb_id: int, det: list[dict[str, Any]]) -> None:
    for sl, d in enumerate(det, start=1):
        execute(c, """INSERT INTO TrnDtlPB (PBID, SlNo, ItemID, UOMID, ItemSlNO, PBQty, ShortClosed, CONVFACT, RATE, NETAMT)
                      VALUES (:p, :s, :i, :u, :s, :q, 'N', :cf, :r, :a)""",
                p=pb_id, s=sl, i=d["ItemID"], u=d["UOMID"], q=d["SVTPRODQTY"], cf=d["CONVFACT"], r=d["RATE"], a=d.get("NETAMT", 0))


@router.post("")
def post_purchase(body: PurchaseIn, user: dict = Depends(PB)) -> dict[str, Any]:
    if not body.lines:
        raise HTTPException(400, "Add at least one item")
    with write() as c:
        if not scalar(c, "SELECT COUNT(*) FROM MstSupp WHERE SuppID=:s", s=body.supplierId):
            raise HTTPException(400, "Unknown supplier")
        doc = get_doc(c, ops.PURCHASE_BILL_DOC)
        det, hdr = _detail(doc, body)
        no = numbering.next_simple_no(c, "TrnHdrPB", "PBNO")
        pid = scalar(c, """INSERT INTO TrnHdrPB (PBNO, Prefix, PrintPBNO, PBDate, SuppID, AddID, Authorised, Cancelled, AddedBy, AddedOn,
                                                   SUPPDOCNO, SUPPDOCDATE, RMKS, TOTQTY, NETTOT)
                           OUTPUT INSERTED.PBID VALUES (:no, '', :pno, :d, :sp, :ad, 'Y', 'N', :by, :on, :sdn, :sdd, :rm, :tq, :nt)""",
                    no=str(no), pno=str(no), d=today(), sp=body.supplierId, ad=body.addressId, by=ops.added_by(user), on=now(),
                    sdn=body.suppDocNo[:25], sdd=body.suppDocDate, rm=body.remarks[:250], tq=hdr.get("TOTQTY", 0), nt=hdr.get("NETTOT", 0))
        _insert_lines(c, pid, det)
        ops.audit(c, user, "purchase.create", "TrnHdrPB", pid, f"no {no}")
    return {"pbId": pid, "pbNo": no, "totals": {"TOTQTY": hdr.get("TOTQTY"), "NETTOT": hdr.get("NETTOT")}}


@router.put("/{pb_id}")
def put_purchase(pb_id: int, body: PurchaseIn, user: dict = Depends(PB)) -> dict[str, Any]:
    if not body.lines:
        raise HTTPException(400, "Add at least one item")
    with write() as c:
        h = one(c, "SELECT PBDate, Cancelled FROM TrnHdrPB WHERE PBID=:i", i=pb_id)
        if not h:
            raise HTTPException(404, "Not found")
        if (h["Cancelled"] or "N") == "Y":
            raise HTTPException(409, "This bill is cancelled")
        if not scalar(c, "SELECT COUNT(*) FROM MstSupp WHERE SuppID=:s", s=body.supplierId):
            raise HTTPException(400, "Unknown supplier")
        doc = get_doc(c, ops.PURCHASE_BILL_DOC)
        det, hdr = _detail(doc, body)
        execute(c, "DELETE FROM TrnDtlPB WHERE PBID=:i", i=pb_id)
        _insert_lines(c, pb_id, det)
        execute(c, """UPDATE TrnHdrPB SET SuppID=:sp, AddID=:ad, SUPPDOCNO=:sdn, SUPPDOCDATE=:sdd, RMKS=:rm, TOTQTY=:tq, NETTOT=:nt,
                                         EditedBy=:by, EditedOn=:on WHERE PBID=:i""",
                i=pb_id, sp=body.supplierId, ad=body.addressId, sdn=body.suppDocNo[:25], sdd=body.suppDocDate, rm=body.remarks[:250],
                tq=hdr.get("TOTQTY", 0), nt=hdr.get("NETTOT", 0), by=ops.added_by(user), on=now())
        ops.audit(c, user, "purchase.update", "TrnHdrPB", pb_id)
    return {"pbId": pb_id, "totals": {"TOTQTY": hdr.get("TOTQTY"), "NETTOT": hdr.get("NETTOT")}}


class CancelIn(BaseModel):
    reason: str = Field(default="", max_length=180)


@router.post("/{pb_id}/cancel")
def cancel_purchase(pb_id: int, body: CancelIn, user: dict = Depends(PB)) -> dict[str, Any]:
    with write() as c:
        n = execute(c, "UPDATE TrnHdrPB SET Cancelled='Y', EditedBy=:by, EditedOn=:on WHERE PBID=:i AND ISNULL(Cancelled,'N')<>'Y'",
                    i=pb_id, by=ops.added_by(user), on=now())
        if not n:
            raise HTTPException(404, "Not found or already cancelled")
        ops.audit(c, user, "purchase.cancel", "TrnHdrPB", pb_id, body.reason[:180])
    return {"ok": True}
