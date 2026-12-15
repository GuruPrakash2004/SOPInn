"""Tagged sample data for the live database, and its exact removal.

    python -m app.db.demo seed      # a busy evening + a week of history
    python -m app.db.demo status
    python -m app.db.demo clear     # removes every sample row, restores changed values

Safety rules
- Every legacy row is written with AddedBy = 'POSINN-DEMO' (no real user has that name).
- Sample bills use INVNO 'DEMO/yymmdd-n' and InvCNo = 0, so the real 26/BIL-... series never
  moves and has no gap after cleanup.
- Only tables that are free (Status 'V') at seed time are used; tables in real use are left alone.
- Original table statuses and any master values changed (reorder levels, purchase rates) are
  stored in PinDemoRow and put back by `clear`.
- KOTs and bills go through the same code as real orders (ops.create_kot / settle / write_invoice).
"""
from __future__ import annotations

import datetime as dt
import json
import random
import sys
from collections import defaultdict
from typing import Any

from sqlalchemy.engine import Connection

from .engine import execute, get_engine, one, rows, scalar
from ..docdesigner.formula import money
from ..modules import ops

TAG = "POSINN-DEMO"
USER = {"login": TAG, "rights": {"admin": True}}

DDL = """
IF OBJECT_ID('dbo.PinDemoRow', 'U') IS NULL
CREATE TABLE dbo.PinDemoRow (
    DemoID    INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_PinDemoRow PRIMARY KEY,
    TableName VARCHAR(50) NOT NULL,
    KeyID     INT NOT NULL,
    OldValue  NVARCHAR(1000) NULL,
    CreatedOn DATETIME NOT NULL CONSTRAINT DF_PinDemoRow_On DEFAULT GETDATE()
)"""

GUESTS = [("Ananya Rao", "9876500011"), ("Rahul Menon", "9876500022"), ("Farhan Sheikh", "9876500033"),
          ("Priya Nair", "9876500044"), ("Karthik S", "9876500055"), ("Meera Iyer", "9876500066")]
REASONS = ["Spoilage", "Breakage", "Internal use", "Count mismatch"]


def _remember(c: Connection, table: str, key: int, old: Any = None) -> None:
    execute(c, "INSERT INTO PinDemoRow (TableName, KeyID, OldValue) VALUES (:t, :k, :o)",
            t=table, k=key, o=None if old is None else json.dumps(old, default=str))


def _age_kot(c: Connection, kot_id: int, minutes: float, kds: str, served_min: float | None = None) -> None:
    """Back-date a sample KOT and set its kitchen status with believable timestamps."""
    at = dt.datetime.now() - dt.timedelta(minutes=minutes)
    execute(c, "UPDATE TrnHdrKOT SET AddedOn=:a, TimeOfKOT=:t WHERE KOTID=:k AND AddedBy=:tag",
            a=at.replace(second=0, microsecond=0), t=at.strftime("%H:%M:%S"), k=kot_id, tag=TAG)
    started = at + dt.timedelta(minutes=min(2, minutes * 0.2))
    ready = at + dt.timedelta(minutes=minutes * 0.75)
    execute(c, """UPDATE PinKdsTicket SET Status=:s, UpdatedOn=GETDATE(),
                  StartedOn = CASE WHEN :s IN ('C','R','S') THEN :st END,
                  ReadyOn   = CASE WHEN :s IN ('R','S') THEN :rd END,
                  ServedOn  = CASE WHEN :s = 'S' THEN :sv END
                  WHERE KOTID=:k""",
            s=kds, st=started, rd=ready, sv=dt.datetime.now() - dt.timedelta(minutes=served_min or 1), k=kot_id)


