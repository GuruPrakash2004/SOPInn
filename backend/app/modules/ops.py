"""Front-of-house operations on the legacy tables, written the way the Softvent POS writes them.

Table status  MstTbl.Status: V vacant, O occupied (KOT open), P bill printed (payment due)
KOT           TrnHdrKOT + TrnDtlKOT (one row per item per KOT: PK is KOTID, ItemID)
Bill          printing only sets Status='P'; Receive Payment creates TrnHdrINV/TrnDtlINV/TrnHdrINVBC
              with Paid='Y', marks the KOTs Billed='Y' and frees the table.
Cancel        TrnHdrKotCancel/TrnDtlKotCancel rows; the original KOT line keeps its row with qty 0.
PosInn-only state lives in Pin* tables (kitchen tickets, tokens, table sessions, layout).
"""
from __future__ import annotations

import datetime as dt
import re
from collections import defaultdict
from typing import Any, Iterable

from fastapi import HTTPException
from sqlalchemy.engine import Connection

from ..config import get_settings
from ..db.engine import execute, now, one, rows, scalar, today
from ..docdesigner import numbering
from ..docdesigner.formula import compute, money
from ..docdesigner.registry import get_doc
from .meals import meal_periods

KOT_WINDOW = 60000          # open orders are looked for in the most recent KOT ids only
INVOICE_DOC, INVOICE_BC_DOC, WASTAGE_DOC = 200, 201, 206
PARTY_ORDER_DOC, EXPENSE_DOC, PRODUCTION_ISSUE_DOC, PURCHASE_BILL_DOC = 202, 205, 213, 215
NONVEG = re.compile(r"\b(CHICKEN|CKN|CHK|MUTTON|FISH|PRAWN|PRAWNS|EGG|KEEMA|LAMB|CRAB|NON[\s-]?VEG|BEEF|PORK|SQUID|TANGDI|APOLLO)\b", re.I)


# ------------------------------------------------------------------ helpers
def in_params(prefix: str, values: Iterable[Any]) -> tuple[str, dict[str, Any]]:
    vals = list(values)
    if not vals:
        return "NULL", {}
    names = {f"{prefix}{i}": v for i, v in enumerate(vals)}
    return ", ".join(f":{n}" for n in names), names


def audit(conn: Connection, user: dict[str, Any] | None, action: str, ref_table: str, ref_id: int | None, detail: str = "") -> None:
    execute(conn, "INSERT INTO PinAudit (UserName, Action, RefTable, RefID, Detail) VALUES (:u,:a,:t,:r,:d)",
            u=(user or {}).get("login"), a=action, t=ref_table, r=ref_id, d=detail[:1000])


def counter(conn: Connection) -> dict[str, Any]:
    cid = get_settings().sales_counter_id
    c = one(conn, "SELECT SalesCounterID, SalesCounterCode, SalesCounterPfx FROM MstSalesCounter WHERE SalesCounterID=:c", c=cid)
    if not c:
        raise HTTPException(500, f"SALES_COUNTER_ID={cid} is not in MstSalesCounter")
    return c


def kot_floor(conn: Connection) -> int:
    return int(scalar(conn, "SELECT ISNULL(MAX(KOTID),0) FROM TrnHdrKOT") or 0) - KOT_WINDOW


def parcel_table_id(conn: Connection) -> int | None:
    return scalar(conn, "SELECT TOP 1 TblID FROM MstTbl WHERE LOWER(TblCode)='parcel'")


def waiter_label(name: str | None, code: str | None = None) -> str:
    n = (name or code or "").strip()
    return f"Waiter {n}" if n.isdigit() else (n or "—")


def added_by(user: dict[str, Any]) -> str:
    return (user.get("login") or get_settings().default_added_by)[:50]


def item_search(conn: Connection, q: str, limit: int = 50) -> list[dict[str, Any]]:
    """Item picker for non-menu transactions (production issue, purchase bill): all items, not just
    ones shown on the ordering menu, with purchase rate and UOM for the detail line defaults."""
    where, params = ["i.ItemID<>0"], {}
    if q:
        where.append("(i.ItemName LIKE :q OR i.ItemCode LIKE :q)")
        params["q"] = f"%{q}%"
    return rows(conn, f"""SELECT TOP {int(limit)} i.ItemID, i.ItemCode, i.ItemName, i.UOMID, u.UOMCode, ISNULL(i.PURRATE,0) PURRATE
                          FROM MstItem i LEFT JOIN MstUOM u ON u.UOMID=i.UOMID
                          WHERE {' AND '.join(where)} ORDER BY i.ItemName""", **params)


def _hms() -> str:
    return dt.datetime.now().strftime("%H:%M:%S")


# ------------------------------------------------------------------ reads
def open_kots(conn: Connection, tbl_ids: list[int] | None = None, kot_ids: list[int] | None = None) -> list[dict[str, Any]]:
    """Unbilled, uncancelled KOTs of occupied / bill-printed tables (scoped by PinTableSession)."""
    where = ["h.KOTID > :w", "h.Billed='N'", "ISNULL(h.Cancelled,'N')<>'Y'", "t.Status IN ('O','P')",
             "h.KOTID >= ISNULL(s.OpenedKOTID,0)"]
    params: dict[str, Any] = {"w": kot_floor(conn)}
    if tbl_ids is not None:
        ph, p = in_params("t", tbl_ids)
        where.append(f"h.TblID IN ({ph})")
        params.update(p)
    if kot_ids is not None:
        ph, p = in_params("k", kot_ids)
        where.append(f"h.KOTID IN ({ph})")
        params.update(p)
    heads = rows(conn, f"""
        SELECT h.KOTID, h.KOTNo, h.PrintKOTNO, h.KOTDate, h.TblID, h.WtrID, h.NoOfPax, h.AddedOn, h.AddedBy,
               w.WTRNAME, w.WtrCode
        FROM TrnHdrKOT h JOIN MstTbl t ON t.TblID=h.TblID
        LEFT JOIN PinTableSession s ON s.TblID=h.TblID
        LEFT JOIN MstWtr w ON w.WtrID=h.WtrID
        WHERE {' AND '.join(where)} ORDER BY h.KOTID""", **params)
    if not heads:
        return []
    ph, p = in_params("h", [h["KOTID"] for h in heads])
    lines = rows(conn, f"""
        SELECT d.KOTID, d.ItemID, d.SlNo, d.KotQty, d.Remarks, d.KOTRate, d.KOTAmt, i.ItemName, i.KCatID, i.BCatID
        FROM TrnDtlKOT d JOIN MstItem i ON i.ItemID=d.ItemID
        WHERE d.KOTID IN ({ph}) ORDER BY d.KOTID, d.SlNo""", **p)
    by: dict[int, list] = defaultdict(list)
    for ln in lines:
        by[ln["KOTID"]].append(ln)
    for h in heads:
        h["lines"] = by[h["KOTID"]]
        h["amount"] = money(sum(l["KOTAmt"] or 0 for l in h["lines"]))
        h["waiter"] = waiter_label(h.get("WTRNAME"), h.get("WtrCode"))
    return heads


def kds_status_map(conn: Connection, kot_ids: list[int]) -> dict[tuple[int, int], dict[str, Any]]:
    if not kot_ids:
        return {}
    ph, p = in_params("k", kot_ids)
    return {(r["KOTID"], r["KCatID"]): r for r in rows(conn, f"SELECT * FROM PinKdsTicket WHERE KOTID IN ({ph})", **p)}


def kds_item_status_map(conn: Connection, kot_ids: list[int]) -> dict[tuple[int, int], dict[str, Any]]:
    if not kot_ids:
        return {}
    ph, p = in_params("k", kot_ids)
    return {(r["KOTID"], r["ItemID"]): r for r in rows(conn, f"SELECT * FROM PinKdsItem WHERE KOTID IN ({ph})", **p)}


STALE_HOURS = 3  # a legacy KOT with no Kitchen Live status after this long has been served
KDS_RANK = {"N": 0, "C": 1, "R": 2, "S": 3}


def kot_kds_status(pin: dict[str, Any] | None, added_on: Any, billed: str | None = "N") -> str:
    """Kitchen status of a (KOT, station). KOTs sent by the legacy POS have no PinKdsTicket row:
    they count as new until STALE_HOURS have passed (or they are billed), then as served."""
    if pin:
        return pin["Status"]
    if billed == "Y":
        return "S"
    if added_on and dt.datetime.now() - added_on > dt.timedelta(hours=STALE_HOURS):
        return "S"
    return "N"


