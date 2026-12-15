"""Seeds PinFloor / PinTableLayout and places tables that have no layout yet.

The 'grand' floor matches the modelled floor plan (floorplanmaker image): metres,
x to the right, z towards the entrance, origin at the centre of the building.
"""
from __future__ import annotations

import math

from sqlalchemy.engine import Connection

from ..db.engine import execute, rows, scalar

# zone, x, z, rotation (rad), shape, seats
GRAND_SLOTS: list[tuple[str, float, float, float, str, int]] = [
    ("hall", -7.0, -1.1, 0, "rect", 4),
    ("hall", -7.0, 1.8, 0, "rect", 4),
    ("hall", -3.1, -2.2, 0, "round", 6),
    ("hall", 1.2, -2.1, 0, "round", 6),
    ("hall", 5.4, -2.0, 0, "round", 6),
    ("hall", -2.9, 2.8, 0, "round", 6),
    ("hall", 5.8, 2.8, 0, "round", 6),
    ("window", 10.4, -2.3, 0, "rect", 4),
    ("window", 10.6, 0.2, 0, "rect", 4),
    ("window", 10.8, 2.6, 0, "rect", 4),
    ("private", -12.3, 6.6, 0, "rect", 6),
    ("private", -7.9, 6.6, 0, "rect", 6),
    ("terrace", 5.7, 6.8, 0, "round", 4),
    ("terrace", 9.3, 6.8, 0, "round", 4),
    ("terrace", 12.9, 6.8, 0, "round", 4),
]
TAKEAWAY_SLOT = ("takeaway", -4.2, 6.7, 0.0, "counter", 0)

HALL_COLS = 8
HALL_GAP = 3.4


def _hall_slot(i: int) -> tuple[float, float]:
    """Grid from the back wall forward; the client centres the floor on the table bounds."""
    col, row = i % HALL_COLS, i // HALL_COLS
    x = (col - (HALL_COLS - 1) / 2) * HALL_GAP
    z = row * HALL_GAP
    return round(x, 2), round(z, 2)


def hall_size(n: int) -> tuple[float, float]:
    rows_n = max(1, math.ceil(n / HALL_COLS))
    return HALL_COLS * HALL_GAP + 3, rows_n * HALL_GAP + 5


def sync_layout(conn: Connection) -> dict:
    """Create floors on first run; then give every active table without a layout a slot."""
    tables = rows(
        conn,
        "SELECT TblID, TblCode FROM MstTbl WHERE TblID <> 0 AND ISNULL(Inactive,'N')='N' ORDER BY TblID",
    )
    parcel = next((t for t in tables if t["TblCode"].lower() == "parcel"), None)
    dine = [t for t in tables if t is not parcel]

    created = 0
    if not scalar(conn, "SELECT COUNT(*) FROM PinFloor"):
        rest = dine[len(GRAND_SLOTS):]
        half = math.ceil(len(rest) / 2)
        first, second = rest[:half], rest[half:]
        execute(conn, "INSERT INTO PinFloor (FloorName, FloorLevel, LayoutKey, Theme, Width, Depth) "
                      "VALUES (N'Grand Dining', 0, 'grand', 'grand', 30, 19.6)")
        for name, level, group, theme in (("Family Hall", 1, first, "family"), ("Rooftop Lounge", 2, second, "rooftop")):
            if group:
                w, d = hall_size(len(group))
                execute(conn, "INSERT INTO PinFloor (FloorName, FloorLevel, LayoutKey, Theme, Width, Depth) "
                              "VALUES (:n, :l, 'hall', :t, :w, :d)", n=name, l=level, t=theme, w=w, d=d)
        created = 1

    floors = rows(conn, "SELECT FloorID, FloorLevel, LayoutKey FROM PinFloor WHERE Inactive='N' ORDER BY FloorLevel")
    placed = {r["TblID"] for r in rows(conn, "SELECT TblID FROM PinTableLayout")}
    grand = next((f for f in floors if f["LayoutKey"] == "grand"), None)
    halls = [f for f in floors if f["LayoutKey"] == "hall"]

    def put(tbl: int, floor: int, zone: str, x: float, z: float, rot: float, shape: str, seats: int) -> None:
        execute(conn, "INSERT INTO PinTableLayout (TblID, FloorID, Zone, X, Z, Rot, Shape, Seats) "
                      "VALUES (:t, :f, :zn, :x, :z, :r, :s, :se)",
                t=tbl, f=floor, zn=zone, x=x, z=z, r=rot, s=shape, se=seats)

    added = 0
    if grand and parcel and parcel["TblID"] not in placed:
        put(parcel["TblID"], grand["FloorID"], *TAKEAWAY_SLOT)
        added += 1

    # grand floor slots first
    if grand:
        used = {(r["X"], r["Z"]) for r in rows(conn, "SELECT X, Z FROM PinTableLayout WHERE FloorID=:f", f=grand["FloorID"])}
        free_slots = [s for s in GRAND_SLOTS if (s[1], s[2]) not in used]
        for t in dine:
            if t["TblID"] in placed or not free_slots:
                continue
            if created == 0 and halls:
                break  # after the first run new tables go to the halls
            put(t["TblID"], grand["FloorID"], *free_slots.pop(0))
            placed.add(t["TblID"])
            added += 1

    # remaining tables fill the halls, split evenly; positions never move once placed
    todo = [t for t in dine if t["TblID"] not in placed]
    if halls and todo:
        per = math.ceil(len(todo) / len(halls))
        for idx, f in enumerate(halls):
            chunk = todo[idx * per:(idx + 1) * per]
            if not chunk:
                continue
            existing = scalar(conn, "SELECT COUNT(*) FROM PinTableLayout WHERE FloorID=:f", f=f["FloorID"]) or 0
            for j, t in enumerate(chunk):
                n = existing + j
                x, z = _hall_slot(n)
                put(t["TblID"], f["FloorID"], "hall", x, z, 0, "round" if n % 3 == 1 else "square", 4)
                added += 1
            w, d = hall_size(existing + len(chunk))
            execute(conn, "UPDATE PinFloor SET Width=:w, Depth=:d WHERE FloorID=:f", w=w, d=d, f=f["FloorID"])
    return {"floorsCreated": bool(created), "tablesPlaced": added}
