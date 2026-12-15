"""Takeaway Express: parcel orders on the legacy 'Parcel' table, with a token number."""
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from ..db.engine import read, write
from ..realtime import hub
from ..security import need_module
from . import ops
from .smart_kot import Line

router = APIRouter(prefix="/api/takeaway", tags=["Takeaway Express"])
TE = need_module("takeaway-express")


class TokenIn(BaseModel):
    lines: list[Line]
    name: str = Field(default="", max_length=150)
    phone: str = Field(default="", max_length=20)
    pickupAt: str = Field(default="", max_length=10)
    waiterId: int | None = None
    payNow: bool = False
    cash: float = 0
    card: float = 0
    upi: float = 0


@router.get("/tokens")
def list_tokens(_: dict = Depends(TE)) -> list[dict[str, Any]]:
    with read() as c:
        return ops.tokens(c)


@router.post("/tokens")
def new_token(body: TokenIn, user: dict = Depends(TE)) -> dict[str, Any]:
    with write() as c:
        tok = ops.create_token(c, user, [l.model_dump() for l in body.lines], body.name, body.phone, body.pickupAt, body.waiterId)
        if body.payNow:
            tok["bill"] = ops.settle(c, user, tok["tableId"], body.cash, body.card, body.upi, 0, [tok["kotId"]],
                                     body.phone, body.name)
    hub.publish("kot.new", tok)
    hub.publish("token.changed")
    hub.publish("tables.changed")
    return tok


class PayIn(BaseModel):
    cash: float = 0
    card: float = 0
    upi: float = 0


@router.post("/tokens/{token_id}/pay")
def pay_token(token_id: int, body: PayIn, user: dict = Depends(TE)) -> dict[str, Any]:
    from ..db.engine import one
    with write() as c:
        t = one(c, "SELECT p.KOTID, p.CustName, p.Phone, h.TblID FROM PinToken p JOIN TrnHdrKOT h ON h.KOTID=p.KOTID WHERE p.TokenID=:t", t=token_id)
        if not t:
            from fastapi import HTTPException
            raise HTTPException(404, "Token not found")
        r = ops.settle(c, user, t["TblID"], body.cash, body.card, body.upi, 0, [t["KOTID"]], t["Phone"] or "", t["CustName"] or "")
    hub.publish("token.changed")
    hub.publish("bill.changed", {"invId": r["invId"]})
    hub.publish("tables.changed")
    return r


class TokStatusIn(BaseModel):
    status: str


@router.post("/tokens/{token_id}/status")
def token_status(token_id: int, body: TokStatusIn, user: dict = Depends(TE)) -> dict[str, Any]:
    with write() as c:
        ops.token_set(c, user, token_id, body.status)
    hub.publish("token.changed")
    hub.publish("kds.changed")
    return {"ok": True}