def item_kds_status(item_pin: dict[str, Any] | None, fallback_status: str) -> str:
    """An item with no PinKdsItem row of its own inherits the ticket's (group) status."""
    return item_pin["Status"] if item_pin else fallback_status


def kds_aggregate(statuses: list[str]) -> str:
    """A ticket's lane placement, derived from its items: the weakest (least advanced) link,
    except it only leaves a stage once every item has reached it."""
    if all(s == "S" for s in statuses):
        return "S"
    if all(s in ("R", "S") for s in statuses):
        return "R"
    if all(s == "N" for s in statuses):
        return "N"
    return "C"


def table_state(status: str, kots: list[dict[str, Any]], kds: dict[tuple[int, int], dict[str, Any]]) -> str:
    if status == "P":
        return "bill"
    if status != "O":
        return "free"
    st = []
    for k in kots:
        for kc in {l["KCatID"] for l in k["lines"] if (l["KotQty"] or 0) > 0}:
            st.append(kot_kds_status(kds.get((k["KOTID"], kc)), k.get("AddedOn")))
    if not st:
        return "seated"
    if any(s in ("N", "C") for s in st):
        return "cooking"
    if any(s == "R" for s in st):
        return "ready"
    return "dining"


def tables_live(conn: Connection, floor_id: int | None = None) -> list[dict[str, Any]]:
    sql = """
        SELECT t.TblID, t.TblCode, t.Status, t.PRICECATID, t.QuickServiceTable,
               l.FloorID, l.Zone, l.X, l.Z, l.Rot, l.Shape, l.Seats, s.BillPrintedOn, s.DiscPer
        FROM MstTbl t LEFT JOIN PinTableLayout l ON l.TblID=t.TblID
        LEFT JOIN PinTableSession s ON s.TblID=t.TblID
        WHERE t.TblID<>0 AND ISNULL(t.Inactive,'N')='N'"""
    params: dict[str, Any] = {}
    if floor_id:
        sql += " AND l.FloorID=:f"
        params["f"] = floor_id
    tbls = rows(conn, sql + " ORDER BY t.TblID", **params)
    busy = [t["TblID"] for t in tbls if t["Status"] in ("O", "P")]
    kots = open_kots(conn, busy) if busy else []
    kds = kds_status_map(conn, [k["KOTID"] for k in kots])
    by: dict[int, list] = defaultdict(list)
    for k in kots:
        by[k["TblID"]].append(k)
    out = []
    for t in tbls:
        ks = by[t["TblID"]]
        out.append({
            "id": t["TblID"], "code": t["TblCode"], "status": t["Status"] or "V",
            "state": table_state(t["Status"] or "V", ks, kds),
            "floorId": t["FloorID"], "zone": t["Zone"], "x": t["X"], "z": t["Z"], "rot": t["Rot"] or 0,
            "shape": t["Shape"] or "square", "seats": t["Seats"] or 4, "priceCatId": t["PRICECATID"],
            "kots": len(ks), "amount": money(sum(k["amount"] for k in ks)),
            "pax": max([k["NoOfPax"] or 0 for k in ks] or [0]),
            "since": min([k["AddedOn"] for k in ks], default=None),
            "lastOrderAt": max([k["AddedOn"] for k in ks], default=None),
            "waiterId": ks[-1]["WtrID"] if ks else None, "waiter": ks[-1]["waiter"] if ks else None,
            "billPrintedAt": t["BillPrintedOn"], "isParcel": (t["TblCode"] or "").lower() == "parcel",
        })
    return out


def menu(conn: Connection, tbl_id: int | None) -> dict[str, Any]:
    pcat = 1
    if tbl_id:
        pcat = scalar(conn, "SELECT ISNULL(PRICECATID,1) FROM MstTbl WHERE TblID=:t", t=tbl_id) or 1
    items = rows(conn, """
        SELECT i.ItemID, i.ItemCode, i.ItemName, i.ItemGroupID, i.KCatID, i.BCatID, i.ModGroupID,
               i.ShowInMenu, i.HotKey, p.ITEMRATE, m.ImageUrl, m.IsVeg
        FROM MstItem i JOIN MstItemPriceList p ON p.ItemID=i.ItemID AND p.PriceCatID=:pc
        LEFT JOIN PinItemMedia m ON m.ItemID=i.ItemID
        WHERE i.ItemID<>0 AND ISNULL(i.InActive,'N')<>'Y' AND p.ITEMRATE>0
        ORDER BY i.ItemGroupID, ISNULL(i.ITEMORDER,9999), i.ItemName""", pc=pcat)
    groups = rows(conn, "SELECT ItemGroupID, ItemGroupName, ParentGroupID FROM MstItemGroup WHERE ItemGroupID<>0 AND ISNULL(Inactive,'N')<>'Y'")
    mods: dict[int, list[str]] = defaultdict(list)
    for r in rows(conn, "SELECT ModGroupID, ModifierText FROM MstModGroupDtl ORDER BY ModGroupID, SlNo"):
        mods[r["ModGroupID"]].append(r["ModifierText"])
    used = {i["ItemGroupID"] for i in items}
    group_name = {g["ItemGroupID"]: g["ItemGroupName"] for g in groups}
    return {
        "priceCatId": pcat,
        "groups": [{"id": g["ItemGroupID"], "name": (g["ItemGroupName"] or "").strip(), "parentId": g["ParentGroupID"]}
                   for g in groups if g["ItemGroupID"] in used],
        "items": [{
            "id": i["ItemID"], "code": i["ItemCode"], "name": (i["ItemName"] or "").strip(),
            "groupId": i["ItemGroupID"], "kcatId": i["KCatID"], "bcatId": i["BCatID"], "rate": i["ITEMRATE"],
            "inMenu": (i["ShowInMenu"] or "N") == "Y", "hotKey": i["HotKey"],
            "veg": (i["IsVeg"] == "Y") if i["IsVeg"] else not NONVEG.search(i["ItemName"] or ""),
            "image": i["ImageUrl"], "modifiers": mods.get(i["ModGroupID"] or 0, []),
            "meals": meal_periods(i["ItemName"], group_name.get(i["ItemGroupID"])),
        } for i in items],
    }


