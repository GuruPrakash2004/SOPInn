"""Business Insights: sales, channels, best sellers, staff, payments, GST and cancellations.

Queries filter on TrnHdrINV.AddedOn first (it leads index IX_TrnHdrINV) and then INVDate,
so a date range never scans the whole invoice history.
"""
from __future__ import annotations

import datetime as dt
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from ..db.engine import read, rows, scalar
from ..security import need_module
from . import ops

router = APIRouter(prefix="/api/insights", tags=["Business Insights"])
BI = need_module("business-insights")


def _range(c, start: dt.date | None, end: dt.date | None) -> tuple[dt.date, dt.date]:
    if end is None:
        last = scalar(c, "SELECT MAX(AddedOn) FROM TrnHdrINV")
        end = (last.date() if last else dt.date.today())
    if start is None:
        start = end - dt.timedelta(days=6)
    if start > end:
        raise HTTPException(400, "Start date is after end date")
    if (end - start).days > 400:
        raise HTTPException(400, "Pick a range of at most 400 days")
    return start, end


def _inv_where() -> str:
    return ("i.AddedOn >= :a0 AND i.AddedOn < :a1 AND i.INVDate BETWEEN :d0 AND :d1 "
            "AND ISNULL(i.Cancelled,'N')<>'Y'")


def _p(start: dt.date, end: dt.date) -> dict[str, Any]:
    return {"a0": start - dt.timedelta(days=1), "a1": end + dt.timedelta(days=2), "d0": start, "d1": end}


@router.get("/summary")
def summary(start: dt.date | None = None, end: dt.date | None = None, _: dict = Depends(BI)) -> dict[str, Any]:
    with read() as c:
        start, end = _range(c, start, end)
        p = _p(start, end)
        parcel = ops.parcel_table_id(c) or -1
        daily = rows(c, f"""
            SELECT i.INVDate d, COUNT(*) bills, SUM(i.INVVALUE) sales, SUM(ISNULL(i.NoOfPax,0)) pax,
                   SUM(CASE WHEN i.TblID=:parcel THEN i.INVVALUE ELSE 0 END) takeaway,
                   SUM(CASE WHEN i.TblID=:parcel THEN 1 ELSE 0 END) takeawayBills,
                   SUM(i.CASHAMT) cash, SUM(i.CARDAMT) card, SUM(i.UPIAMT) upi
            FROM TrnHdrINV i WHERE {_inv_where()} GROUP BY i.INVDate ORDER BY i.INVDate""", parcel=parcel, **p)
        hourly = rows(c, f"""
            SELECT DATEPART(hour, i.AddedOn) h, COUNT(*) bills, SUM(i.INVVALUE) sales
            FROM TrnHdrINV i WHERE {_inv_where()} GROUP BY DATEPART(hour, i.AddedOn) ORDER BY 1""", **p)
        tot = rows(c, f"""
            SELECT COUNT(*) bills, ISNULL(SUM(i.INVVALUE),0) sales, ISNULL(SUM(i.TOTBASICAMT),0) basic,
                   ISNULL(SUM(i.FOODTOT),0) food, ISNULL(SUM(i.BARTOT),0) bar, ISNULL(SUM(i.CGSTAMT),0) cgst,
                   ISNULL(SUM(i.SGSTAMT),0) sgst, ISNULL(SUM(i.DISCAMT),0) disc, ISNULL(SUM(i.RNDOFFAMT),0) rnd,
                   ISNULL(SUM(i.CASHAMT),0) cash, ISNULL(SUM(i.CARDAMT),0) card, ISNULL(SUM(i.UPIAMT),0) upi,
                   ISNULL(SUM(ISNULL(i.NoOfPax,0)),0) pax, ISNULL(SUM(i.KotCount),0) kots
            FROM TrnHdrINV i WHERE {_inv_where()}""", **p)[0]
        dine_tables = scalar(c, "SELECT COUNT(*) FROM MstTbl WHERE TblID<>0 AND ISNULL(Inactive,'N')<>'Y' AND LOWER(TblCode)<>'parcel'") or 1
    days = max(1, (end - start).days + 1)
    takeaway = sum(d["takeaway"] or 0 for d in daily)
    dine_bills = tot["bills"] - sum(d["takeawayBills"] or 0 for d in daily)
    return {
        "start": start, "end": end, "days": days, "totals": tot,
        "avgBill": round(tot["sales"] / tot["bills"], 2) if tot["bills"] else 0,
        "turnover": round(dine_bills / dine_tables / days, 2),
        "channels": [{"name": "Dine-in", "value": round(tot["sales"] - takeaway, 2)}, {"name": "Takeaway", "value": round(takeaway, 2)}],
        "daily": daily, "hourly": hourly,
    }


