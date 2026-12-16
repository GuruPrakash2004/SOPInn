"""Stock Control (basic): recipes (BOM), reorder watch, food wastage (doc-designer document 206)."""
from __future__ import annotations

import datetime as dt
from collections import defaultdict
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..db.engine import execute, now, one, read, rows, scalar, today, write
from ..docdesigner.formula import compute, money
from ..docdesigner.registry import get_doc
from ..security import need_module
from . import ops

router = APIRouter(prefix="/api/stock", tags=["Stock Control"])
SC = need_module("stock-control")


@router.get("/wastage/items")
def wastage_items(q: str = "", _: dict = Depends(SC)) -> list[dict[str, Any]]:
    with read() as c:
        return ops.item_search(c, q)


@router.get("/bom")
def bom(_: dict = Depends(SC)) -> list[dict[str, Any]]:
    with read() as c:
        hdr = rows(c, """SELECT h.BOMID, h.BOMItemID, i.ItemName, h.HRemarks, h.BOMDate, p.ITEMRATE
                         FROM MstHdrBOM h JOIN MstItem i ON i.ItemID=h.BOMItemID
                         LEFT JOIN MstItemPriceList p ON p.ItemID=h.BOMItemID AND p.PriceCatID=1 ORDER BY i.ItemName""")
        dtl = rows(c, """SELECT d.BOMID, d.ItemID, i.ItemName, d.Qty, d.Remarks, u.UOMCode, ISNULL(i.PURRATE,0) PURRATE
                         FROM MstDtlBOM d JOIN MstItem i ON i.ItemID=d.ItemID LEFT JOIN MstUOM u ON u.UOMID=i.UOMID
                         ORDER BY d.BOMID, d.SlNo""")
    by: dict[int, list] = defaultdict(list)
    for d in dtl:
        d["cost"] = money((d["Qty"] or 0) * (d["PURRATE"] or 0))
        by[d["BOMID"]].append(d)
    out = []
    for h in hdr:
        lines = by[h["BOMID"]]
        cost = money(sum(l["cost"] for l in lines))
        price = h["ITEMRATE"] or 0
        out.append({**h, "lines": lines, "foodCost": cost, "margin": round((price - cost) * 100 / price, 1) if price else None})
    return out


@router.get("/reorder")
def reorder(_: dict = Depends(SC)) -> dict[str, Any]:
    """Items with reorder / minimum levels set in the Item Master (doc 2 designer fields)."""
    with read() as c:
        data = rows(c, """SELECT i.ItemID, i.ItemName, g.ItemGroupName grp, u.UOMCode, i.MINLEVEL, i.MAXLEVEL, i.ROL, i.ROQ, i.PURRATE
                          FROM MstItem i LEFT JOIN MstItemGroup g ON g.ItemGroupID=i.ItemGroupID LEFT JOIN MstUOM u ON u.UOMID=i.UOMID
                          WHERE ISNULL(i.InActive,'N')<>'Y' AND (ISNULL(i.ROL,0)>0 OR ISNULL(i.MINLEVEL,0)>0)
                          ORDER BY i.ItemName""")
        tracked = scalar(c, "SELECT COUNT(*) FROM TrnStock") or 0
    return {"items": data, "stockTracked": tracked > 0}


@router.get("/wastage")
def wastage(start: dt.date | None = None, end: dt.date | None = None, _: dict = Depends(SC)) -> dict[str, Any]:
    end = end or dt.date.today()
    start = start or end - dt.timedelta(days=29)
    with read() as c:
        data = rows(c, """SELECT h.WSTGID, h.WSTGNO, h.WSTGDate, h.OUTLET, h.FRMKS, h.AddedBy, h.TOTWASTEAMT,
                                 ISNULL(h.Cancelled,'N') Cancelled, d.ItemID, i.ItemName, d.WSTGQty, d.RMKS, d.WAMT, u.UOMCode
                          FROM TrnHdrWSTG h JOIN TrnDtlWSTG d ON d.WSTGID=h.WSTGID JOIN MstItem i ON i.ItemID=d.ItemID
                          LEFT JOIN MstUOM u ON u.UOMID=d.UOMID
                          WHERE h.WSTGDate BETWEEN :a AND :b ORDER BY h.WSTGID DESC""", a=start, b=end)
    reasons: dict[str, float] = defaultdict(float)
    for d in data:
        if (d["Cancelled"] or "N") != "Y":
            reasons[(d["RMKS"] or "Other").split(":")[0].strip() or "Other"] += d["WAMT"] or 0
    return {"start": start, "end": end, "rows": data,
            "byReason": sorted(({"reason": k, "value": money(v)} for k, v in reasons.items()), key=lambda r: -r["value"]),
            "total": money(sum(reasons.values()))}