# ------------------------------------------------------------------ KOT
def create_kot(conn: Connection, user: dict[str, Any], tbl_id: int, wtr_id: int | None, pax: int | None,
               lines: list[dict[str, Any]], kds_status: str = "N") -> dict[str, Any]:
    t = one(conn, "SELECT TblID, TblCode, Status, ISNULL(PRICECATID,1) AS pc, ISNULL(Inactive,'N') AS ina "
                  "FROM MstTbl WITH (UPDLOCK) WHERE TblID=:t", t=tbl_id)
    if not t or t["ina"] == "Y":
        raise HTTPException(404, "Table not found")
    merged: dict[int, dict[str, Any]] = {}
    for ln in lines:
        q = float(ln.get("qty") or 0)
        if q <= 0 or q > 999:
            raise HTTPException(400, "Quantity must be between 1 and 999")
        m = merged.setdefault(int(ln["itemId"]), {"qty": 0.0, "notes": []})
        m["qty"] += q
        note = ", ".join([*(ln.get("modifiers") or []), *([ln["note"]] if ln.get("note") else [])]).strip()
        if note:
            m["notes"].append(note)
    if not merged:
        raise HTTPException(400, "Add at least one item")
    ph, p = in_params("i", merged)
    priced = {r["ItemID"]: r for r in rows(conn, f"""
        SELECT i.ItemID, i.ItemName, i.KCatID, p.ITEMRATE FROM MstItem i
        JOIN MstItemPriceList p ON p.ItemID=i.ItemID AND p.PriceCatID=:pc
        WHERE i.ItemID IN ({ph}) AND ISNULL(i.InActive,'N')<>'Y'""", pc=t["pc"], **p)}
    missing = [i for i in merged if i not in priced or not priced[i]["ITEMRATE"]]
    if missing:
        raise HTTPException(400, f"Items without a price for this table: {missing}")

    ctr = counter(conn)
    kdate = today()
    kno = numbering.next_kot_no(conn, kdate)
    printno = numbering.print_kot_no(kdate.date(), kno)
    wtr = wtr_id if wtr_id is not None else (scalar(conn, "SELECT TOP 1 WtrID FROM TrnHdrKOT WHERE TblID=:t ORDER BY KOTID DESC", t=tbl_id) or 0)
    # PrintKOTNO is a computed column (ddmmyy-KOTNo); it is read back, never written
    ins = one(conn, """
        INSERT INTO TrnHdrKOT (KOTNo, KOTDate, TblID, WtrID, CustID, AddedBy, AddedOn, Billed, Cancelled, Prefix,
                               NoOfPax, PSysName, TimeOfKOT)
        OUTPUT INSERTED.KOTID, INSERTED.PrintKOTNO
        VALUES (:no, :d, :t, :w, 0, :by, :on, 'N', 'N', '', :pax, :ps, :tm)""",
        no=kno, d=kdate, t=tbl_id, w=wtr, by=added_by(user), on=now(), pax=max(1, int(pax or 1)),
        ps=ctr["SalesCounterCode"], tm=_hms())
    kot_id, printno = ins["KOTID"], ins["PrintKOTNO"] or printno
    kcats = set()
    for sl, (item_id, m) in enumerate(merged.items(), start=1):
        rate = priced[item_id]["ITEMRATE"]
        execute(conn, "INSERT INTO TrnDtlKOT (KOTID, ItemID, SlNo, KotQty, Remarks, KOTRate, KOTAmt, ItemExtraInfo) "
                      "VALUES (:k, :i, :s, :q, :r, :rt, :a, '')",
                k=kot_id, i=item_id, s=sl, q=m["qty"], r="; ".join(m["notes"])[:250], rt=rate, a=money(rate * m["qty"]))
        kcats.add(priced[item_id]["KCatID"] or 0)
    for kc in kcats:
        execute(conn, "INSERT INTO PinKdsTicket (KOTID, KCatID, Status, UpdatedBy) VALUES (:k, :c, :s, :u)",
                k=kot_id, c=kc, s=kds_status, u=added_by(user))
    if t["Status"] not in ("O", "P"):
        # a free table starts a new session: older unbilled legacy KOTs are not part of this order
        execute(conn, "DELETE FROM PinTableSession WHERE TblID=:t", t=tbl_id)
        execute(conn, "INSERT INTO PinTableSession (TblID, OpenedKOTID) VALUES (:t, :k)", t=tbl_id, k=kot_id)
    execute(conn, "UPDATE MstTbl SET Status='O' WHERE TblID=:t", t=tbl_id)   # as USP_ADD_KOT does
    audit(conn, user, "kot.create", "TrnHdrKOT", kot_id, f"table {t['TblCode']} items {len(merged)}")
    return {"kotId": kot_id, "kotNo": kno, "printKotNo": printno, "tableId": tbl_id, "tableCode": t["TblCode"]}


def cancel_kot_item(conn: Connection, user: dict[str, Any], kot_id: int, item_id: int, qty: float, reason: str) -> dict[str, Any]:
    if not reason or not reason.strip():
        raise HTTPException(400, "A reason is required to cancel an item")
    h = one(conn, "SELECT * FROM TrnHdrKOT WITH (UPDLOCK) WHERE KOTID=:k", k=kot_id)
    if not h or h["Billed"] == "Y" or (h["Cancelled"] or "N") == "Y":
        raise HTTPException(409, "This KOT is already billed or cancelled")
    d = one(conn, "SELECT * FROM TrnDtlKOT WITH (UPDLOCK) WHERE KOTID=:k AND ItemID=:i", k=kot_id, i=item_id)
    if not d or (d["KotQty"] or 0) <= 0:
        raise HTTPException(404, "Item not on this KOT")
    q = min(float(qty), float(d["KotQty"]))
    if q <= 0:
        raise HTTPException(400, "Quantity must be positive")
    ctr = counter(conn)
    cno = numbering.next_cancel_kot_no(conn, today())
    cid = scalar(conn, """
        INSERT INTO TrnHdrKotCancel (KOTNo, KOTDate, TblID, WtrID, AddedBy, AddedOn, Billed, Cancelled, PSysName, Prefix, NoOfPax)
        OUTPUT INSERTED.KOTID VALUES (:no, :d, :t, :w, :by, :on, 'N', 'N', :ps, '', :pax)""",
        no=cno, d=today(), t=h["TblID"], w=h["WtrID"], by=added_by(user), on=now(), ps=ctr["SalesCounterCode"], pax=h["NoOfPax"] or 1)
    execute(conn, "INSERT INTO TrnDtlKotCancel (KOTID, ItemID, SlNo, KotQty, Remarks, KOTRate, KOTAmt, ItemExtraInfo, OrgKOTID) "
                  "VALUES (:c, :i, :s, :q, :r, :rt, :a, NULL, :o)",
            c=cid, i=item_id, s=d["SlNo"], q=q, r=reason.strip()[:250], rt=d["KOTRate"], a=money(q * float(d["KOTRate"] or 0)), o=kot_id)
    left = float(d["KotQty"]) - q
    execute(conn, "UPDATE TrnDtlKOT SET KotQty=:q, KOTAmt=:a WHERE KOTID=:k AND ItemID=:i",
            q=left, a=money(left * float(d["KOTRate"] or 0)), k=kot_id, i=item_id)
    if not scalar(conn, "SELECT COUNT(*) FROM TrnDtlKOT WHERE KOTID=:k AND KotQty>0", k=kot_id):
        execute(conn, "UPDATE TrnHdrKOT SET Cancelled='Y' WHERE KOTID=:k", k=kot_id)
        execute(conn, "UPDATE PinToken SET Status='X' WHERE KOTID=:k", k=kot_id)
        if not open_kots(conn, [h["TblID"]]):
            execute(conn, "UPDATE MstTbl SET Status='V' WHERE TblID=:t", t=h["TblID"])
            execute(conn, "DELETE FROM PinTableSession WHERE TblID=:t", t=h["TblID"])
    audit(conn, user, "kot.cancel", "TrnHdrKOT", kot_id, f"item {item_id} qty {q}: {reason}")
    return {"cancelKotNo": cno, "remaining": left}


def shift_table(conn: Connection, user: dict[str, Any], from_id: int, to_id: int) -> dict[str, Any]:
    """Move (or merge) every open KOT of a table onto another table. KOTs are never re-sent."""
    if from_id == to_id:
        raise HTTPException(400, "Pick a different table")
    src = one(conn, "SELECT TblID, TblCode, Status FROM MstTbl WITH (UPDLOCK) WHERE TblID=:t", t=from_id)
    dst = one(conn, "SELECT TblID, TblCode, Status FROM MstTbl WITH (UPDLOCK) WHERE TblID=:t", t=to_id)
    if not src or not dst:
        raise HTTPException(404, "Table not found")
    kots = open_kots(conn, [from_id])
    if not kots:
        raise HTTPException(409, f"Table {src['TblCode']} has no open order")
    if dst["Status"] == "P":
        raise HTTPException(409, f"Table {dst['TblCode']} already has its bill printed")
    ph, p = in_params("k", [k["KOTID"] for k in kots])
    execute(conn, f"UPDATE TrnHdrKOT SET TblID=:to WHERE KOTID IN ({ph})", to=to_id, **p)
    first = min(k["KOTID"] for k in kots)
    sess = one(conn, "SELECT OpenedKOTID FROM PinTableSession WHERE TblID=:t", t=to_id)
    if dst["Status"] == "O" and sess:
        execute(conn, "UPDATE PinTableSession SET OpenedKOTID=:k WHERE TblID=:t", k=min(first, sess["OpenedKOTID"]), t=to_id)
    elif dst["Status"] != "O":
        execute(conn, "DELETE FROM PinTableSession WHERE TblID=:t", t=to_id)
        execute(conn, "INSERT INTO PinTableSession (TblID, OpenedKOTID) VALUES (:t, :k)", t=to_id, k=first)
    execute(conn, "DELETE FROM PinTableSession WHERE TblID=:t", t=from_id)
    execute(conn, "UPDATE MstTbl SET Status='O' WHERE TblID=:t", t=to_id)
    execute(conn, "UPDATE MstTbl SET Status='V' WHERE TblID=:t", t=from_id)
    merged = dst["Status"] == "O"
    audit(conn, user, "table.merge" if merged else "table.shift", "MstTbl", from_id, f"{src['TblCode']} -> {dst['TblCode']}")
    return {"moved": len(kots), "merged": merged, "from": src["TblCode"], "to": dst["TblCode"]}


# ------------------------------------------------------------------ table status
def _may(user: dict[str, Any], action: str) -> None:
    r = user.get("rights") or {}
    if not (r.get("admin") or (r.get("actions") or {}).get(action)):
        raise HTTPException(403, f"Not allowed: {action}")


