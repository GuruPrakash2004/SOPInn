"""Smart Tables: floors, 3D layout, live status, shift / merge, serve."""
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..db.engine import read, rows, write
from ..realtime import hub
from ..security import need_action, need_module
from . import ops
from .layout_seed import sync_layout

router = APIRouter(prefix="/api/tables", tags=["Smart Tables"])
FOH = need_module("smart-tables")


@router.get("/floors")
def floors(_: dict = Depends(FOH)) -> list[dict[str, Any]]:
    with read() as c:
        fl = rows(c, "SELECT FloorID, FloorName, FloorLevel, LayoutKey, Theme, Width, Depth FROM PinFloor WHERE Inactive='N' ORDER BY FloorLevel")
        live = ops.tables_live(c)
    out = []
    for f in fl:
        ts = [t for t in live if t["floorId"] == f["FloorID"]]
        counts: dict[str, int] = {}
        for t in ts:
            counts[t["state"]] = counts.get(t["state"], 0) + 1
        out.append({"id": f["FloorID"], "name": f["FloorName"], "level": f["FloorLevel"], "layout": f["LayoutKey"],
                    "theme": f["Theme"], "width": f["Width"], "depth": f["Depth"], "tables": len(ts), "counts": counts})
    return out


@router.get("")
def tables(floor: int | None = None, _: dict = Depends(FOH)) -> list[dict[str, Any]]:
    with read() as c:
        return ops.tables_live(c, floor)


@router.get("/{tbl_id}/order")
def table_order(tbl_id: int, _: dict = Depends(FOH)) -> dict[str, Any]:
    with read() as c:
        kots = ops.open_kots(c, [tbl_id])
        kds = ops.kds_status_map(c, [k["KOTID"] for k in kots])
        item_kds = ops.kds_item_status_map(c, [k["KOTID"] for k in kots])
    for k in kots:
        for l in k["lines"]:
            group = ops.kot_kds_status(kds.get((k["KOTID"], l["KCatID"] or 0)), k["AddedOn"])
            l["kds"] = ops.item_kds_status(item_kds.get((k["KOTID"], l["ItemID"])), group)
    return {"tableId": tbl_id, "kots": kots, "amount": sum(k["amount"] for k in kots)}


@router.get("/waiters")
def waiters(_: dict = Depends(FOH)) -> list[dict[str, Any]]:
    with read() as c:
        ws = rows(c, "SELECT WtrID, WtrCode, WTRNAME FROM MstWtr WHERE WtrID<>0 AND ISNULL(Inactive,'N')<>'Y' ORDER BY WtrID")
    return [{"id": w["WtrID"], "code": w["WtrCode"], "name": ops.waiter_label(w["WTRNAME"], w["WtrCode"])} for w in ws]


class ShiftIn(BaseModel):
    fromId: int
    toId: int


@router.post("/shift")
def shift(body: ShiftIn, user: dict = Depends(need_action("shiftTable"))) -> dict[str, Any]:
    with write() as c:
        r = ops.shift_table(c, user, body.fromId, body.toId)
    hub.publish("tables.changed", r)
    return r


@router.post("/{tbl_id}/serve")
def serve(tbl_id: int, user: dict = Depends(FOH)) -> dict[str, Any]:
    with write() as c:
        n = ops.serve_table(c, user, tbl_id)
    hub.publish("kds.changed")
    hub.publish("tables.changed")
    return {"served": n}


@router.post("/layout/sync")
def layout_sync(user: dict = Depends(FOH)) -> dict[str, Any]:
    if not user["rights"]["admin"]:
        raise HTTPException(403, "Admin only")
    with write() as c:
        r = sync_layout(c)
    hub.publish("tables.changed")
    return r


class StatusIn(BaseModel):
    action: str
    reason: str = ""


@router.post("/{tbl_id}/status")
def set_status(tbl_id: int, body: StatusIn, user: dict = Depends(FOH)) -> dict[str, Any]:
    with write() as c:
        r = ops.set_table_status(c, user, tbl_id, body.action, body.reason)
    hub.publish("tables.changed")
    hub.publish("kds.changed")
    hub.publish("kot.changed")
    return r


class MoveIn(BaseModel):
    x: float
    z: float
    rot: float = 0


@router.put("/{tbl_id}/layout")
def move_table(tbl_id: int, body: MoveIn, user: dict = Depends(FOH)) -> dict[str, Any]:
    if not user["rights"]["admin"]:
        raise HTTPException(403, "Admin only")
    from ..db.engine import execute
    with write() as c:
        n = execute(c, "UPDATE PinTableLayout SET X=:x, Z=:z, Rot=:r WHERE TblID=:t", x=body.x, z=body.z, r=body.rot, t=tbl_id)
    hub.publish("tables.changed")
    return {"updated": n}