def _menu_pool(c: Connection) -> tuple[list[dict[str, Any]], list[float]]:
    """Items weighted by how often they really sell (recent invoices), priced from the price list."""
    pop = {r["ItemID"]: r["q"] for r in rows(c, """
        SELECT TOP 120 d.ItemID, SUM(d.INVQty) q FROM TrnDtlINV d
        WHERE d.INVID > (SELECT MAX(INVID) - 20000 FROM TrnHdrINV) GROUP BY d.ItemID ORDER BY 2 DESC""")}
    items = rows(c, """SELECT i.ItemID, i.ItemName, i.BCatID, i.KCatID, i.UOMID, p.ITEMRATE FROM MstItem i
                       JOIN MstItemPriceList p ON p.ItemID=i.ItemID AND p.PriceCatID=1
                       WHERE ISNULL(i.InActive,'N')<>'Y' AND p.ITEMRATE>0 AND i.ItemID<>0""")
    pool = [i for i in items if i["ItemID"] in pop and "CARRY BAG" not in i["ItemName"] and "PARCEL BOX" not in i["ItemName"]]
    if len(pool) < 20:
        pool = items[:80]
    weights = [float(pop.get(i["ItemID"], 5)) ** 0.6 for i in pool]
    return pool, weights


def _pick_lines(rnd: random.Random, pool, weights, n: int) -> list[dict[str, Any]]:
    chosen: dict[int, dict[str, Any]] = {}
    for it in rnd.choices(pool, weights=weights, k=n):
        q = 1 + (rnd.random() < 0.35) + (rnd.random() < 0.12) + (2 if any(k in it["ItemName"] for k in ("ROTI", "NAN", "FULKA", "KULCHA")) else 0)
        line = chosen.setdefault(it["ItemID"], {"itemId": it["ItemID"], "qty": 0, "_it": it})
        line["qty"] += q
    return list(chosen.values())


def _history(c: Connection, rnd: random.Random, pool, weights, waiters: list[int], dine: list[int], parcel: int) -> int:
    """A week of settled sample bills (lunch and dinner), written with the real invoice writer."""
    n_bills = 0
    now = dt.datetime.now()
    for back in range(6, -1, -1):
        day = (now - dt.timedelta(days=back)).date()
        weekend = day.weekday() >= 4
        count = rnd.randint(58, 76) if weekend else rnd.randint(38, 52)
        seq = 0
        for _ in range(count):
            hour = rnd.choices([12, 13, 14, 15, 19, 20, 21, 22, 23], weights=[6, 10, 8, 3, 6, 11, 13, 9, 4])[0]
            at = dt.datetime.combine(day, dt.time(hour, rnd.randint(0, 59), rnd.randint(0, 59)))
            if at > now - dt.timedelta(minutes=50):
                continue  # only bills in the past
            takeaway = rnd.random() < 0.22
            lines = _pick_lines(rnd, pool, weights, rnd.randint(2, 4) if takeaway else rnd.randint(3, 8))
            kot = {"KOTID": 0, "KOTNo": 0, "lines": [{
                "KOTID": 0, "ItemID": l["itemId"], "ItemName": l["_it"]["ItemName"], "KotQty": l["qty"],
                "KOTRate": l["_it"]["ITEMRATE"], "KOTAmt": money(l["_it"]["ITEMRATE"] * l["qty"]),
                "BCatID": l["_it"]["BCatID"] or 1, "Remarks": ""} for l in lines]}
            disc = rnd.choice([5, 10]) if rnd.random() < 0.05 else 0
            b = ops.bill_compute(c, [kot], disc)
            value = float(b["header"].get("INVVALUE") or 0)
            mode = rnd.choices(["cash", "upi", "card"], weights=[45, 40, 15])[0]
            seq += 1
            ops.write_invoice(
                c, USER, tbl_id=parcel if takeaway else rnd.choice(dine), wtr_id=rnd.choice(waiters),
                pax=1 if takeaway else rnd.choice([2, 2, 3, 4, 4, 5, 6]), kot_nos=[], b=b, disc_per=disc,
                cash=value if mode == "cash" else 0, card=value if mode == "card" else 0, upi=value if mode == "upi" else 0,
                at=at, inv_no=f"DEMO/{day:%y%m%d}-{seq}", inv_cno=0)
            n_bills += 1
    return n_bills