def set_table_status(conn: Connection, user: dict[str, Any], tbl_id: int, action: str, reason: str = "") -> dict[str, Any]:
    """Staff override of a table's status: seat, ready, served, bill, reopen, free.
    An open order is never dropped silently: freeing a table with dishes cancels them with a reason."""
    t = one(conn, "SELECT TblID, TblCode, Status FROM MstTbl WITH (UPDLOCK) WHERE TblID=:t", t=tbl_id)
    if not t or (t["TblCode"] or "").lower() == "parcel":
        raise HTTPException(404, "Table not found")
    code, status = t["TblCode"], t["Status"] or "V"
    kots = open_kots(conn, [tbl_id]) if status in ("O", "P") else []
    if action == "seat":
        if status != "V":
            raise HTTPException(409, f"Table {code} is already occupied")
        # the session starts after the latest KOT so old unbilled legacy KOTs are not part of this order
        execute(conn, "DELETE FROM PinTableSession WHERE TblID=:t", t=tbl_id)
        execute(conn, "INSERT INTO PinTableSession (TblID, OpenedKOTID) "
                      "SELECT :t, ISNULL(MAX(KOTID),0)+1 FROM TrnHdrKOT", t=tbl_id)
        execute(conn, "UPDATE MstTbl SET Status='O' WHERE TblID=:t", t=tbl_id)
    elif action in ("ready", "served"):
        if not kots:
            raise HTTPException(409, f"Table {code} has no open order")
        kds = kds_status_map(conn, [k["KOTID"] for k in kots])
        target = "R" if action == "ready" else "S"
        behind = ("N", "C") if action == "ready" else ("N", "C", "R")
        for k in kots:
            for kc in {l["KCatID"] or 0 for l in k["lines"] if (l["KotQty"] or 0) > 0}:
                if kot_kds_status(kds.get((k["KOTID"], kc)), k.get("AddedOn")) in behind:
                    kds_set(conn, user, k["KOTID"], kc, target)
    elif action == "bill":
        _may(user, "generateBill")
        disc = float(scalar(conn, "SELECT DiscPer FROM PinTableSession WHERE TblID=:t", t=tbl_id) or 0)
        print_bill(conn, user, tbl_id, disc)
    elif action == "reopen":
        _may(user, "generateBill")
        if status != "P":
            raise HTTPException(409, f"Table {code} has no printed bill")
        execute(conn, "UPDATE MstTbl SET Status='O' WHERE TblID=:t", t=tbl_id)
        execute(conn, "UPDATE PinTableSession SET BillPrintedOn=NULL WHERE TblID=:t", t=tbl_id)
    elif action == "free":
        lines = [(k["KOTID"], l["ItemID"], float(l["KotQty"])) for k in kots for l in k["lines"] if (l["KotQty"] or 0) > 0]
        if lines:
            _may(user, "cancelKot")
            if len(reason.strip()) < 2:
                raise HTTPException(400, "A reason is required to cancel the order")
            for kot_id, item_id, qty in lines:
                cancel_kot_item(conn, user, kot_id, item_id, qty, reason)
        execute(conn, "UPDATE MstTbl SET Status='V' WHERE TblID=:t", t=tbl_id)
        execute(conn, "DELETE FROM PinTableSession WHERE TblID=:t", t=tbl_id)
    else:
        raise HTTPException(400, "Unknown table action")
    audit(conn, user, "table." + action, "MstTbl", tbl_id, reason)
    return {"tableId": tbl_id, "code": code, "action": action}


