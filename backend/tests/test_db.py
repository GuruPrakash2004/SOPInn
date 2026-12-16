"""Database tests against the configured SQL Server.

Read tests compare the formula engine with stored invoices.  The write test runs the whole
KOT -> print -> pay flow inside one transaction that is ALWAYS rolled back, so nothing is kept
(identity values used inside the transaction are skipped by SQL Server, which is harmless).
"""
import pytest
from fastapi import HTTPException
from sqlalchemy import text

from app.db.engine import get_engine, one, read, rows
from app.docdesigner.formula import compute
from app.docdesigner.registry import get_doc
from app.docdesigner import numbering
from app.modules import ops

pytestmark = pytest.mark.db
USER = {"login": "ADMIN", "rights": {"admin": True}}


def test_formulas_match_stored_invoices():
    with read() as c:
        doc = get_doc(c, 200)
        heads = rows(c, "SELECT TOP 60 * FROM TrnHdrINV WHERE ISNULL(Cancelled,'N')<>'Y' ORDER BY INVID DESC")
        bad = []
        for h in heads:
            det = [{"SVTPRODAMOUNT": d["InvAmt"], "BCATID": d["BCATID"]}
                   for d in rows(c, "SELECT InvAmt, BCATID FROM TrnDtlINV WHERE INVID=:i", i=h["INVID"])]
            out = compute(doc["fields"], {"DISCPER": h["DISCPER"] or 0, "CARDAMT": h["CARDAMT"] or 0,
                                          "CGSTPER": h["CGSTPER"], "SGSTPER": h["SGSTPER"]}, det)
            for f in ("TOTBASICAMT", "FOODTOT", "BARTOT", "CGSTAMT", "SGSTAMT", "INVVALUE"):
                if abs((out.get(f) or 0) - (h[f] or 0)) > 0.011:
                    bad.append((h["INVNO"], f, out.get(f), h[f]))
    assert not bad, bad[:10]


def test_invoice_number_continues_series():
    with read() as c:
        nxt = numbering.next_invoice(c, 1)
        last = one(c, "SELECT TOP 1 INVNO, InvCNo FROM TrnHdrINV WHERE FinYear=:f ORDER BY InvCNo DESC", f=nxt["finYear"])
    assert nxt["invCNo"] == last["InvCNo"] + 1
    assert nxt["invNo"].rsplit("-", 1)[0] == last["INVNO"].rsplit("-", 1)[0]


def test_menu_and_tables():
    with read() as c:
        m = ops.menu(c, None)
        t = ops.tables_live(c)
    assert len(m["items"]) > 100 and all(i["rate"] > 0 for i in m["items"])
    assert len(t) > 100 and {x["state"] for x in t} <= {"free", "seated", "cooking", "ready", "dining", "bill"}


