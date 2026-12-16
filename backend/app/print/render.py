"""Renders KOT tickets and bills to print-ready pages.

PosInn has no licensed Crystal Reports runtime and no `.rpt` files (those are
encrypted Crystal binaries; see `print_service/README.md` for why that path
was abandoned). Instead this renders the same field/total data `ops.py`
already computes (`docdesigner.formula.compute`, used for the real invoice
totals) as Jinja2 HTML, then rasterises it to PNG pages with WeasyPrint +
PyMuPDF. The pages are handed to the frontend, which forwards them to the
local print agent (`tools/printagent`) — this module never talks to a
printer itself; see `client.py`.
"""
from __future__ import annotations

import base64
from pathlib import Path
from typing import Any

import pymupdf
from jinja2 import Environment, FileSystemLoader, select_autoescape
from sqlalchemy.engine import Connection
from weasyprint import HTML

from ..db.engine import one, rows

TEMPLATES_DIR = Path(__file__).resolve().parent / "templates"
_env = Environment(loader=FileSystemLoader(str(TEMPLATES_DIR)), autoescape=select_autoescape())

DPI = 180
PAD_PX = int(0.15 * DPI)  # ~4mm bottom margin kept after the last printed line


def _trim_bottom(pix: "pymupdf.Pixmap") -> "pymupdf.Pixmap":
    """The template's page is a fixed 1000mm tall canvas (WeasyPrint can't size a page to its
    content); this crops the rendered bitmap down to where the receipt's content actually ends,
    so the agent doesn't feed a meter of blank thermal paper through the printer."""
    w, h, n, stride = pix.width, pix.height, pix.n, pix.stride
    data = pix.samples
    last = 0
    for y in range(h - 1, -1, -1):
        row = data[y * stride: y * stride + w * n]
        if any(b != 255 for b in row):
            last = y
            break
    bottom = min(h, last + PAD_PX)
    if bottom >= h - 1:
        return pix
    clip = pymupdf.Pixmap(pix.colorspace, pymupdf.IRect(0, 0, w, bottom), pix.alpha)
    clip.copy(pix, pymupdf.IRect(0, 0, w, bottom))
    return clip


def _html_to_pages(html: str) -> list[dict[str, Any]]:
    pdf_bytes = HTML(string=html).write_pdf()
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    pages = []
    for page in doc:
        pix = page.get_pixmap(dpi=DPI)
        pix = _trim_bottom(pix)
        png = pix.tobytes("png")
        pages.append({
            "png": base64.b64encode(png).decode("ascii"),
            "w": page.rect.width,
            "h": pix.height * 72.0 / DPI,
        })
    return pages


def render_kot_pages(conn: Connection, kot_id: int, kcat_id: int) -> list[dict[str, Any]]:
    from ..modules import ops  # local import: ops.py doesn't depend on print/, this avoids a module cycle at import time

    h = one(conn, """SELECT h.KOTID, h.KOTNo, h.AddedOn, t.TblCode, w.WTRNAME, w.WtrCode
                     FROM TrnHdrKOT h JOIN MstTbl t ON t.TblID=h.TblID
                     LEFT JOIN MstWtr w ON w.WtrID=h.WtrID WHERE h.KOTID=:k""", k=kot_id)
    if not h:
        return []
    kcat = one(conn, "SELECT KCatCode, kcatname FROM MstKCat WHERE KCatID=:c", c=kcat_id)
    lines = rows(conn, """SELECT d.ItemID, d.KotQty, d.Remarks, i.ItemName
                          FROM TrnDtlKOT d JOIN MstItem i ON i.ItemID=d.ItemID
                          WHERE d.KOTID=:k AND ISNULL(i.KCatID,0)=:c AND d.KotQty>0""", k=kot_id, c=kcat_id)
    if not lines:
        return []
    html = _env.get_template("kot.html.j2").render(
        kcat_name=(kcat or {}).get("kcatname") or (kcat or {}).get("KCatCode"),
        table_code=h["TblCode"], kot_no=h["KOTNo"], added_on=h["AddedOn"],
        waiter=ops.waiter_label(h.get("WTRNAME"), h.get("WtrCode")),
        lines=[{"qty": int(l["KotQty"]), "name": l["ItemName"], "note": l["Remarks"]} for l in lines],
    )
    return _html_to_pages(html)


def render_bill_pages(conn: Connection, tbl_id: int, disc_per: float | None = None) -> list[dict[str, Any]]:
    from ..docdesigner.registry import get_doc
    from ..modules import ops

    b = ops.bill_preview(conn, tbl_id, disc_per)
    doc = get_doc(conn, ops.INVOICE_DOC)
    total_fields = [f for f in doc["fields"] if f["section"] == "Header" and f["formula"]]
    html = _env.get_template("bill.html.j2").render(
        company=b["company"], table_code=b["table"]["code"], kot_no_string=b["kotNoString"],
        pax=b["pax"], lines=b["lines"], header=b["header"], totalFields=total_fields,
    )
    return _html_to_pages(html)