def _wastage(c: Connection, rnd: random.Random, pool) -> int:
    n = 0
    base = int(scalar(c, "SELECT ISNULL(MAX(CAST(WSTGNO AS INT)),0) FROM TrnHdrWSTG WHERE ISNUMERIC(WSTGNO)=1 AND WSTGNO NOT LIKE '%[^0-9]%'") or 0)
    for back in (6, 5, 3, 2, 1, 0):
        day = dt.datetime.combine(dt.date.today() - dt.timedelta(days=back), dt.time())
        lines = rnd.sample(pool[:40], k=rnd.randint(1, 3))
        det = [{"it": it, "qty": float(rnd.randint(1, 3)), "reason": rnd.choices(REASONS, weights=[6, 2, 2, 1])[0]} for it in lines]
        for d in det:
            d["amt"] = money(d["it"]["ITEMRATE"] * 0.45 * d["qty"])
        n += 1
        wid = scalar(c, """INSERT INTO TrnHdrWSTG (WSTGNO, Prefix, PrintWSTGNO, WSTGDate, Authorised, Cancelled, AddedBy, AddedOn, FRMKS, OUTLET, TOTQTY, TOTWASTEAMT)
                           OUTPUT INSERTED.WSTGID VALUES (:no, '', :no, :d, 'Y', 'N', :by, :on, 'Sample entry', 'Main kitchen', :tq, :ta)""",
                     no=str(base + n), d=day, by=TAG, on=day + dt.timedelta(hours=23), tq=sum(d["qty"] for d in det), ta=sum(d["amt"] for d in det))
        for sl, d in enumerate(det, start=1):
            execute(c, """INSERT INTO TrnDtlWSTG (WSTGID, SlNo, ItemID, UOMID, ItemSlNO, WSTGQty, ShortClosed, RMKS, WAMT)
                          VALUES (:w, :s, :i, :u, :s, :q, 'N', :r, :a)""",
                    w=wid, s=sl, i=d["it"]["ItemID"], u=d["it"]["UOMID"] or 0, q=d["qty"], r=f"{d['reason']}: sample", a=d["amt"])
    return n