def test_full_flow_rolled_back():
    eng = get_engine()
    with eng.connect() as c:
        tx = c.begin()
        try:
            tbl = one(c, """SELECT TOP 1 t.TblID FROM MstTbl t JOIN PinTableLayout l ON l.TblID=t.TblID
                            WHERE t.Status='V' AND l.FloorID=(SELECT MAX(FloorID) FROM PinFloor) ORDER BY t.TblID DESC""")
            assert tbl, "need one vacant table"
            items = rows(c, """SELECT TOP 3 i.ItemID, i.BCatID, p.ITEMRATE FROM MstItem i JOIN MstItemPriceList p
                               ON p.ItemID=i.ItemID AND p.PriceCatID=1 WHERE i.InActive='N' AND p.ITEMRATE>0 AND i.BCatID=1""")
            k = ops.create_kot(c, USER, tbl["TblID"], 1, 2, [
                {"itemId": items[0]["ItemID"], "qty": 2, "note": "no onion"},
                {"itemId": items[1]["ItemID"], "qty": 1, "modifiers": ["Less Oil"]},
                {"itemId": items[0]["ItemID"], "qty": 1},           # same item again -> merged into one row
            ])
            dtl = rows(c, "SELECT ItemID, KotQty, Remarks FROM TrnDtlKOT WHERE KOTID=:k ORDER BY SlNo", k=k["kotId"])
            assert len(dtl) == 2 and dtl[0]["KotQty"] == 3 and dtl[0]["Remarks"] == "no onion"
            assert one(c, "SELECT Status FROM MstTbl WHERE TblID=:t", t=tbl["TblID"])["Status"] == "O"

            st = {x["id"]: x for x in ops.tables_live(c)}[tbl["TblID"]]
            assert st["state"] == "cooking" and st["kots"] == 1

            for t in ops.kds_tickets(c):
                if t["kotId"] == k["kotId"]:
                    ops.kds_set(c, USER, t["kotId"], t["kcatId"], "R")
            assert {x["id"]: x for x in ops.tables_live(c)}[tbl["TblID"]]["state"] == "ready"

            prev = ops.print_bill(c, USER, tbl["TblID"], 0)
            assert one(c, "SELECT Status FROM MstTbl WHERE TblID=:t", t=tbl["TblID"])["Status"] == "P"
            value = prev["header"]["INVVALUE"]
            r = ops.settle(c, USER, tbl["TblID"], value + 100, 0, 0)
            assert r["change"] == 100
            inv = one(c, "SELECT * FROM TrnHdrINV WHERE INVID=:i", i=r["invId"])
            assert inv["Paid"] == "Y" and float(inv["INVVALUE"]) == value and inv["KotNoString"] == str(k["kotNo"])
            assert rows(c, "SELECT COUNT(*) n FROM TrnDtlINV WHERE INVID=:i", i=r["invId"])[0]["n"] == 2
            assert rows(c, "SELECT COUNT(*) n FROM TrnHdrINVBC WHERE INVID=:i", i=r["invId"])[0]["n"] >= 1
            assert one(c, "SELECT Billed FROM TrnHdrKOT WHERE KOTID=:k", k=k["kotId"])["Billed"] == "Y"
            assert one(c, "SELECT Status FROM MstTbl WHERE TblID=:t", t=tbl["TblID"])["Status"] == "V"
        finally:
            tx.rollback()
    with read() as c:  # nothing was kept
        assert not one(c, "SELECT KOTID FROM TrnHdrKOT WHERE KOTID=:k", k=k["kotId"])


def test_token_and_cancel_rolled_back():
    eng = get_engine()
    with eng.connect() as c:
        tx = c.begin()
        try:
            item = one(c, """SELECT TOP 1 i.ItemID FROM MstItem i JOIN MstItemPriceList p ON p.ItemID=i.ItemID
                             AND p.PriceCatID=1 WHERE i.InActive='N' AND p.ITEMRATE>0""")
            tok = ops.create_token(c, USER, [{"itemId": item["ItemID"], "qty": 2}], "Test", "9999999999", "18:30", None)
            assert tok["tokenNo"] > 100
            r = ops.cancel_kot_item(c, USER, tok["kotId"], item["ItemID"], 1, "customer changed mind")
            assert r["remaining"] == 1
            assert one(c, "SELECT KotQty FROM TrnDtlKOT WHERE KOTID=:k", k=tok["kotId"])["KotQty"] == 1
            value = ops.bill_preview(c, tok["tableId"], 0, [tok["kotId"]])["header"]["INVVALUE"]
            ops.settle(c, USER, tok["tableId"], 0, 0, value, 0, [tok["kotId"]], "9999999999", "Test")
            t = [x for x in ops.tokens(c) if x["id"] == tok["tokenId"]][0]
            assert t["paid"] and t["invNo"]
        finally:
            tx.rollback()