class WLine(BaseModel):
    itemId: int
    qty: float = Field(gt=0)
    reason: str = Field(min_length=2, max_length=60)
    note: str = Field(default="", max_length=180)
    amount: float | None = Field(default=None, ge=0)


class WastageIn(BaseModel):
    outlet: str = Field(default="", max_length=25)
    remarks: str = Field(default="", max_length=250)
    lines: list[WLine]


@router.post("/wastage")
def post_wastage(body: WastageIn, user: dict = Depends(SC)) -> dict[str, Any]:
    if not body.lines:
        raise HTTPException(400, "Add at least one item")
    with write() as c:
        doc = get_doc(c, ops.WASTAGE_DOC)
        ph, p = ops.in_params("i", [l.itemId for l in body.lines])
        items = {r["ItemID"]: r for r in rows(c, f"""SELECT i.ItemID, i.UOMID, ISNULL(i.PURRATE,0) pr, ISNULL(pl.ITEMRATE,0) sr
                 FROM MstItem i LEFT JOIN MstItemPriceList pl ON pl.ItemID=i.ItemID AND pl.PriceCatID=1 WHERE i.ItemID IN ({ph})""", **p)}
        det = []
        for l in body.lines:
            it = items.get(l.itemId)
            if not it:
                raise HTTPException(400, f"Unknown item {l.itemId}")
            rate = it["pr"] or it["sr"]
            det.append({"ItemID": l.itemId, "UOMID": it["UOMID"], "SVTPRODQTY": l.qty,
                        "RMKS": f"{l.reason}: {l.note}".strip(": ")[:250], "WAMT": l.amount if l.amount is not None else money(rate * l.qty)})
        hdr = compute(doc["fields"], {"OUTLET": body.outlet, "FRMKS": body.remarks}, det)
        no = int(scalar(c, "SELECT ISNULL(MAX(CAST(WSTGNO AS INT)),0) FROM TrnHdrWSTG WITH (UPDLOCK, HOLDLOCK) "
                           "WHERE ISNUMERIC(WSTGNO)=1 AND WSTGNO NOT LIKE '%[^0-9]%'") or 0) + 1
        wid = scalar(c, """INSERT INTO TrnHdrWSTG (WSTGNO, Prefix, PrintWSTGNO, WSTGDate, Authorised, Cancelled, AddedBy, AddedOn,
                                                  FRMKS, OUTLET, TOTQTY, TOTWASTEAMT)
                           OUTPUT INSERTED.WSTGID VALUES (:no, '', :pno, :d, 'Y', 'N', :by, :on, :fr, :ou, :tq, :ta)""",
                     no=str(no), pno=str(no), d=today(), by=ops.added_by(user), on=now(), fr=body.remarks[:250],
                     ou=body.outlet[:25], tq=hdr.get("TOTQTY", 0), ta=hdr.get("TOTWASTEAMT", 0))
        for sl, d in enumerate(det, start=1):
            execute(c, """INSERT INTO TrnDtlWSTG (WSTGID, SlNo, ItemID, UOMID, ItemSlNO, WSTGQty, ShortClosed, RMKS, WAMT)
                          VALUES (:w, :s, :i, :u, :s, :q, 'N', :r, :a)""",
                    w=wid, s=sl, i=d["ItemID"], u=d["UOMID"], q=d["SVTPRODQTY"], r=d["RMKS"], a=d["WAMT"])
        ops.audit(c, user, "wastage.create", "TrnHdrWSTG", wid, f"no {no}")
    return {"wstgId": wid, "wstgNo": no, "totals": {"TOTQTY": hdr.get("TOTQTY"), "TOTWASTEAMT": hdr.get("TOTWASTEAMT")}}


@router.get("/wastage/{wstg_id}")
def wastage_detail(wstg_id: int, _: dict = Depends(SC)) -> dict[str, Any]:
    with read() as c:
        h = one(c, "SELECT * FROM TrnHdrWSTG WHERE WSTGID=:i", i=wstg_id)
        if not h:
            raise HTTPException(404, "Not found")
        d = rows(c, """SELECT d.*, i.ItemName, u.UOMCode FROM TrnDtlWSTG d JOIN MstItem i ON i.ItemID=d.ItemID
                       LEFT JOIN MstUOM u ON u.UOMID=d.UOMID WHERE d.WSTGID=:i ORDER BY d.SlNo""", i=wstg_id)
    return {"header": h, "lines": d}


