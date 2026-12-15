"""Cashier billing: preview with doc-designer formulas, print (table -> P), receive payment (invoice)."""
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from ..config import get_settings
from ..db.engine import read, write
from ..realtime import hub
from ..security import need_action, need_module
from . import ops
from .smart_kot import Line

router = APIRouter(prefix="/api/bill", tags=["Quick Bill"])
QB = need_module("quick-bill")


def upi_uri(amount: float, note: str, payee: str) -> str | None:
    vpa = get_settings().upi_vpa
    if not vpa:
        return None
    return f"upi://pay?pa={quote(vpa)}&pn={quote(payee[:40])}&am={amount:.2f}&cu=INR&tn={quote(note[:40])}"


@router.get("/preview/{tbl_id}")
def preview(tbl_id: int, disc: float | None = None, kots: str | None = None, _: dict = Depends(QB)) -> dict[str, Any]:
    kot_ids = [int(k) for k in kots.split(",") if k.strip()] if kots else None
    with read() as c:
        p = ops.bill_preview(c, tbl_id, disc, kot_ids)
    p["upi"] = upi_uri(float(p["header"].get("INVVALUE") or 0), f"Table {p['table']['code']}", p["company"].get("CompName") or "PosInn")
    return p


class PrintIn(BaseModel):
    discPer: float = Field(default=0, ge=0, le=100)


@router.post("/{tbl_id}/print")
def print_bill(tbl_id: int, body: PrintIn, user: dict = Depends(need_action("generateBill"))) -> dict[str, Any]:
    with write() as c:
        r = ops.print_bill(c, user, tbl_id, body.discPer)
    hub.publish("tables.changed")
    return r


class SettleIn(BaseModel):
    cash: float = Field(default=0, ge=0)
    card: float = Field(default=0, ge=0)
    upi: float = Field(default=0, ge=0)
    discPer: float | None = Field(default=None, ge=0, le=100)
    kotIds: list[int] | None = None
    contact: str = ""
    customer: str = ""


@router.post("/{tbl_id}/settle")
def settle(tbl_id: int, body: SettleIn, user: dict = Depends(need_action("receivePayment"))) -> dict[str, Any]:
    with write() as c:
        r = ops.settle(c, user, tbl_id, body.cash, body.card, body.upi, body.discPer, body.kotIds, body.contact, body.customer)
    hub.publish("bill.changed", {"invId": r["invId"]})
    hub.publish("tables.changed")
    hub.publish("token.changed")
    return r


class Share(BaseModel):
    kotId: int
    itemId: int
    qty: float = Field(gt=0)


class SplitPreviewIn(BaseModel):
    bills: list[list[Share]] = Field(max_length=20)
    discPer: float = Field(default=0, ge=0, le=100)
    kotIds: list[int] | None = None


class SplitBill(BaseModel):
    lines: list[Share]
    cash: float = Field(default=0, ge=0)
    card: float = Field(default=0, ge=0)
    upi: float = Field(default=0, ge=0)


class SplitIn(BaseModel):
    bills: list[SplitBill] = Field(min_length=2, max_length=20)
    discPer: float = Field(default=0, ge=0, le=100)
    kotIds: list[int] | None = None


@router.post("/{tbl_id}/split/preview")
def split_preview(tbl_id: int, body: SplitPreviewIn, _: dict = Depends(QB)) -> list[dict[str, Any]]:
    with read() as c:
        return ops.split_preview(c, tbl_id, [[s.model_dump() for s in b] for b in body.bills], body.discPer, body.kotIds)


@router.post("/{tbl_id}/split/settle")
def split_settle(tbl_id: int, body: SplitIn, user: dict = Depends(need_action("receivePayment"))) -> list[dict[str, Any]]:
    with write() as c:
        r = ops.settle_split(c, user, tbl_id, [b.model_dump() for b in body.bills], body.discPer, body.kotIds)
    hub.publish("bill.changed", {"invId": r[-1]["invId"]})
    hub.publish("tables.changed")
    hub.publish("token.changed")
    return r


class DirectIn(BaseModel):
    tableId: int | None = None          # None = takeaway
    waiterId: int | None = None
    pax: int | None = Field(default=None, ge=1, le=200)
    lines: list[Line]
    cash: float = Field(default=0, ge=0)
    card: float = Field(default=0, ge=0)
    upi: float = Field(default=0, ge=0)
    discPer: float = Field(default=0, ge=0, le=100)
    customer: str = Field(default="", max_length=150)
    phone: str = Field(default="", max_length=20)
    kitchen: bool = True


@router.post("/direct")
def direct(body: DirectIn, user: dict = Depends(need_action("receivePayment"))) -> dict[str, Any]:
    with write() as c:
        r = ops.direct_bill(c, user, body.tableId, body.waiterId, body.pax, [l.model_dump() for l in body.lines],
                            body.cash, body.card, body.upi, body.discPer, body.customer, body.phone, body.kitchen)
    hub.publish("kot.new", r["kot"])
    hub.publish("bill.changed", {"invId": r["bill"]["invId"]})
    hub.publish("tables.changed")
    hub.publish("token.changed")
    return r


@router.get("/today")
def today_bills(_: dict = Depends(QB)) -> list[dict[str, Any]]:
    with read() as c:
        return ops.bills_today(c)


@router.get("/invoice/{inv_id}")
def get_invoice(inv_id: int, _: dict = Depends(QB)) -> dict[str, Any]:
    with read() as c:
        return ops.invoice(c, inv_id)
