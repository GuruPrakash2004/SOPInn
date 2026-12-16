"""Printer master + print-page rendering. See `render.py` for how pages are built and
`agent_install.py` / `tools/printagent/README.md` for how the local print agent works."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel

from ..db.engine import execute, one, read, rows, scalar, write
from ..security import current_user, need_module
from . import render
from .agent_install import build_setup_script

router = APIRouter(prefix="/api", tags=["Printing"])
FOH = need_module("smart-tables")


def _admin(user: dict = Depends(current_user)) -> dict:
    if not user["rights"]["admin"]:
        raise HTTPException(403, "Admin only")
    return user


@router.get("/print/agent")
def download_agent(origin: str = "", _: dict = Depends(current_user)) -> Response:
    script = build_setup_script(origin)
    return Response(
        content=script, media_type="application/octet-stream",
        headers={"Content-Disposition": 'attachment; filename="PosInn-Print-Agent-Setup.cmd"'},
    )


@router.get("/printers")
def printers(_: dict = Depends(current_user)) -> list[dict[str, Any]]:
    with read() as c:
        return rows(c, "SELECT PrinterID, Name, StationHost, AgentPrinter, Inactive FROM PinPrinter "
                       "WHERE Inactive='N' ORDER BY Name")


class PrinterIn(BaseModel):
    name: str
    stationHost: str = ""
    agentPrinter: str


@router.post("/printers")
def create_printer(body: PrinterIn, user: dict = Depends(_admin)) -> dict[str, Any]:
    with write() as c:
        pid = scalar(c, "INSERT INTO PinPrinter (Name, StationHost, AgentPrinter, AddedBy) "
                        "OUTPUT INSERTED.PrinterID VALUES (:n,:h,:a,:u)",
                     n=body.name, h=body.stationHost, a=body.agentPrinter, u=user["login"])
    return {"printerId": pid}


@router.put("/printers/{printer_id}")
def update_printer(printer_id: int, body: PrinterIn, _: dict = Depends(_admin)) -> dict[str, Any]:
    with write() as c:
        n = execute(c, "UPDATE PinPrinter SET Name=:n, StationHost=:h, AgentPrinter=:a WHERE PrinterID=:p",
                    n=body.name, h=body.stationHost, a=body.agentPrinter, p=printer_id)
    if not n:
        raise HTTPException(404, "Printer not found")
    return {"updated": n}


@router.delete("/printers/{printer_id}")
def deactivate_printer(printer_id: int, _: dict = Depends(_admin)) -> dict[str, Any]:
    with write() as c:
        n = execute(c, "UPDATE PinPrinter SET Inactive='Y' WHERE PrinterID=:p", p=printer_id)
    return {"updated": n}


class CatPrinterIn(BaseModel):
    printerId: int | None = None


@router.put("/kcat/{kcat_id}/printer")
def set_kcat_printer(kcat_id: int, body: CatPrinterIn, _: dict = Depends(_admin)) -> dict[str, Any]:
    with write() as c:
        execute(c, "DELETE FROM PinKCatPrinter WHERE KCatID=:k", k=kcat_id)
        if body.printerId:
            execute(c, "INSERT INTO PinKCatPrinter (KCatID, PrinterID) VALUES (:k,:p)", k=kcat_id, p=body.printerId)
    return {"kcatId": kcat_id, "printerId": body.printerId}


@router.put("/bcat/{bcat_id}/printer")
def set_bcat_printer(bcat_id: int, body: CatPrinterIn, _: dict = Depends(_admin)) -> dict[str, Any]:
    with write() as c:
        execute(c, "DELETE FROM PinBCatPrinter WHERE BCatID=:b", b=bcat_id)
        if body.printerId:
            execute(c, "INSERT INTO PinBCatPrinter (BCatID, PrinterID) VALUES (:b,:p)", b=bcat_id, p=body.printerId)
    return {"bcatId": bcat_id, "printerId": body.printerId}


@router.get("/kcat/printers")
def kcat_printers(_: dict = Depends(current_user)) -> list[dict[str, Any]]:
    with read() as c:
        return rows(c, "SELECT KCatID, PrinterID FROM PinKCatPrinter")


@router.get("/bcat/printers")
def bcat_printers(_: dict = Depends(current_user)) -> list[dict[str, Any]]:
    with read() as c:
        return rows(c, "SELECT BCatID, PrinterID FROM PinBCatPrinter")


@router.get("/print/kot/{kot_id}/{kcat_id}")
def kot_pages(kot_id: int, kcat_id: int, _: dict = Depends(FOH)) -> dict[str, Any]:
    with read() as c:
        pages = render.render_kot_pages(c, kot_id, kcat_id)
        p = one(c, "SELECT p.AgentPrinter FROM PinKCatPrinter kp JOIN PinPrinter p ON p.PrinterID=kp.PrinterID "
                   "WHERE kp.KCatID=:k", k=kcat_id)
    return {"printerName": p["AgentPrinter"] if p else None, "pages": pages}


@router.get("/print/bill/{tbl_id}")
def bill_pages(tbl_id: int, printerId: int | None = None, _: dict = Depends(FOH)) -> dict[str, Any]:
    """Bills print from the counter PC's own default printer unless the caller picks one explicitly
    (there's no single bill category per table to route by, unlike KOT tickets per kitchen station)."""
    with read() as c:
        pages = render.render_bill_pages(c, tbl_id)
        printer_name = None
        if printerId:
            p = one(c, "SELECT AgentPrinter FROM PinPrinter WHERE PrinterID=:p", p=printerId)
            printer_name = p["AgentPrinter"] if p else None
    return {"printerName": printer_name, "pages": pages}