def _wastage_detail(doc, body: WastageIn, items: dict[str, Any]) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    det = []
    for l in body.lines:
        it = items.get(l.itemId)
        if not it:
            raise HTTPException(400, f"Unknown item {l.itemId}")
        rate = it["pr"] or it["sr"]
        det.append({"ItemID": l.itemId, "UOMID": it["UOMID"], "SVTPRODQTY": l.qty,
                    "RMKS": f"{l.reason}: {l.note}".strip(": ")[:250], "WAMT": l.amount if l.amount is not None else money(rate * l.qty)})
    hdr = compute(doc["fields"], {"OUTLET": body.outlet, "FRMKS": body.remarks}, det)
    return det, hdr


@router.put("/wastage/{wstg_id}")
def put_wastage(wstg_id: int, body: WastageIn, user: dict = Depends(SC)) -> dict[str, Any]:
    if not body.lines:
        raise HTTPException(400, "Add at least one item")
    with write() as c:
        h = one(c, "SELECT WSTGDate, Cancelled FROM TrnHdrWSTG WHERE WSTGID=:i", i=wstg_id)
        if not h:
            raise HTTPException(404, "Not found")
        if (h["Cancelled"] or "N") == "Y":
            raise HTTPException(409, "This entry is cancelled")
        if h["WSTGDate"] != today():
            raise HTTPException(409, "Only same-day entries can be edited; cancel and re-enter instead")
        doc = get_doc(c, ops.WASTAGE_DOC)
        ph, p = ops.in_params("i", [l.itemId for l in body.lines])
        items = {r["ItemID"]: r for r in rows(c, f"""SELECT i.ItemID, i.UOMID, ISNULL(i.PURRATE,0) pr, ISNULL(pl.ITEMRATE,0) sr
                 FROM MstItem i LEFT JOIN MstItemPriceList pl ON pl.ItemID=i.ItemID AND pl.PriceCatID=1 WHERE i.ItemID IN ({ph})""", **p)}
        det, hdr = _wastage_detail(doc, body, items)
        execute(c, "DELETE FROM TrnDtlWSTG WHERE WSTGID=:i", i=wstg_id)
        for sl, d in enumerate(det, start=1):
            execute(c, """INSERT INTO TrnDtlWSTG (WSTGID, SlNo, ItemID, UOMID, ItemSlNO, WSTGQty, ShortClosed, RMKS, WAMT)
                          VALUES (:w, :s, :i, :u, :s, :q, 'N', :r, :a)""",
                    w=wstg_id, s=sl, i=d["ItemID"], u=d["UOMID"], q=d["SVTPRODQTY"], r=d["RMKS"], a=d["WAMT"])
        execute(c, "UPDATE TrnHdrWSTG SET OUTLET=:ou, FRMKS=:fr, TOTQTY=:tq, TOTWASTEAMT=:ta, EditedBy=:by, EditedOn=:on WHERE WSTGID=:i",
                i=wstg_id, ou=body.outlet[:25], fr=body.remarks[:250], tq=hdr.get("TOTQTY", 0), ta=hdr.get("TOTWASTEAMT", 0),
                by=ops.added_by(user), on=now())
        ops.audit(c, user, "wastage.update", "TrnHdrWSTG", wstg_id)
    return {"wstgId": wstg_id, "totals": {"TOTQTY": hdr.get("TOTQTY"), "TOTWASTEAMT": hdr.get("TOTWASTEAMT")}}


class CancelIn(BaseModel):
    reason: str = Field(default="", max_length=180)


@router.post("/wastage/{wstg_id}/cancel")
def cancel_wastage(wstg_id: int, body: CancelIn, user: dict = Depends(SC)) -> dict[str, Any]:
    with write() as c:
        n = execute(c, "UPDATE TrnHdrWSTG SET Cancelled='Y', EditedBy=:by, EditedOn=:on WHERE WSTGID=:i AND ISNULL(Cancelled,'N')<>'Y'",
                    i=wstg_id, by=ops.added_by(user), on=now())
        if not n:
            raise HTTPException(404, "Not found or already cancelled")
        ops.audit(c, user, "wastage.cancel", "TrnHdrWSTG", wstg_id, body.reason[:180])
    return {"ok": True}