@router.get("/items")
def items(start: dt.date | None = None, end: dt.date | None = None, top: int = 25, _: dict = Depends(BI)) -> dict[str, Any]:
    top = max(5, min(top, 200))
    with read() as c:
        start, end = _range(c, start, end)
        p = _p(start, end)
        ids = rows(c, f"SELECT MIN(i.INVID) lo, MAX(i.INVID) hi FROM TrnHdrINV i WHERE {_inv_where()}", **p)[0]
        if not ids["lo"]:
            return {"start": start, "end": end, "items": [], "groups": [], "zero": []}
        data = rows(c, f"""
            SELECT TOP {top} d.ItemID, m.ItemName, g.ItemGroupName grp, SUM(d.INVQty) qty, SUM(d.InvAmt) amount
            FROM TrnDtlINV d JOIN TrnHdrINV i ON i.INVID=d.INVID JOIN MstItem m ON m.ItemID=d.ItemID
            LEFT JOIN MstItemGroup g ON g.ItemGroupID=m.ItemGroupID
            WHERE d.INVID BETWEEN :lo AND :hi AND {_inv_where()}
            GROUP BY d.ItemID, m.ItemName, g.ItemGroupName ORDER BY SUM(d.InvAmt) DESC""", lo=ids["lo"], hi=ids["hi"], **p)
        groups = rows(c, f"""
            SELECT g.ItemGroupName grp, SUM(d.INVQty) qty, SUM(d.InvAmt) amount
            FROM TrnDtlINV d JOIN TrnHdrINV i ON i.INVID=d.INVID JOIN MstItem m ON m.ItemID=d.ItemID
            LEFT JOIN MstItemGroup g ON g.ItemGroupID=m.ItemGroupID
            WHERE d.INVID BETWEEN :lo AND :hi AND {_inv_where()}
            GROUP BY g.ItemGroupName ORDER BY 3 DESC""", lo=ids["lo"], hi=ids["hi"], **p)
        zero = rows(c, f"""
            SELECT TOP 30 m.ItemID, m.ItemName FROM MstItem m
            WHERE m.ItemID<>0 AND ISNULL(m.InActive,'N')<>'Y' AND ISNULL(m.ShowInMenu,'N')='Y'
              AND NOT EXISTS (SELECT 1 FROM TrnDtlINV d JOIN TrnHdrINV i ON i.INVID=d.INVID
                              WHERE d.ItemID=m.ItemID AND d.INVID BETWEEN :lo AND :hi AND {_inv_where()})
            ORDER BY m.ItemName""", lo=ids["lo"], hi=ids["hi"], **p)
    total = sum(g["amount"] or 0 for g in groups) or 1
    for d in data:
        d["share"] = round((d["amount"] or 0) * 100 / total, 1)
    return {"start": start, "end": end, "items": data, "groups": groups, "zero": zero}


@router.get("/staff")
def staff(start: dt.date | None = None, end: dt.date | None = None, _: dict = Depends(BI)) -> dict[str, Any]:
    with read() as c:
        start, end = _range(c, start, end)
        data = rows(c, f"""
            SELECT i.WtrID, w.WTRNAME, w.WtrCode, COUNT(*) bills, SUM(i.INVVALUE) sales, SUM(ISNULL(i.NoOfPax,0)) pax
            FROM TrnHdrINV i LEFT JOIN MstWtr w ON w.WtrID=i.WtrID
            WHERE {_inv_where()} GROUP BY i.WtrID, w.WTRNAME, w.WtrCode ORDER BY SUM(i.INVVALUE) DESC""", **_p(start, end))
    for d in data:
        d["name"] = ops.waiter_label(d.pop("WTRNAME"), d.pop("WtrCode"))
        d["avg"] = round(d["sales"] / d["bills"], 2) if d["bills"] else 0
    return {"start": start, "end": end, "staff": data}


@router.get("/cancellations")
def cancellations(start: dt.date | None = None, end: dt.date | None = None, _: dict = Depends(BI)) -> dict[str, Any]:
    with read() as c:
        start, end = _range(c, start, end)
        data = rows(c, """
            SELECT TOP 50 h.KOTDate d, h.KOTNo, t.TblCode, m.ItemName, d.KotQty, d.KOTAmt, d.Remarks, h.AddedBy
            FROM TrnHdrKotCancel h JOIN TrnDtlKotCancel d ON d.KOTID=h.KOTID JOIN MstItem m ON m.ItemID=d.ItemID
            LEFT JOIN MstTbl t ON t.TblID=h.TblID
            WHERE h.KOTDate BETWEEN :d0 AND :d1 ORDER BY h.KOTID DESC""", d0=start, d1=end)
        tot = rows(c, """SELECT COUNT(*) n, ISNULL(SUM(d.KOTAmt),0) value FROM TrnHdrKotCancel h
                         JOIN TrnDtlKotCancel d ON d.KOTID=h.KOTID WHERE h.KOTDate BETWEEN :d0 AND :d1""", d0=start, d1=end)[0]
    return {"start": start, "end": end, "rows": data, "total": tot}


@router.get("/gst")
def gst(start: dt.date | None = None, end: dt.date | None = None, _: dict = Depends(BI)) -> dict[str, Any]:
    with read() as c:
        start, end = _range(c, start, end)
        data = rows(c, f"""
            SELECT i.CGSTPER + i.SGSTPER rate, COUNT(*) bills, SUM(i.FOODTOT) taxable, SUM(i.BARTOT) exempt,
                   SUM(i.CGSTAMT) cgst, SUM(i.SGSTAMT) sgst, SUM(i.INVVALUE) invoice
            FROM TrnHdrINV i WHERE {_inv_where()} GROUP BY i.CGSTPER + i.SGSTPER ORDER BY 1""", **_p(start, end))
    return {"start": start, "end": end, "rates": data}