def test_split_by_items_rolled_back():
    eng = get_engine()
    with eng.connect() as c:
        tx = c.begin()
        try:
            tbl = one(c, """SELECT TOP 1 t.TblID FROM MstTbl t JOIN PinTableLayout l ON l.TblID=t.TblID
                            WHERE t.Status='V' AND l.FloorID=(SELECT MAX(FloorID) FROM PinFloor) ORDER BY t.TblID DESC""")
            items = rows(c, """SELECT TOP 2 i.ItemID FROM MstItem i JOIN MstItemPriceList p
                               ON p.ItemID=i.ItemID AND p.PriceCatID=1 WHERE i.InActive='N' AND p.ITEMRATE>0 AND i.BCatID=1""")
            a, b = items[0]["ItemID"], items[1]["ItemID"]
            k = ops.create_kot(c, USER, tbl["TblID"], 1, 2, [{"itemId": a, "qty": 3}, {"itemId": b, "qty": 1}])["kotId"]
            share = lambda item, qty: {"kotId": k, "itemId": item, "qty": qty}
            plan = [[share(a, 1), share(b, 1)], [share(a, 2)]]
            totals = [h["INVVALUE"] for h in ops.split_preview(c, tbl["TblID"], plan)]

            for wrong in ([plan[0], [share(a, 1)]], [plan[0], [share(a, 3)]]):   # an item left over / billed twice
                with pytest.raises(HTTPException):
                    ops.settle_split(c, USER, tbl["TblID"], [{"lines": x, "cash": 99999} for x in wrong])

            out = ops.settle_split(c, USER, tbl["TblID"], [
                {"lines": plan[0], "cash": totals[0] + 10}, {"lines": plan[1], "upi": totals[1]}])
            assert [r["value"] for r in out] == totals and out[0]["change"] == 10
            assert out[0]["invNo"] != out[1]["invNo"]
            qty = rows(c, "SELECT ItemID, SUM(INVQty) q FROM TrnDtlINV WHERE INVID IN (:x,:y) GROUP BY ItemID",
                       x=out[0]["invId"], y=out[1]["invId"])
            assert {r["ItemID"]: r["q"] for r in qty} == {a: 3, b: 1}
            assert one(c, "SELECT Billed FROM TrnHdrKOT WHERE KOTID=:k", k=k)["Billed"] == "Y"
            assert one(c, "SELECT Status FROM MstTbl WHERE TblID=:t", t=tbl["TblID"])["Status"] == "V"
        finally:
            tx.rollback()
    with read() as c:  # nothing was kept
        assert not one(c, "SELECT KOTID FROM TrnHdrKOT WHERE KOTID=:k", k=k)


def test_identical_split_bills_rolled_back():
    """Two equal halves of one KOT must not collide on the legacy invoice index."""
    eng = get_engine()
    with eng.connect() as c:
        tx = c.begin()
        try:
            tbl = one(c, """SELECT TOP 1 t.TblID FROM MstTbl t JOIN PinTableLayout l ON l.TblID=t.TblID
                            WHERE t.Status='V' AND l.FloorID=(SELECT MAX(FloorID) FROM PinFloor) ORDER BY t.TblID DESC""")
            item = one(c, """SELECT TOP 1 i.ItemID FROM MstItem i JOIN MstItemPriceList p
                             ON p.ItemID=i.ItemID AND p.PriceCatID=1 WHERE i.InActive='N' AND p.ITEMRATE>0""")["ItemID"]
            k = ops.create_kot(c, USER, tbl["TblID"], 1, 2, [{"itemId": item, "qty": 3}])["kotId"]
            half = [{"kotId": k, "itemId": item, "qty": 1}]
            bills = [{"lines": half, "cash": 99999} for _ in range(3)]
            out = ops.settle_split(c, USER, tbl["TblID"], bills)
            assert len({r["invNo"] for r in out}) == 3 and len({r["value"] for r in out}) == 1
        finally:
            tx.rollback()


def _vacant(c):
    return one(c, """SELECT TOP 1 t.TblID FROM MstTbl t JOIN PinTableLayout l ON l.TblID=t.TblID
                     WHERE t.Status='V' AND l.FloorID=(SELECT MAX(FloorID) FROM PinFloor) ORDER BY t.TblID DESC""")["TblID"]


def _priced_item(c):
    return one(c, """SELECT TOP 1 i.ItemID FROM MstItem i JOIN MstItemPriceList p
                     ON p.ItemID=i.ItemID AND p.PriceCatID=1 WHERE i.InActive='N' AND p.ITEMRATE>0""")["ItemID"]