# ------------------------------------------------------------------ bill
def bill_lines(kots: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out = []
    for k in kots:
        for l in k["lines"]:
            if (l["KotQty"] or 0) > 0:
                out.append({"ItemID": l["ItemID"], "ItemName": l["ItemName"], "KotID": l["KOTID"], "KOTNo": k["KOTNo"],
                            "SVTPRODQTY": float(l["KotQty"]), "SVTPRODRATE": float(l["KOTRate"] or 0),
                            "SVTPRODAMOUNT": float(l["KOTAmt"] or 0), "BCATID": float(l["BCatID"] or 0),
                            "remarks": l["Remarks"]})
    return out


def bill_compute(conn: Connection, kots: list[dict[str, Any]], disc_per: float = 0.0, card: float = 0.0) -> dict[str, Any]:
    doc = get_doc(conn, INVOICE_DOC)
    lines = bill_lines(kots)
    hdr = compute(doc["fields"], {"DISCPER": disc_per or 0, "CARDAMT": card or 0}, lines)
    bc_doc = get_doc(conn, INVOICE_BC_DOC)
    groups: dict[int, float] = defaultdict(float)
    for l in lines:
        groups[int(l["BCATID"])] += l["SVTPRODAMOUNT"]
    bc_rows = [{"BCATID": b, "TOTITEMAMT": money(a), "VATAMT": 0, "SCPER": 0, "SBCPER": 0} for b, a in sorted(groups.items())]
    compute(bc_doc["fields"], {}, bc_rows)
    return {"header": hdr, "lines": lines, "categories": bc_rows}


def bill_preview(conn: Connection, tbl_id: int, disc_per: float | None = None, kot_ids: list[int] | None = None) -> dict[str, Any]:
    t = one(conn, "SELECT t.TblID, t.TblCode, t.Status, s.DiscPer, s.BillPrintedOn FROM MstTbl t "
                  "LEFT JOIN PinTableSession s ON s.TblID=t.TblID WHERE t.TblID=:t", t=tbl_id)
    if not t:
        raise HTTPException(404, "Table not found")
    kots = open_kots(conn, [tbl_id], kot_ids)
    if not kots:
        raise HTTPException(409, f"Table {t['TblCode']} has no open order")
    disc = float(disc_per if disc_per is not None else (t["DiscPer"] or 0))
    b = bill_compute(conn, kots, disc)
    comp = one(conn, "SELECT TOP 1 CompName, Address1, Address2, Address3, PhNo, MobileNo, GSTNO, STATENAME FROM MstComp") or {}
    w = kots[0]
    return {
        "table": {"id": t["TblID"], "code": t["TblCode"], "status": t["Status"]},
        "company": comp, "kots": [{"id": k["KOTID"], "no": k["KOTNo"], "printNo": k["PrintKOTNO"]} for k in kots],
        "kotNoString": ",".join(str(k["KOTNo"]) for k in kots),
        "pax": max(k["NoOfPax"] or 1 for k in kots), "waiterId": w["WtrID"], "waiter": w["waiter"],
        "discPer": disc, "billPrintedAt": t["BillPrintedOn"], **b,
    }


def print_bill(conn: Connection, user: dict[str, Any], tbl_id: int, disc_per: float) -> dict[str, Any]:
    if disc_per < 0 or disc_per > 100:
        raise HTTPException(400, "Discount must be 0-100%")
    prev = bill_preview(conn, tbl_id, disc_per)
    if not scalar(conn, "SELECT COUNT(*) FROM PinTableSession WHERE TblID=:t", t=tbl_id):
        execute(conn, "INSERT INTO PinTableSession (TblID, OpenedKOTID) VALUES (:t, :k)", t=tbl_id, k=min(k["id"] for k in prev["kots"]))
    execute(conn, "UPDATE PinTableSession SET DiscPer=:d, BillPrintedOn=GETDATE() WHERE TblID=:t", d=disc_per, t=tbl_id)
    execute(conn, "UPDATE MstTbl SET Status='P' WHERE TblID=:t", t=tbl_id)
    audit(conn, user, "bill.print", "MstTbl", tbl_id, f"value {prev['header'].get('INVVALUE')}")
    return prev


def settle(conn: Connection, user: dict[str, Any], tbl_id: int, cash: float, card: float, upi: float,
           disc_per: float | None = None, kot_ids: list[int] | None = None, contact: str = "", customer: str = "",
           demo_no: str | None = None) -> dict[str, Any]:
    """Receive Payment: writes the invoice exactly like the legacy app (Paid='Y').
    `demo_no` is only for tagged sample data: it keeps the bill out of the real number series."""
    t = one(conn, "SELECT TblID, TblCode, Status FROM MstTbl WITH (UPDLOCK) WHERE TblID=:t", t=tbl_id)
    if not t:
        raise HTTPException(404, "Table not found")
    kots = open_kots(conn, [tbl_id], kot_ids)
    if not kots:
        raise HTTPException(409, f"Table {t['TblCode']} has no open order to settle")
    ph, p = in_params("k", [k["KOTID"] for k in kots])
    locked = scalar(conn, f"SELECT COUNT(*) FROM TrnHdrKOT WITH (UPDLOCK, HOLDLOCK) WHERE KOTID IN ({ph}) AND Billed='N'", **p)
    if locked != len(kots):
        raise HTTPException(409, "These KOTs were billed by someone else, refresh and try again")
    if disc_per is None:
        disc_per = float(scalar(conn, "SELECT DiscPer FROM PinTableSession WHERE TblID=:t", t=tbl_id) or 0)
    cash, card, upi = (max(0.0, float(x or 0)) for x in (cash, card, upi))
    b = bill_compute(conn, kots, disc_per, card)
    h = b["header"]
    value = float(h.get("INVVALUE") or 0)
    if money(card + upi) > value:
        raise HTTPException(400, "Card + UPI is more than the bill")
    if money(cash + card + upi) < value:
        raise HTTPException(400, f"Payment is short by {money(value - cash - card - upi)}")
    cash_net = money(value - card - upi)
    tendered = money(cash + card + upi)

    inv_id, inv_no = write_invoice(conn, user, tbl_id=tbl_id, wtr_id=kots[0]["WtrID"], pax=max(k["NoOfPax"] or 1 for k in kots),
                                   kot_nos=[k["KOTNo"] for k in kots], b=b, disc_per=disc_per or 0, cash=cash_net, card=card, upi=upi,
                                   contact=contact, customer=customer, inv_no=demo_no, inv_cno=0 if demo_no else None)
    execute(conn, f"UPDATE TrnHdrKOT SET Billed='Y' WHERE KOTID IN ({ph})", **p)
    execute(conn, f"UPDATE PinToken SET INVID=:i, Paid='Y' WHERE KOTID IN ({ph})", i=inv_id, **p)
    if open_kots(conn, [tbl_id]):
        execute(conn, "UPDATE MstTbl SET Status='O' WHERE TblID=:t", t=tbl_id)
    else:
        execute(conn, "UPDATE MstTbl SET Status='V' WHERE TblID=:t", t=tbl_id)
        execute(conn, "DELETE FROM PinTableSession WHERE TblID=:t", t=tbl_id)
    audit(conn, user, "bill.settle", "TrnHdrINV", inv_id, f"{inv_no} {value}")
    return {"invId": inv_id, "invNo": inv_no, "value": value, "change": money(tendered - value), **b,
            "cash": cash_net, "card": card, "upi": upi}


def split_bills(conn: Connection, kots: list[dict[str, Any]], bills: list[list[dict[str, Any]]]) -> list[list[dict[str, Any]]]:
    """Share the open KOT lines out between bills. Every quantity must be on exactly one bill.
    Returns, per bill, KOT dicts holding only that bill's lines."""
    open_qty = {(l["KOTID"], l["ItemID"]): float(l["KotQty"]) for k in kots for l in k["lines"] if (l["KotQty"] or 0) > 0}
    used: dict[tuple[int, int], float] = defaultdict(float)
    out = []
    for alloc in bills:
        want: dict[tuple[int, int], float] = defaultdict(float)
        for a in alloc:
            key = (int(a["kotId"]), int(a["itemId"]))
            q = float(a["qty"])
            if q <= 0 or key not in open_qty:
                raise HTTPException(409, "The order changed, refresh and split again")
            want[key] += q
            used[key] += q
        if not want:
            raise HTTPException(400, "Every bill needs at least one item")
        part = []
        for k in kots:
            lines = []
            for l in k["lines"]:
                q = want.get((l["KOTID"], l["ItemID"]))
                if not q:
                    continue
                whole = abs(q - float(l["KotQty"])) < 1e-6
                lines.append({**l, "KotQty": q, "KOTAmt": l["KOTAmt"] if whole else money(float(l["KOTRate"] or 0) * q)})
            if lines:
                part.append({**k, "lines": lines})
        out.append(part)
    if any(abs(used.get(key, 0) - q) > 1e-6 for key, q in open_qty.items()):
        raise HTTPException(400, "Every item must be on a bill, no more than was ordered")
    return out


def split_preview(conn: Connection, tbl_id: int, bills: list[list[dict[str, Any]]], disc_per: float = 0.0,
                  kot_ids: list[int] | None = None) -> list[dict[str, Any]]:
    """Totals of each bill. Unallocated items are allowed here; settling requires all of them."""
    kots = open_kots(conn, [tbl_id], kot_ids)
    if not kots:
        raise HTTPException(409, "This table has no open order")
    by_key = {(l["KOTID"], l["ItemID"]): l for k in kots for l in k["lines"]}
    out = []
    for alloc in bills:
        lines = []
        for a in alloc:
            l = by_key.get((int(a["kotId"]), int(a["itemId"])))
            if not l:
                raise HTTPException(409, "The order changed, refresh and split again")
            q = min(float(a["qty"]), float(l["KotQty"] or 0))
            if q > 0:
                lines.append({**l, "KotQty": q, "KOTAmt": money(float(l["KOTRate"] or 0) * q)})
        out.append(bill_compute(conn, [{**kots[0], "lines": lines}], disc_per)["header"] if lines else {})
    return out


def settle_split(conn: Connection, user: dict[str, Any], tbl_id: int, bills: list[dict[str, Any]], disc_per: float = 0.0,
                 kot_ids: list[int] | None = None) -> list[dict[str, Any]]:
    """Split by items: one invoice per bill, all written in the caller's transaction, so a KOT is never
    left half billed. Each bill: {"lines": [{kotId, itemId, qty}], "cash", "card", "upi"}."""
    t = one(conn, "SELECT TblID, TblCode FROM MstTbl WITH (UPDLOCK) WHERE TblID=:t", t=tbl_id)
    if not t:
        raise HTTPException(404, "Table not found")
    if len(bills) < 2:
        raise HTTPException(400, "A split needs at least two bills")
    ids = [k["KOTID"] for k in open_kots(conn, [tbl_id], kot_ids)]
    if not ids:
        raise HTTPException(409, f"Table {t['TblCode']} has no open order to settle")
    ph, p = in_params("k", ids)
    locked = scalar(conn, f"SELECT COUNT(*) FROM TrnHdrKOT WITH (UPDLOCK, HOLDLOCK) WHERE KOTID IN ({ph}) AND Billed='N'", **p)
    if locked != len(ids):
        raise HTTPException(409, "These KOTs were billed by someone else, refresh and try again")
    kots = open_kots(conn, [tbl_id], ids)
    out = []
    # The legacy unique index on TrnHdrINV covers AddedOn (to the minute), value, KOT numbers, table and
    # waiter, so identical bills of one split are stamped a minute apart.
    start = dt.datetime.now()
    step = dt.timedelta(minutes=-1 if (start - dt.timedelta(minutes=len(bills))).date() == start.date() else 1)
    seen: dict[tuple[float, str, int], int] = defaultdict(int)
    for bill, part in zip(bills, split_bills(conn, kots, [b["lines"] for b in bills])):
        cash, card, upi = (max(0.0, float(bill.get(m) or 0)) for m in ("cash", "card", "upi"))
        b = bill_compute(conn, part, disc_per, card)
        value = float(b["header"].get("INVVALUE") or 0)
        if money(card + upi) > value:
            raise HTTPException(400, "Card + UPI is more than the bill")
        if money(cash + card + upi) < value:
            raise HTTPException(400, f"Payment is short by {money(value - cash - card - upi)}")
        cash_net = money(value - card - upi)
        same = (value, ",".join(str(k["KOTNo"]) for k in part), part[0]["WtrID"])
        at = start + step * seen[same]
        seen[same] += 1
        inv_id, inv_no = write_invoice(conn, user, at=at, tbl_id=tbl_id, wtr_id=part[0]["WtrID"],
                                       pax=max(k["NoOfPax"] or 1 for k in part), kot_nos=[k["KOTNo"] for k in part],
                                       b=b, disc_per=disc_per or 0, cash=cash_net, card=card, upi=upi)
        audit(conn, user, "bill.split", "TrnHdrINV", inv_id, f"{inv_no} {value}")
        out.append({"invId": inv_id, "invNo": inv_no, "value": value, "change": money(cash + card + upi - value), **b,
                    "cash": cash_net, "card": card, "upi": upi, "kotNoString": ",".join(str(k["KOTNo"]) for k in part)})
    execute(conn, f"UPDATE TrnHdrKOT SET Billed='Y' WHERE KOTID IN ({ph})", **p)
    execute(conn, f"UPDATE PinToken SET INVID=:i, Paid='Y' WHERE KOTID IN ({ph})", i=out[0]["invId"], **p)
    if open_kots(conn, [tbl_id]):
        execute(conn, "UPDATE MstTbl SET Status='O' WHERE TblID=:t", t=tbl_id)
    else:
        execute(conn, "UPDATE MstTbl SET Status='V' WHERE TblID=:t", t=tbl_id)
        execute(conn, "DELETE FROM PinTableSession WHERE TblID=:t", t=tbl_id)
    return out


def write_invoice(conn: Connection, user: dict[str, Any], *, tbl_id: int, wtr_id: int, pax: int, kot_nos: list[int],
                  b: dict[str, Any], disc_per: float, cash: float, card: float, upi: float, contact: str = "", customer: str = "",
                  at: dt.datetime | None = None, inv_no: str | None = None, inv_cno: int | None = None) -> tuple[int, str]:
    """Insert TrnHdrINV + TrnDtlINV + TrnHdrINVBC the way the legacy app does (Paid='Y').
    `inv_no`/`inv_cno` override the series (used only by the tagged sample data)."""
    h = b["header"]
    ctr = counter(conn)
    at = at or dt.datetime.now()
    d0 = dt.datetime.combine(at.date(), dt.time())
    if inv_no is None:
        inv = numbering.next_invoice(conn, ctr["SalesCounterID"], at.date())
        fy, inv_cno, inv_no = inv["finYear"], inv["invCNo"], inv["invNo"]
    else:
        fy = numbering.fin_year(conn, at.date())
    bill_count = int(scalar(conn, "SELECT COUNT(*) FROM TrnHdrINV WHERE AddedOn>=:a AND INVDate=:d", a=d0 - dt.timedelta(days=1), d=d0) or 0) + 1
    inv_id = scalar(conn, """
        INSERT INTO TrnHdrINV (INVDate, FinYear, SalesCounterID, CustID, InvCNo, INVNO, AddID, Authorised, Cancelled,
            AddedBy, AddedOn, SALETYP, INVVALUE, TblID, WtrID, TOTBASICAMT, InvTime, Paid, PSysName, NoOfPax, BillCount,
            KotCount, KotNoString, CASHAMT, CARDAMT, UPIAMT, BARTOT, FOODTOT, CGSTPER, CGSTAMT, SGSTPER, SGSTAMT,
            RNDOFFAMT, TOTALVAL, DISCPER, DISCAMT, SUBTOT, ContactNo, DelAdd1)
        OUTPUT INSERTED.INVID
        VALUES (:d, :fy, :sc, 0, :cno, :invno, 0, 'Y', 'N', :by, :on, :st, :val, :t, :w, :basic, :tm, 'Y', :ps, :pax, :bc,
            :kc, :kns, :cash, :card, :upi, :bar, :food, :cgp, :cga, :sgp, :sga, :rnd, :tot, :dp, :da, :sub, :contact, :cust)""",
        d=d0, fy=fy, sc=ctr["SalesCounterID"], cno=inv_cno, invno=inv_no, by=added_by(user), on=at.replace(second=0, microsecond=0),
        st="CARD" if card and not cash and not upi else "CASH", val=h.get("INVVALUE", 0), t=tbl_id, w=wtr_id,
        basic=h.get("TOTBASICAMT", 0), tm=at.strftime("%H:%M:%S"), ps=ctr["SalesCounterCode"], pax=pax,
        bc=bill_count, kc=len(kot_nos), kns=",".join(str(k) for k in kot_nos)[:250], cash=cash, card=card, upi=upi,
        bar=h.get("BARTOT", 0), food=h.get("FOODTOT", 0), cgp=h.get("CGSTPER", 0), cga=h.get("CGSTAMT", 0),
        sgp=h.get("SGSTPER", 0), sga=h.get("SGSTAMT", 0), rnd=h.get("RNDOFFAMT", 0), tot=h.get("TOTALVAL", 0),
        dp=disc_per or 0, da=h.get("DISCAMT", 0), sub=h.get("SUBTOT", 0), contact=(contact or "")[:50], cust=(customer or "")[:50])
    for sl, l in enumerate(b["lines"], start=1):
        execute(conn, "INSERT INTO TrnDtlINV (INVID, SlNo, ItemID, INVQty, KotID, InvRate, InvAmt, BCATID) "
                      "VALUES (:i, :s, :it, :q, :k, :r, :a, :b)",
                i=inv_id, s=sl, it=l["ItemID"], q=l["SVTPRODQTY"], k=l["KotID"], r=l["SVTPRODRATE"], a=l["SVTPRODAMOUNT"], b=l["BCATID"])
    for c in b["categories"]:
        execute(conn, "INSERT INTO TrnHdrINVBC (INVID, BCatID, TotItemAmt, VATAMT, SUBTOTAMT, SCPER, SCAMT, SBCPER, SBCAMT, BCATTOT) "
                      "VALUES (:i, :b, :t, :v, :s, :scp, :sca, :sbp, :sba, :tot)",
                i=inv_id, b=c["BCATID"], t=c["TOTITEMAMT"], v=c.get("VATAMT", 0), s=c.get("SUBTOTAMT", 0), scp=c.get("SCPER", 0),
                sca=c.get("SCAMT", 0), sbp=c.get("SBCPER", 0), sba=c.get("SBCAMT", 0), tot=c.get("BCATTOT", 0))
    return inv_id, inv_no


def direct_bill(conn: Connection, user: dict[str, Any], tbl_id: int | None, wtr_id: int | None, pax: int | None,
                lines: list[dict[str, Any]], cash: float, card: float, upi: float, disc_per: float = 0.0,
                customer: str = "", phone: str = "", kitchen: bool = True) -> dict[str, Any]:
    """Cashier's bill without the order flow: KOT and invoice in the caller's transaction, so a failed
    payment leaves nothing behind. `tbl_id` None is takeaway; `kitchen` False keeps it off Kitchen Live."""
    takeaway = tbl_id is None
    token_no = None
    if takeaway:
        tbl_id = parcel_table_id(conn)
        if not tbl_id:
            raise HTTPException(500, "No 'Parcel' table in MstTbl")
    before = scalar(conn, "SELECT Status FROM MstTbl WHERE TblID=:t", t=tbl_id)
    if takeaway and kitchen:
        kot = create_token(conn, user, lines, customer, phone, "", wtr_id)
        token_no = kot["tokenNo"]
    else:
        kot = create_kot(conn, user, tbl_id, wtr_id, pax, lines, kds_status="N" if kitchen else "S")
    preview = bill_preview(conn, tbl_id, disc_per, [kot["kotId"]])
    bill = settle(conn, user, tbl_id, cash, card, upi, disc_per, [kot["kotId"]], phone, customer)
    if before == "P" and open_kots(conn, [tbl_id]):
        execute(conn, "UPDATE MstTbl SET Status='P' WHERE TblID=:t", t=tbl_id)   # the earlier bill is still due
    return {"bill": bill, "preview": preview, "tokenNo": token_no, "kot": kot}


def bills_today(conn: Connection) -> list[dict[str, Any]]:
    data = rows(conn, """
        SELECT TOP 500 i.INVID, i.INVNO, i.InvTime, i.INVVALUE, i.CASHAMT, i.CARDAMT, i.UPIAMT, i.NoOfPax, i.AddedBy, t.TblCode
        FROM TrnHdrINV i LEFT JOIN MstTbl t ON t.TblID=i.TblID
        WHERE i.INVDate=:d AND ISNULL(i.Cancelled,'N')<>'Y' ORDER BY i.INVID DESC""", d=today())
    return [{"invId": r["INVID"], "invNo": r["INVNO"], "time": r["InvTime"], "value": r["INVVALUE"],
             "cash": r["CASHAMT"] or 0, "card": r["CARDAMT"] or 0, "upi": r["UPIAMT"] or 0, "pax": r["NoOfPax"],
             "by": r["AddedBy"], "table": r["TblCode"], "takeaway": (r["TblCode"] or "").lower() == "parcel"} for r in data]


def invoice(conn: Connection, inv_id: int) -> dict[str, Any]:
    h = one(conn, """SELECT i.*, t.TblCode, w.WTRNAME, w.WtrCode FROM TrnHdrINV i
                     LEFT JOIN MstTbl t ON t.TblID=i.TblID LEFT JOIN MstWtr w ON w.WtrID=i.WtrID WHERE i.INVID=:i""", i=inv_id)
    if not h:
        raise HTTPException(404, "Bill not found")
    lines = rows(conn, """SELECT d.SlNo, d.ItemID, i.ItemName, d.INVQty, d.InvRate, d.InvAmt, d.BCATID, d.KotID
                          FROM TrnDtlINV d JOIN MstItem i ON i.ItemID=d.ItemID WHERE d.INVID=:i ORDER BY d.SlNo""", i=inv_id)
    comp = one(conn, "SELECT TOP 1 CompName, Address1, Address2, Address3, PhNo, MobileNo, GSTNO, STATENAME FROM MstComp") or {}
    h["waiter"] = waiter_label(h.get("WTRNAME"), h.get("WtrCode"))
    return {"header": h, "lines": lines, "company": comp}


# ------------------------------------------------------------------ kitchen
def kds_tickets(conn: Connection, include_done: bool = False) -> list[dict[str, Any]]:
    d0 = today()
    # today's KOTs sit at the top of the clustered key: find where they start, then seek from there
    lo = scalar(conn, "SELECT MIN(KOTID) FROM TrnHdrKOT WHERE KOTID > :w AND KOTDate=:d", w=kot_floor(conn), d=d0)
    if lo is None:
        return []
    data = rows(conn, """
        SELECT h.KOTID, h.KOTNo, h.PrintKOTNO, h.TblID, t.TblCode, h.WtrID, w.WTRNAME, w.WtrCode, h.AddedOn, h.TimeOfKOT,
               h.Billed, h.NoOfPax, d.ItemID, i.ItemName, ISNULL(i.KCatID,0) AS KCatID, d.KotQty, d.Remarks, d.SlNo
        FROM TrnHdrKOT h JOIN TrnDtlKOT d ON d.KOTID=h.KOTID JOIN MstItem i ON i.ItemID=d.ItemID
        LEFT JOIN MstTbl t ON t.TblID=h.TblID LEFT JOIN MstWtr w ON w.WtrID=h.WtrID
        WHERE h.KOTID >= :lo AND d.KOTID >= :lo AND h.KOTDate=:d AND ISNULL(h.Cancelled,'N')<>'Y' AND d.KotQty>0
        ORDER BY h.KOTID, d.SlNo""", lo=lo, d=d0)
    kot_ids = sorted({r["KOTID"] for r in data})
    st = kds_status_map(conn, kot_ids)
    item_st = kds_item_status_map(conn, kot_ids)
    tokens = {}
    if kot_ids:
        ph, p = in_params("k", kot_ids)
        tokens = {r["KOTID"]: r for r in rows(conn, f"SELECT KOTID, TokenNo, CustName, Status, Paid FROM PinToken WHERE KOTID IN ({ph})", **p)}
    kcat = {r["KCatID"]: (r["kcatname"] or r["KCatCode"] or "").strip() for r in rows(conn, "SELECT KCatID, KCatCode, kcatname FROM MstKCat")}
    tickets: dict[tuple[int, int], dict[str, Any]] = {}
    overdue = get_settings().kds_overdue_min
    for r in data:
        key = (r["KOTID"], r["KCatID"])
        pin = st.get(key)
        status = kot_kds_status(pin, r["AddedOn"], r["Billed"])
        t = tickets.get(key)
        if not t:
            created = r["AddedOn"]
            if r.get("TimeOfKOT") and re.match(r"^\d\d:\d\d(:\d\d)?$", r["TimeOfKOT"]):
                hh, mm, *ss = (int(x) for x in r["TimeOfKOT"].split(":"))
                created = r["AddedOn"].replace(hour=hh, minute=mm, second=ss[0] if ss else 0)
            tok = tokens.get(r["KOTID"])
            t = tickets[key] = {
                "kotId": r["KOTID"], "kcatId": r["KCatID"], "station": kcat.get(r["KCatID"], "Kitchen") or "Kitchen",
                "kotNo": r["KOTNo"], "printKotNo": r["PrintKOTNO"], "tableId": r["TblID"], "table": r["TblCode"],
                "waiter": waiter_label(r.get("WTRNAME"), r.get("WtrCode")), "pax": r["NoOfPax"],
                "status": status, "createdAt": created, "startedAt": pin and pin["StartedOn"], "readyAt": pin and pin["ReadyOn"],
                "token": tok and {"no": tok["TokenNo"], "name": tok["CustName"], "paid": tok["Paid"] == "Y"},
                "parcel": (r["TblCode"] or "").lower() == "parcel", "overdueMin": overdue, "items": [],
            }
        item_status = item_kds_status(item_st.get((r["KOTID"], r["ItemID"])), status)
        t["items"].append({"itemId": r["ItemID"], "name": r["ItemName"], "qty": r["KotQty"], "note": r["Remarks"], "status": item_status})
    for t in tickets.values():
        t["status"] = kds_aggregate([i["status"] for i in t["items"]])
    out = [t for t in tickets.values() if include_done or t["status"] != "S"]
    return sorted(out, key=lambda t: (t["createdAt"], t["kotId"]))


NEXT_KDS = {"N": "C", "C": "R", "R": "S"}


def _set_ticket_status(conn: Connection, user: dict[str, Any], kot_id: int, kcat_id: int, status: str) -> dict[str, Any]:
    """Upsert the (KOT, station) status and the parcel-token aggregation. Does not touch per-item rows."""
    stamp = {"C": "StartedOn", "R": "ReadyOn", "S": "ServedOn"}.get(status)
    cur = one(conn, "SELECT Status FROM PinKdsTicket WITH (UPDLOCK) WHERE KOTID=:k AND KCatID=:c", k=kot_id, c=kcat_id)
    if cur:
        sql = "UPDATE PinKdsTicket SET Status=:s, UpdatedBy=:u, UpdatedOn=GETDATE()"
        if stamp:
            sql += f", {stamp}=ISNULL({stamp}, GETDATE())"
        execute(conn, sql + " WHERE KOTID=:k AND KCatID=:c", s=status, u=added_by(user), k=kot_id, c=kcat_id)
    else:
        if not scalar(conn, "SELECT COUNT(*) FROM TrnHdrKOT WHERE KOTID=:k", k=kot_id):
            raise HTTPException(404, "KOT not found")
        cols = "KOTID, KCatID, Status, UpdatedBy" + (f", {stamp}" if stamp else "")
        vals = ":k, :c, :s, :u" + (", GETDATE()" if stamp else "")
        execute(conn, f"INSERT INTO PinKdsTicket ({cols}) VALUES ({vals})", k=kot_id, c=kcat_id, s=status, u=added_by(user))
    # a parcel token is ready when every station of its KOT is ready
    tok = one(conn, "SELECT TokenID, Status FROM PinToken WHERE KOTID=:k", k=kot_id)
    if tok and tok["Status"] in ("C", "R"):
        pending = scalar(conn, """SELECT COUNT(*) FROM (SELECT DISTINCT ISNULL(i.KCatID,0) kc FROM TrnDtlKOT d
                                  JOIN MstItem i ON i.ItemID=d.ItemID WHERE d.KOTID=:k AND d.KotQty>0) x
                                  LEFT JOIN PinKdsTicket p ON p.KOTID=:k AND p.KCatID=x.kc
                                  WHERE ISNULL(p.Status,'N') IN ('N','C')""", k=kot_id)
        execute(conn, "UPDATE PinToken SET Status=:s WHERE TokenID=:t", s="C" if pending else "R", t=tok["TokenID"])
    return {"kotId": kot_id, "kcatId": kcat_id, "status": status}


def _item_upsert(conn: Connection, user: dict[str, Any], kot_id: int, item_id: int, status: str) -> None:
    stamp = {"C": "StartedOn", "R": "ReadyOn", "S": "ServedOn"}.get(status)
    cur = one(conn, "SELECT Status FROM PinKdsItem WITH (UPDLOCK) WHERE KOTID=:k AND ItemID=:i", k=kot_id, i=item_id)
    if cur:
        sql = "UPDATE PinKdsItem SET Status=:s, UpdatedBy=:u, UpdatedOn=GETDATE()"
        if stamp:
            sql += f", {stamp}=ISNULL({stamp}, GETDATE())"
        execute(conn, sql + " WHERE KOTID=:k AND ItemID=:i", s=status, u=added_by(user), k=kot_id, i=item_id)
    else:
        cols = "KOTID, ItemID, Status, UpdatedBy" + (f", {stamp}" if stamp else "")
        vals = ":k, :i, :s, :u" + (", GETDATE()" if stamp else "")
        execute(conn, f"INSERT INTO PinKdsItem ({cols}) VALUES ({vals})", k=kot_id, i=item_id, s=status, u=added_by(user))


def kds_set(conn: Connection, user: dict[str, Any], kot_id: int, kcat_id: int, status: str) -> dict[str, Any]:
    """Bulk/whole-ticket move (Start cooking, Move back, legacy call sites). Cascades to every item
    it covers so per-item views (TableOrder) never go stale after a bulk action: items behind the new
    status are advanced to it; a backward move (undo) forces every item back, since it is an explicit
    override of the whole ticket."""
    if status not in ("N", "C", "R", "S"):
        raise HTTPException(400, "Status must be N, C, R or S")
    before = one(conn, "SELECT Status FROM PinKdsTicket WHERE KOTID=:k AND KCatID=:c", k=kot_id, c=kcat_id)
    cur_rank = KDS_RANK.get(before["Status"] if before else "N", 0)
    target_rank = KDS_RANK[status]
    r = _set_ticket_status(conn, user, kot_id, kcat_id, status)

    item_rows = rows(conn, """SELECT d.ItemID FROM TrnDtlKOT d JOIN MstItem i ON i.ItemID=d.ItemID
                              WHERE d.KOTID=:k AND ISNULL(i.KCatID,0)=:c AND d.KotQty>0""", k=kot_id, c=kcat_id)
    item_pins = kds_item_status_map(conn, [kot_id])
    fallback = before["Status"] if before else "N"
    for row in item_rows:
        eff = item_kds_status(item_pins.get((kot_id, row["ItemID"])), fallback)
        if target_rank >= cur_rank:
            if KDS_RANK[eff] < target_rank:   # advance laggards only — never regress an item already ahead
                _item_upsert(conn, user, kot_id, row["ItemID"], status)
        else:
            _item_upsert(conn, user, kot_id, row["ItemID"], status)   # explicit rollback: force all back
    return r


def kds_item_set(conn: Connection, user: dict[str, Any], kot_id: int, kcat_id: int, item_id: int, status: str) -> dict[str, Any]:
    """Mark ONE item within a ticket, then resync the ticket's own (derived) status from all its items."""
    if status not in ("N", "C", "R", "S"):
        raise HTTPException(400, "Status must be N, C, R or S")
    d = one(conn, """SELECT d.ItemID FROM TrnDtlKOT d JOIN MstItem i ON i.ItemID=d.ItemID
                     WHERE d.KOTID=:k AND d.ItemID=:it AND ISNULL(i.KCatID,0)=:c AND d.KotQty>0""",
            k=kot_id, it=item_id, c=kcat_id)
    if not d:
        raise HTTPException(404, "Item not on this ticket")
    _item_upsert(conn, user, kot_id, item_id, status)

    item_rows = rows(conn, """SELECT d.ItemID FROM TrnDtlKOT d JOIN MstItem i ON i.ItemID=d.ItemID
                              WHERE d.KOTID=:k AND ISNULL(i.KCatID,0)=:c AND d.KotQty>0""", k=kot_id, c=kcat_id)
    item_pins = kds_item_status_map(conn, [kot_id])
    ticket_pin = one(conn, "SELECT Status FROM PinKdsTicket WHERE KOTID=:k AND KCatID=:c", k=kot_id, c=kcat_id)
    fallback = ticket_pin["Status"] if ticket_pin else "N"
    statuses = [item_kds_status(item_pins.get((kot_id, row["ItemID"])), fallback) for row in item_rows]
    aggregate = kds_aggregate(statuses)
    _set_ticket_status(conn, user, kot_id, kcat_id, aggregate)
    return {"kotId": kot_id, "kcatId": kcat_id, "itemId": item_id, "status": status, "ticketStatus": aggregate}


def serve_table(conn: Connection, user: dict[str, Any], tbl_id: int) -> int:
    kots = open_kots(conn, [tbl_id])
    n = 0
    for k in kots:
        for kc in {l["KCatID"] or 0 for l in k["lines"] if (l["KotQty"] or 0) > 0}:
            cur = one(conn, "SELECT Status FROM PinKdsTicket WHERE KOTID=:k AND KCatID=:c", k=k["KOTID"], c=kc)
            if cur is None or cur["Status"] == "R":
                kds_set(conn, user, k["KOTID"], kc, "S")
                n += 1
    return n


# ------------------------------------------------------------------ takeaway tokens
def create_token(conn: Connection, user: dict[str, Any], lines: list[dict[str, Any]], name: str, phone: str,
                 pickup: str, wtr_id: int | None) -> dict[str, Any]:
    pid = parcel_table_id(conn)
    if not pid:
        raise HTTPException(500, "No 'Parcel' table in MstTbl")
    kot = create_kot(conn, user, pid, wtr_id, 1, lines)
    d0 = dt.date.today()
    no = int(scalar(conn, "SELECT ISNULL(MAX(TokenNo),100) FROM PinToken WITH (UPDLOCK, HOLDLOCK) WHERE TokenDate=:d", d=d0) or 100) + 1
    tid = scalar(conn, "INSERT INTO PinToken (TokenDate, TokenNo, KOTID, CustName, Phone, PickupAt, Status, CreatedBy) "
                       "OUTPUT INSERTED.TokenID VALUES (:d, :n, :k, :c, :p, :pu, 'C', :u)",
                 d=d0, n=no, k=kot["kotId"], c=(name or "")[:150], p=(phone or "")[:20], pu=(pickup or "")[:10], u=added_by(user))
    audit(conn, user, "token.create", "PinToken", tid, f"token {no} kot {kot['kotId']}")
    return {"tokenId": tid, "tokenNo": no, **kot}


def tokens(conn: Connection) -> list[dict[str, Any]]:
    data = rows(conn, """
        SELECT p.*, h.KOTNo, h.PrintKOTNO, h.Billed, i.INVNO, i.INVVALUE,
               (SELECT SUM(KOTAmt) FROM TrnDtlKOT d WHERE d.KOTID=p.KOTID) AS Amount
        FROM PinToken p JOIN TrnHdrKOT h ON h.KOTID=p.KOTID LEFT JOIN TrnHdrINV i ON i.INVID=p.INVID
        WHERE p.TokenDate=CAST(GETDATE() AS DATE) OR (p.Status IN ('C','R')) OR (p.Paid='N' AND p.Status<>'X')
        ORDER BY p.TokenNo""")
    ph, p = in_params("k", [d["KOTID"] for d in data])
    lines = rows(conn, f"""SELECT d.KOTID, i.ItemName, d.KotQty, d.Remarks FROM TrnDtlKOT d JOIN MstItem i ON i.ItemID=d.ItemID
                           WHERE d.KOTID IN ({ph}) AND d.KotQty>0 ORDER BY d.SlNo""", **p) if data else []
    by: dict[int, list] = defaultdict(list)
    for l in lines:
        by[l["KOTID"]].append({"name": l["ItemName"], "qty": l["KotQty"], "note": l["Remarks"]})
    return [{"id": d["TokenID"], "no": d["TokenNo"], "kotId": d["KOTID"], "kotNo": d["KOTNo"], "name": d["CustName"],
             "phone": d["Phone"], "pickupAt": d["PickupAt"], "status": d["Status"], "paid": d["Paid"] == "Y",
             "invNo": d["INVNO"], "amount": d["INVVALUE"] or d["Amount"], "createdAt": d["CreatedOn"], "items": by[d["KOTID"]]}
            for d in data]


def token_set(conn: Connection, user: dict[str, Any], token_id: int, status: str) -> None:
    if status not in ("C", "R", "D", "X"):
        raise HTTPException(400, "bad status")
    t = one(conn, "SELECT * FROM PinToken WITH (UPDLOCK) WHERE TokenID=:t", t=token_id)
    if not t:
        raise HTTPException(404, "Token not found")
    if status == "D" and t["Paid"] != "Y":
        raise HTTPException(409, "Record the payment before handing over")
    execute(conn, "UPDATE PinToken SET Status=:s WHERE TokenID=:t", s=status, t=token_id)
    if status in ("R", "D"):
        for kc in [r["kc"] for r in rows(conn, "SELECT DISTINCT ISNULL(i.KCatID,0) kc FROM TrnDtlKOT d JOIN MstItem i ON i.ItemID=d.ItemID WHERE d.KOTID=:k", k=t["KOTID"])]:
            kds_set(conn, user, t["KOTID"], kc, "R" if status == "R" else "S")
        execute(conn, "UPDATE PinToken SET Status=:s WHERE TokenID=:t", s=status, t=token_id)
    audit(conn, user, "token." + status, "PinToken", token_id)
