"""Kitchen Live: live tickets per KOT and kitchen station (MstKCat)."""
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from ..db.engine import read, rows, write
from ..realtime import hub
from ..security import need_module
from . import ops

router = APIRouter(prefix="/api/kds", tags=["Kitchen Live"])
KDS = need_module("kitchen-live")


@router.get("/stations")
def stations(_: dict = Depends(KDS)) -> list[dict[str, Any]]:
    with read() as c:
        r = rows(c, "SELECT KCatID, KCatCode, kcatname FROM MstKCat WHERE KCatID<>0 AND ISNULL(Inactive,'N')<>'Y' ORDER BY ISNULL(ORDERNO,99), KCatID")
    return [{"id": x["KCatID"], "name": (x["kcatname"] or x["KCatCode"]).strip()} for x in r]


@router.get("/tickets")
def tickets(includeDone: bool = False, _: dict = Depends(KDS)) -> list[dict[str, Any]]:
    with read() as c:
        return ops.kds_tickets(c, includeDone)


class StatusIn(BaseModel):
    status: str


@router.post("/{kot_id}/{kcat_id}")
def set_status(kot_id: int, kcat_id: int, body: StatusIn, user: dict = Depends(KDS)) -> dict[str, Any]:
    with write() as c:
        r = ops.kds_set(c, user, kot_id, kcat_id, body.status)
    hub.publish("kds.changed", r)
    hub.publish("tables.changed")
    hub.publish("token.changed")
    return r


@router.post("/{kot_id}/{kcat_id}/{item_id}")
def set_item_status(kot_id: int, kcat_id: int, item_id: int, body: StatusIn, user: dict = Depends(KDS)) -> dict[str, Any]:
    with write() as c:
        r = ops.kds_item_set(c, user, kot_id, kcat_id, item_id, body.status)
    hub.publish("kds.changed", r)
    hub.publish("tables.changed")
    hub.publish("token.changed")
    return r