def test_direct_bill_rolled_back():
    eng = get_engine()
    with eng.connect() as c:
        tx = c.begin()
        try:
            tbl, item = _vacant(c), _priced_item(c)
            dine = ops.direct_bill(c, USER, tbl, 1, 2, [{"itemId": item, "qty": 2}], 99999, 0, 0)
            assert dine["bill"]["invNo"] and dine["preview"]["lines"] and dine["tokenNo"] is None
            assert one(c, "SELECT Status FROM MstTbl WHERE TblID=:t", t=tbl)["Status"] == "V"

            away = ops.direct_bill(c, USER, None, None, 1, [{"itemId": item, "qty": 1}], 99999, 0, 0,
                                   customer="Test", kitchen=True)
            assert away["tokenNo"] and one(c, "SELECT Paid FROM PinToken WHERE KOTID=:k", k=away["kot"]["kotId"])["Paid"] == "Y"

            quiet = ops.direct_bill(c, USER, None, None, 1, [{"itemId": item, "qty": 1}], 99999, 0, 0, kitchen=False)
            assert not [t for t in ops.kds_tickets(c) if t["kotId"] == quiet["kot"]["kotId"]]

            today_ids = {b["invId"] for b in ops.bills_today(c)}
            assert {dine["bill"]["invId"], away["bill"]["invId"], quiet["bill"]["invId"]} <= today_ids
        finally:
            tx.rollback()


def test_direct_bill_keeps_printed_bill_due_rolled_back():
    eng = get_engine()
    with eng.connect() as c:
        tx = c.begin()
        try:
            tbl, item = _vacant(c), _priced_item(c)
            ops.create_kot(c, USER, tbl, 1, 2, [{"itemId": item, "qty": 1}])
            ops.print_bill(c, USER, tbl, 0)
            ops.direct_bill(c, USER, tbl, 1, 2, [{"itemId": item, "qty": 1}], 99999, 0, 0)
            assert one(c, "SELECT Status FROM MstTbl WHERE TblID=:t", t=tbl)["Status"] == "P"
        finally:
            tx.rollback()


