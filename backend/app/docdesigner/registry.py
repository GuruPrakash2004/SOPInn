"""Doc-designer registry: documents (UtlTransactions) and their designer fields (UtlDocDsgrFlds)."""
from __future__ import annotations

import re
import time
from typing import Any

from fastapi import HTTPException
from sqlalchemy.engine import Connection

from ..db.engine import rows

# columns that must never leave the server, whatever the metadata says
SENSITIVE = re.compile(r"(PWD|PASSWORD|PASS$|^PIN$|LOGINPWD|SECRET|KEY$)", re.I)
IDENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")

_cache: dict[int, tuple[float, dict[str, Any]]] = {}
TTL = 60.0


def _yn(v: Any) -> bool:
    return str(v or "").strip().upper() == "Y"


def _field(r: dict[str, Any]) -> dict[str, Any]:
    lst = (r.get("FldNumStringListContent") or "").strip()
    combo = None
    if _yn(r.get("FldBlnComboData")) or (r.get("FldCmbTblName") or "").strip():
        combo = {
            "table": (r.get("FldCmbTblName") or "").strip(),
            "valueField": (r.get("FldCmbStorageFldName") or "").strip(),
            "displayCols": [c.strip() for c in (r.get("FldCmbDisplayCols") or "").split(",") if c.strip()],
        }
    dtype = (r.get("FldDataType") or "Text").strip()
    default = (r.get("FldDefStdDefault") or "").strip()
    return {
        "fldId": r["FldID"],
        "code": r["FldCode"].strip().upper(),
        "caption": (r.get("FldCaption") or r["FldCode"]).strip(),
        "section": (r.get("FldSection") or "Header").strip(),
        "dataType": dtype,
        "width": r.get("FldDataWidth"),
        "decimals": int(r.get("FldNumDecimals") or (2 if dtype == "Numeric" else 0)),
        "mandatory": _yn(r.get("FldBlnMandatory")),
        "hidden": _yn(r.get("FLdBlnHide")),
        "readOnly": _yn(r.get("FldBlnReadOnly")) or bool((r.get("FldFormula") or "").strip()),
        "formula": " ".join((r.get("FldFormula") or "").split()) or None,
        "list": [x for x in lst.split("|") if x] if lst else None,
        "combo": combo,
        "default": default or None,
        "tooltip": (r.get("FldToolTip") or "").strip() or None,
        "order": int(r.get("FldOrderBy") or 0),
        "sensitive": bool(SENSITIVE.search(r["FldCode"])),
    }


def get_doc(conn: Connection, doc_id: int) -> dict[str, Any]:
    hit = _cache.get(doc_id)
    if hit and time.monotonic() - hit[0] < TTL:
        return hit[1]
    meta = rows(conn, "SELECT TOP 1 * FROM UtlTransactions WHERE DocID=:d", d=doc_id)
    if not meta:
        raise HTTPException(404, f"Document {doc_id} is not registered in UtlTransactions")
    m = meta[0]
    flds = rows(conn, "SELECT * FROM UtlDocDsgrFlds WHERE DocID=:d ORDER BY FldOrderBy, FldID", d=doc_id)
    doc = {
        "docId": doc_id,
        "docType": (m.get("DocType") or "").strip(),
        "docName": (m.get("DocName") or "").strip(),
        "hdrTable": (m.get("HdrTblName") or "").strip() or None,
        "dtlTable": (m.get("DtlTblName") or "").strip() or None,
        "shortForm": (m.get("DocShForm") or "").strip() or None,
        "fields": [_field(f) for f in flds],
    }
    _cache[doc_id] = (time.monotonic(), doc)
    return doc


def invalidate(doc_id: int | None = None) -> None:
    """Drops the cached metadata so the next `get_doc` re-reads UtlTransactions/UtlDocDsgrFlds —
    picks up edits made either through PosInn's own doc designer or the legacy DNDocDsgr.exe."""
    if doc_id is None:
        _cache.clear()
    else:
        _cache.pop(doc_id, None)


def public_schema(doc: dict[str, Any]) -> dict[str, Any]:
    out = dict(doc)
    out["fields"] = [f for f in doc["fields"] if not f["sensitive"]]
    return out


def table_columns(conn: Connection, table: str) -> list[dict[str, Any]]:
    if not IDENT.match(table or ""):
        raise HTTPException(400, "bad table name")
    return rows(
        conn,
        "SELECT c.name AS name, t.name AS type, c.max_length AS len, c.is_identity AS ident "
        "FROM sys.columns c JOIN sys.types t ON t.user_type_id=c.user_type_id "
        "WHERE c.object_id=OBJECT_ID(:t) ORDER BY c.column_id",
        t=table,
    )


def combo_rows(conn: Connection, combo: dict[str, Any], limit: int = 500) -> list[dict[str, Any]]:
    table, value = combo["table"], combo["valueField"]
    disp = combo["displayCols"] or [value]
    cols = {c["name"].upper(): c["name"] for c in table_columns(conn, table)}
    if not cols:
        raise HTTPException(404, f"combo table {table} not found")
    names = [cols.get(c.upper()) for c in [value, *disp]]
    if any(n is None for n in names) or any(SENSITIVE.search(n) for n in names):  # type: ignore[arg-type]
        raise HTTPException(400, "combo columns not available")
    v, *d = names
    sel = ", ".join(f"[{n}]" for n in dict.fromkeys([v, *d]))
    inactive = next((cols[k] for k in ("INACTIVE",) if k in cols), None)
    where = f"WHERE ISNULL([{inactive}],'N')<>'Y'" if inactive else ""
    data = rows(conn, f"SELECT TOP {int(limit)} {sel} FROM [{table}] {where} ORDER BY 2")
    return [{"value": r[v], "label": " · ".join(str(r[c]) for c in d if r.get(c) is not None)} for r in data]
