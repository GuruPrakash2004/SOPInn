"""Smart KOT (also used by Tab Order and Touch POS): menu, send KOT, cancel an item."""
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from ..db.engine import read, write
from ..realtime import hub
from ..security import need_action, need_module
from . import ops

router = APIRouter(prefix="/api/kot", tags=["Smart KOT"])


class Line(BaseModel):
    itemId: int
    qty: float = Field(gt=0, le=999)
    note: str | None = Field(default=None, max_length=200)
    modifiers: list[str] = []


class KotIn(BaseModel):
    tableId: int
    waiterId: int | None = None
    pax: int | None = Field(default=None, ge=1, le=200)
    lines: list[Line]


class CancelIn(BaseModel):
    itemId: int
    qty: float = Field(gt=0)
    reason: str = Field(min_length=2, max_length=200)


@router.get("/menu")
def get_menu(tableId: int | None = None, _: dict = Depends(need_module("smart-kot"))) -> dict[str, Any]:
    with read() as c:
        return ops.menu(c, tableId)


@router.post("")
def send_kot(body: KotIn, user: dict = Depends(need_action("sendKot"))) -> dict[str, Any]:
    with write() as c:
        r = ops.create_kot(c, user, body.tableId, body.waiterId, body.pax, [l.model_dump() for l in body.lines])
    hub.publish("kot.new", r)
    hub.publish("tables.changed")
    return r


@router.post("/{kot_id}/cancel")
def cancel(kot_id: int, body: CancelIn, user: dict = Depends(need_action("cancelKot"))) -> dict[str, Any]:
    with write() as c:
        r = ops.cancel_kot_item(c, user, kot_id, body.itemId, body.qty, body.reason)
    hub.publish("kot.changed")
    hub.publish("tables.changed")
    return r