def _masters(c: Connection, rnd: random.Random) -> int:
    """Reorder levels on bought-in items and purchase rates on recipe ingredients (old values kept)."""
    changed = 0
    bought = rows(c, """SELECT TOP 10 i.ItemID, i.ItemName, i.ROL, i.MINLEVEL, i.ROQ, i.PURRATE, p.ITEMRATE FROM MstItem i
                        JOIN MstItemPriceList p ON p.ItemID=i.ItemID AND p.PriceCatID=1
                        WHERE ISNULL(i.InActive,'N')<>'Y' AND (i.ItemName LIKE '%WATER%' OR i.ItemName LIKE '%SOFT DRINK%'
                              OR i.ItemName LIKE '%BUDWIESER%' OR i.ItemName LIKE '%KINGFISHER%' OR i.ItemName LIKE '%PARCEL BOX%'
                              OR i.ItemName LIKE '%CARRY BAG%' OR i.ItemName LIKE '%BLENDERS%' OR i.ItemName LIKE '%MANSION%')
                              AND ISNULL(i.ROL,0)=0 ORDER BY i.ItemID""")
    for b in bought:
        _remember(c, "MstItem", b["ItemID"], {k: b[k] for k in ("ROL", "MINLEVEL", "ROQ", "PURRATE")})
        rol = rnd.choice([12, 24, 36, 48])
        execute(c, "UPDATE MstItem SET ROL=:r, MINLEVEL=:m, ROQ=:q, PURRATE=CASE WHEN ISNULL(PURRATE,0)=0 THEN :pr ELSE PURRATE END WHERE ItemID=:i",
                r=rol, m=rol // 2, q=rol * 3, pr=money((b["ITEMRATE"] or 0) * 0.55), i=b["ItemID"])
        changed += 1
    for b in rows(c, """SELECT DISTINCT i.ItemID, i.ROL, i.MINLEVEL, i.ROQ, i.PURRATE, p.ITEMRATE FROM MstDtlBOM d JOIN MstItem i ON i.ItemID=d.ItemID
                        LEFT JOIN MstItemPriceList p ON p.ItemID=i.ItemID AND p.PriceCatID=1 WHERE ISNULL(i.PURRATE,0)=0"""):
        if scalar(c, "SELECT COUNT(*) FROM PinDemoRow WHERE TableName='MstItem' AND KeyID=:i", i=b["ItemID"]):
            continue
        _remember(c, "MstItem", b["ItemID"], {k: b[k] for k in ("ROL", "MINLEVEL", "ROQ", "PURRATE")})
        execute(c, "UPDATE MstItem SET PURRATE=:p WHERE ItemID=:i", p=money((b["ITEMRATE"] or 100) * 0.12), i=b["ItemID"])
        changed += 1
    return changed


def _evening(c: Connection, rnd: random.Random, pool, weights, waiters: list[int]) -> dict[str, int]:
    """Open tables in every state on free tables, plus takeaway tokens, a few cancellations."""
    free = rows(c, """SELECT t.TblID, t.TblCode, l.FloorID, f.FloorLevel, l.Zone, l.Seats FROM MstTbl t
                      JOIN PinTableLayout l ON l.TblID=t.TblID JOIN PinFloor f ON f.FloorID=l.FloorID
                      WHERE t.Status='V' AND l.Zone<>'takeaway' ORDER BY f.FloorLevel, t.TblID""")
    by_floor: dict[int, list] = defaultdict(list)
    for t in free:
        by_floor[t["FloorLevel"]].append(t)
    # (minutes ago, kitchen status, then: None | 'print'), per floor in order
    plans = {0: [(9, "C", None), (24, "R", None), (52, "S", "print"), (38, "S", None), (19, "N", None), (6, "C", None)],
             1: [(14, "C", None), (27, "R", None), (61, "S", "print"), (33, "S", None)],
             2: [(11, "N", None), (45, "S", "print"), (21, "R", None)]}
    made = {"tables": 0, "kots": 0}
    kot_ids: list[int] = []
    for level, plan in plans.items():
        tables = by_floor.get(level, [])
        for (mins, kds, then), t in zip(plan, tables):
            _remember(c, "MstTbl", t["TblID"], "V")
            wtr = rnd.choice(waiters)
            n_kots = 2 if mins > 30 else 1
            for k in range(n_kots):
                lines = [{"itemId": l["itemId"], "qty": l["qty"], "note": rnd.choice(["", "", "less spicy", "no onion", "extra crispy", ""])}
                         for l in _pick_lines(rnd, pool, weights, rnd.randint(3, 6) if k == 0 else rnd.randint(1, 3))]
                r = ops.create_kot(c, USER, t["TblID"], wtr, min(t["Seats"] or 4, rnd.randint(2, 6)), lines)
                kot_ids.append(r["kotId"])
                age = mins if k == 0 else max(3, mins * 0.45)
                status = kds if k == 0 or kds in ("S", "R") else ("C" if kds != "N" else "N")
                _age_kot(c, r["kotId"], age, status, served_min=max(2, age * 0.3))
                made["kots"] += 1
            execute(c, "UPDATE PinTableSession SET OpenedOn=:o WHERE TblID=:t", o=dt.datetime.now() - dt.timedelta(minutes=mins), t=t["TblID"])
            if then == "print":
                ops.print_bill(c, USER, t["TblID"], 0)
            made["tables"] += 1

    # two item cancellations with reasons
    for kid, reason in zip(kot_ids[:2], ["Guest changed the order", "Item not available today"]):
        ln = one(c, "SELECT TOP 1 ItemID, KotQty FROM TrnDtlKOT WHERE KOTID=:k AND KotQty>1 ORDER BY SlNo", k=kid)
        if ln:
            ops.cancel_kot_item(c, USER, kid, ln["ItemID"], 1, reason)

    # takeaway tokens: (minutes ago, kitchen status, token status, paid?)
    parcel = ops.parcel_table_id(c)
    if parcel:
        st = one(c, "SELECT Status FROM MstTbl WHERE TblID=:t", t=parcel)
        _remember(c, "MstTbl", parcel, st["Status"] if st else "V")
        for i, (mins, kds, tstat, paid) in enumerate([(4, "N", "C", False), (11, "C", "C", True), (17, "R", "R", True), (22, "R", "R", False), (40, "S", "D", True)]):
            name, phone = GUESTS[i % len(GUESTS)]
            lines = [{"itemId": l["itemId"], "qty": l["qty"]} for l in _pick_lines(rnd, pool, weights, rnd.randint(2, 4))]
            pickup = (dt.datetime.now() + dt.timedelta(minutes=rnd.randint(5, 30))).strftime("%H:%M")
            tok = ops.create_token(c, USER, lines, name, phone, pickup, rnd.choice(waiters))
            _age_kot(c, tok["kotId"], mins, kds, served_min=max(2, mins * 0.2))
            execute(c, "UPDATE PinToken SET CreatedOn=:o, Status=:s WHERE TokenID=:t", o=dt.datetime.now() - dt.timedelta(minutes=mins), s=tstat, t=tok["tokenId"])
            if paid:
                value = ops.bill_preview(c, parcel, 0, [tok["kotId"]])["header"]["INVVALUE"]
                ops.settle(c, USER, parcel, 0, 0, value, 0, [tok["kotId"]], phone, name,
                           demo_no=f"DEMO/{dt.date.today():%y%m%d}-T{tok['tokenNo']}")
                execute(c, "UPDATE PinToken SET Status=:s WHERE TokenID=:t", s=tstat, t=tok["tokenId"])
            made["kots"] += 1
    return made


def status(c: Connection) -> dict[str, int]:
    if scalar(c, "SELECT OBJECT_ID('dbo.PinDemoRow','U')") is None:
        return {"loaded": 0}
    return {
        "loaded": int(scalar(c, "SELECT COUNT(*) FROM PinDemoRow") or 0) > 0 or bool(scalar(c, "SELECT COUNT(*) FROM TrnHdrKOT WHERE AddedBy=:t", t=TAG)),
        "kots": scalar(c, "SELECT COUNT(*) FROM TrnHdrKOT WHERE AddedBy=:t", t=TAG),
        "bills": scalar(c, "SELECT COUNT(*) FROM TrnHdrINV WHERE AddedBy=:t", t=TAG),
        "wastage": scalar(c, "SELECT COUNT(*) FROM TrnHdrWSTG WHERE AddedBy=:t", t=TAG),
        "tokens": scalar(c, "SELECT COUNT(*) FROM PinToken WHERE CreatedBy=:t", t=TAG),
    }


def seed(c: Connection) -> dict[str, Any]:
    execute(c, DDL)
    if status(c).get("loaded"):
        raise RuntimeError("Sample data is already loaded. Run `clear` first.")
    rnd = random.Random(20261214)
    pool, weights = _menu_pool(c)
    waiters = [r["WtrID"] for r in rows(c, "SELECT TOP 8 WtrID FROM MstWtr WHERE WtrID<>0 AND ISNULL(Inactive,'N')<>'Y' ORDER BY WtrID")]
    dine = [r["TblID"] for r in rows(c, """SELECT t.TblID FROM MstTbl t JOIN PinTableLayout l ON l.TblID=t.TblID
                                           WHERE l.Zone<>'takeaway' AND ISNULL(t.Inactive,'N')<>'Y'""")]
    parcel = ops.parcel_table_id(c) or dine[0]
    out: dict[str, Any] = {}
    out["historyBills"] = _history(c, rnd, pool, weights, waiters, dine, parcel)
    out["wastageEntries"] = _wastage(c, rnd, pool)
    out["masterValuesChanged"] = _masters(c, rnd)
    out.update(_evening(c, rnd, pool, weights, waiters))
    return out


def clear(c: Connection) -> dict[str, Any]:
    execute(c, DDL)
    kots = [r["KOTID"] for r in rows(c, "SELECT KOTID FROM TrnHdrKOT WHERE AddedBy=:t", t=TAG)]
    invs = [r["INVID"] for r in rows(c, "SELECT INVID FROM TrnHdrINV WHERE AddedBy=:t", t=TAG)]
    kept: list[int] = []
    if kots:
        ph, p = ops.in_params("k", kots)
        # a sample KOT that someone later billed for real stays (its real bill points at it)
        kept = [r["KotID"] for r in rows(c, f"""SELECT DISTINCT d.KotID FROM TrnDtlINV d JOIN TrnHdrINV i ON i.INVID=d.INVID
                                                WHERE d.KotID IN ({ph}) AND i.AddedBy<>:t""", t=TAG, **p)]
    gone = [k for k in kots if k not in kept]
    out = {"bills": len(invs), "kots": len(gone), "keptBilledForReal": kept}
    for chunk in [invs[i:i + 500] for i in range(0, len(invs), 500)]:
        ph, p = ops.in_params("i", chunk)
        execute(c, f"DELETE FROM TrnDtlINV WHERE INVID IN ({ph})", **p)
        execute(c, f"DELETE FROM TrnHdrINVBC WHERE INVID IN ({ph})", **p)
        execute(c, f"DELETE FROM TrnHdrINV WHERE INVID IN ({ph})", **p)
    cancels = [r["KOTID"] for r in rows(c, "SELECT KOTID FROM TrnHdrKotCancel WHERE AddedBy=:t", t=TAG)]
    if cancels:
        ph, p = ops.in_params("c", cancels)
        execute(c, f"DELETE FROM TrnDtlKotCancel WHERE KOTID IN ({ph})", **p)
        execute(c, f"DELETE FROM TrnHdrKotCancel WHERE KOTID IN ({ph})", **p)
    out["cancellations"] = len(cancels)
    if gone:
        ph, p = ops.in_params("k", gone)
        execute(c, f"DELETE FROM PinKdsTicket WHERE KOTID IN ({ph})", **p)
        execute(c, f"DELETE FROM PinToken WHERE KOTID IN ({ph})", **p)
        execute(c, f"DELETE FROM PinTableSession WHERE OpenedKOTID IN ({ph})", **p)
        execute(c, f"DELETE FROM TrnDtlKOT WHERE KOTID IN ({ph})", **p)
        execute(c, f"DELETE FROM TrnHdrKOT WHERE KOTID IN ({ph})", **p)
    w = [r["WSTGID"] for r in rows(c, "SELECT WSTGID FROM TrnHdrWSTG WHERE AddedBy=:t", t=TAG)]
    if w:
        ph, p = ops.in_params("w", w)
        execute(c, f"DELETE FROM TrnDtlWSTG WHERE WSTGID IN ({ph})", **p)
        execute(c, f"DELETE FROM TrnHdrWSTG WHERE WSTGID IN ({ph})", **p)
    out["wastage"] = len(w)
    restored = 0
    for r in rows(c, "SELECT TableName, KeyID, OldValue FROM PinDemoRow ORDER BY DemoID DESC"):
        old = json.loads(r["OldValue"]) if r["OldValue"] else None
        if r["TableName"] == "MstTbl":
            # put the status back only if no real order has opened on the table since
            if not ops.open_kots(c, [r["KeyID"]]):
                execute(c, "UPDATE MstTbl SET Status=:s WHERE TblID=:t", s=old or "V", t=r["KeyID"])
                restored += 1
        elif r["TableName"] == "MstItem" and isinstance(old, dict):
            execute(c, "UPDATE MstItem SET ROL=:r, MINLEVEL=:m, ROQ=:q, PURRATE=:p WHERE ItemID=:i",
                    r=old.get("ROL"), m=old.get("MINLEVEL"), q=old.get("ROQ"), p=old.get("PURRATE"), i=r["KeyID"])
            restored += 1
    out["restored"] = restored
    execute(c, "DELETE FROM PinAudit WHERE UserName=:t", t=TAG)
    execute(c, "DELETE FROM PinDemoRow")
    return out


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    with get_engine().begin() as conn:   # one transaction: all or nothing
        fn = {"seed": seed, "clear": clear, "status": status}[cmd]
        print(cmd, fn(conn))