def test_kds_item_level_rolled_back():
    eng = get_engine()
    with eng.connect() as c:
        tx = c.begin()
        try:
            tbl = _vacant(c)
            kcat = one(c, """SELECT TOP 1 i.KCatID, COUNT(*) n FROM MstItem i JOIN MstItemPriceList p
                             ON p.ItemID=i.ItemID AND p.PriceCatID=1
                             WHERE i.InActive='N' AND p.ITEMRATE>0 AND i.KCatID IS NOT NULL
                             GROUP BY i.KCatID HAVING COUNT(*)>=3 ORDER BY COUNT(*) DESC""")
            items = rows(c, """SELECT TOP 3 i.ItemID FROM MstItem i JOIN MstItemPriceList p
                               ON p.ItemID=i.ItemID AND p.PriceCatID=1
                               WHERE i.InActive='N' AND p.ITEMRATE>0 AND i.KCatID=:kc""", kc=kcat["KCatID"])
            a, b, d = (r["ItemID"] for r in items)
            k = ops.create_kot(c, USER, tbl, 1, 2, [{"itemId": a, "qty": 1}, {"itemId": b, "qty": 1}, {"itemId": d, "qty": 1}])["kotId"]
            ticket = next(t for t in ops.kds_tickets(c) if t["kotId"] == k)
            kcat_id = ticket["kcatId"]
            assert ticket["status"] == "N" and {i["status"] for i in ticket["items"]} == {"N"}

            # bulk start cooking: every item advances together
            ops.kds_set(c, USER, k, kcat_id, "C")
            ticket = next(t for t in ops.kds_tickets(c) if t["kotId"] == k)
            assert ticket["status"] == "C" and {i["status"] for i in ticket["items"]} == {"C"}

            # mark ONE item ready: the ticket itself stays in Cooking (weakest link) while that item shows Ready
            ops.kds_item_set(c, USER, k, kcat_id, a, "R")
            ticket = next(t for t in ops.kds_tickets(c) if t["kotId"] == k)
            by_item = {i["itemId"]: i["status"] for i in ticket["items"]}
            assert ticket["status"] == "C" and by_item[a] == "R" and by_item[b] == "C" and by_item[d] == "C"

            # the table's order-panel view must see the same per-item split
            order = ops.open_kots(c, [tbl])
            kds = ops.kds_status_map(c, [k])
            item_kds = ops.kds_item_status_map(c, [k])
            lines = {l["ItemID"]: ops.item_kds_status(item_kds.get((k, l["ItemID"])),
                                                       ops.kot_kds_status(kds.get((k, l["KCatID"] or 0)), order[0]["AddedOn"]))
                     for l in order[0]["lines"]}
            assert lines[a] == "R" and lines[b] == "C" and lines[d] == "C"

            # advance the remaining two individually: the ticket's own status flips to Ready only once every item is
            ops.kds_item_set(c, USER, k, kcat_id, b, "R")
            assert next(t for t in ops.kds_tickets(c) if t["kotId"] == k)["status"] == "C"
            ops.kds_item_set(c, USER, k, kcat_id, d, "R")
            ticket = next(t for t in ops.kds_tickets(c) if t["kotId"] == k)
            assert ticket["status"] == "R" and {i["status"] for i in ticket["items"]} == {"R"}

            # serve them one by one: the ticket is still on the (include_done) board until the LAST one is served
            ops.kds_item_set(c, USER, k, kcat_id, a, "S")
            ops.kds_item_set(c, USER, k, kcat_id, b, "S")
            # 2 of 3 served: the ticket is still Ready (not every item served yet) and still on the live board
            assert next(t for t in ops.kds_tickets(c) if t["kotId"] == k)["status"] == "R"
            ops.kds_item_set(c, USER, k, kcat_id, d, "S")
            assert next(t for t in ops.kds_tickets(c, include_done=True) if t["kotId"] == k)["status"] == "S"
            assert not [t for t in ops.kds_tickets(c) if t["kotId"] == k]   # bumped off the live board

            # a second KOT: serve_table (bulk/legacy path) must cascade Served down to every item
            k2 = ops.create_kot(c, USER, tbl, 1, 2, [{"itemId": a, "qty": 1}, {"itemId": b, "qty": 1}])["kotId"]
            ops.kds_set(c, USER, k2, kcat_id, "R")
            ops.serve_table(c, USER, tbl)
            item_pins = ops.kds_item_status_map(c, [k2])
            assert item_pins[(k2, a)]["Status"] == "S" and item_pins[(k2, b)]["Status"] == "S"
        finally:
            tx.rollback()
    with read() as c:  # nothing was kept
        assert not one(c, "SELECT KOTID FROM TrnHdrKOT WHERE KOTID=:k", k=k)


def test_table_status_changes_rolled_back():
    eng = get_engine()
    with eng.connect() as c:
        tx = c.begin()
        try:
            tbl, item = _vacant(c), _priced_item(c)
            live = lambda: {x["id"]: x for x in ops.tables_live(c)}[tbl]
            ops.set_table_status(c, USER, tbl, "seat")
            assert live()["state"] == "seated" and live()["kots"] == 0
            ops.create_kot(c, USER, tbl, 1, 2, [{"itemId": item, "qty": 2}])
            assert live()["kots"] == 1
            for action, state in (("ready", "ready"), ("served", "dining"), ("bill", "bill"), ("reopen", "dining")):
                ops.set_table_status(c, USER, tbl, action)
                assert live()["state"] == state, action
            with pytest.raises(HTTPException):          # an order is never dropped without a reason
                ops.set_table_status(c, USER, tbl, "free")
            with pytest.raises(HTTPException):          # nor by someone who may not cancel
                ops.set_table_status(c, {"login": "x", "rights": {}}, tbl, "free", "mistake")
            ops.set_table_status(c, USER, tbl, "free", "Entered on the wrong table")
            assert live()["state"] == "free"
        finally:
            tx.rollback()
