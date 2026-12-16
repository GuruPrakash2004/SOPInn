"""Document numbers, following the legacy rules.

KOT        TrnHdrKOT.KOTNo restarts every day; PrintKOTNO = ddmmyy-n
Invoice    InvCNo = last + 1 in the active financial year (per sales counter when
           UtlGSettings Invoice.CounterWsRst = Y); INVNO from Invoice.DocNoFmt,
           e.g. <<5>>/,<<2>>-,<<7>>  ->  26/BIL-17061
KOT cancel TrnHdrKotCancel.KOTNo = daily counter (as the legacy app writes it)
Locks (UPDLOCK, HOLDLOCK) serialise PosInn writers; they run inside the caller's transaction.
"""
from __future__ import annotations

import datetime as dt
import re
from typing import Any

from sqlalchemy.engine import Connection

from ..db.engine import one, scalar


def setting(conn: Connection, group: str, name: str, default: str = "") -> str:
    v = scalar(conn, "SELECT TOP 1 SetValue FROM UtlGSettings WHERE SetGroup=:g AND SetName=:n", g=group, n=name)
    return (v or default).strip() if isinstance(v, str) else default


def fin_year(conn: Connection, on: dt.date | None = None) -> int:
    on = on or dt.date.today()
    r = one(conn, "SELECT TOP 1 yrFdate FROM MstCompFinYear WHERE :d BETWEEN yrFdate AND yrTdate", d=on)
    if not r:
        r = one(conn, "SELECT TOP 1 yrFdate FROM MstCompFinYear WHERE Active='Y'")
    start = r["yrFdate"].year if r else (on.year if on.month >= 4 else on.year - 1)
    return start % 100


def next_kot_no(conn: Connection, kot_date: dt.datetime) -> int:
    v = scalar(conn, "SELECT ISNULL(MAX(KOTNo),0) FROM TrnHdrKOT WITH (UPDLOCK, HOLDLOCK) WHERE KOTDate=:d", d=kot_date)
    return int(v or 0) + 1


def print_kot_no(kot_date: dt.date, no: int) -> str:
    return f"{kot_date:%d%m%y}-{no}"


def format_doc_no(fmt: str, parts: dict[int, Any]) -> str:
    out = []
    for piece in (fmt or "").split(","):
        m = re.match(r"\s*<<(\d+)>>(.*)$", piece)
        if m:
            out.append(f"{parts.get(int(m.group(1)), '')}{m.group(2)}")
    return "".join(out)


def next_invoice(conn: Connection, counter_id: int, on: dt.date | None = None) -> dict[str, Any]:
    fy = fin_year(conn, on)
    per_counter = setting(conn, "Invoice", "CounterWsRst", "N").upper() == "Y"
    sql = "SELECT ISNULL(MAX(InvCNo),0) FROM TrnHdrINV WITH (UPDLOCK, HOLDLOCK) WHERE FinYear=:fy"
    params: dict[str, Any] = {"fy": fy}
    if per_counter:
        sql += " AND SalesCounterID=:c"
        params["c"] = counter_id
    no = int(scalar(conn, sql, **params) or 0) + 1
    ctr = one(conn, "SELECT SalesCounterCode, SalesCounterPfx FROM MstSalesCounter WHERE SalesCounterID=:c", c=counter_id)
    pfx = (ctr or {}).get("SalesCounterPfx") or ""
    fmt = setting(conn, "Invoice", "DocNoFmt", "<<5>>/,<<2>>-,<<7>>")
    invno = format_doc_no(fmt, {5: f"{fy:02d}", 2: pfx, 7: no}) or f"{fy:02d}/{pfx}-{no}"
    return {"finYear": fy, "invCNo": no, "invNo": invno, "counterCode": (ctr or {}).get("SalesCounterCode") or ""}


def next_simple_no(conn: Connection, table: str, no_col: str) -> int:
    """Daily/running counter stored as a numeric varchar, same convention as TrnHdrWSTG.WSTGNO."""
    v = scalar(
        conn,
        f"SELECT ISNULL(MAX(CAST({no_col} AS INT)),0) FROM {table} WITH (UPDLOCK, HOLDLOCK) "
        f"WHERE ISNUMERIC({no_col})=1 AND {no_col} NOT LIKE '%[^0-9]%'",
    )
    return int(v or 0) + 1


def next_cancel_kot_no(conn: Connection, kot_date: dt.datetime) -> str:
    """Legacy rows use a daily counter in TrnHdrKotCancel.KOTNo (varchar)."""
    last = scalar(
        conn,
        "SELECT ISNULL(MAX(CAST(KOTNo AS INT)),0) FROM TrnHdrKotCancel WITH (UPDLOCK, HOLDLOCK) "
        "WHERE KOTDate=:d AND ISNUMERIC(KOTNo)=1 AND KOTNo NOT LIKE '%[^0-9]%'",
        d=kot_date,
    )
    return str(int(last or 0) + 1)
