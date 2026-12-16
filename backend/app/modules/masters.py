"""Masters built from the doc-designer metadata: each master document (UtlTransactions,
DocType='Master') has standard columns (ID, code, inactive) plus its designer fields (UtlDocDsgrFlds)."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..db.engine import execute, now, one, read, rows, scalar, write
from ..docdesigner.formula import compute
from ..docdesigner.registry import combo_rows, get_doc, invalidate, public_schema, table_columns
from ..realtime import hub
from ..security import current_user, need_module
from . import ops
from .layout_seed import sync_layout

router = APIRouter(prefix="/api", tags=["Masters & Doc Designer"])
MS = need_module("masters")


def _admin(user: dict = Depends(current_user)) -> dict:
    if not user["rights"]["admin"]:
        raise HTTPException(403, "Admin only")
    return user

# doc id -> (table, id column, code column, extra columns shown and edited besides designer fields)
SIMPLE: dict[int, tuple[str, str, str, list[str]]] = {
    40: ("MstTbl", "TblID", "TblCode", ["QuickServiceTable", "PRICECATID", "TBLGROUP"]),
    41: ("MstWtr", "WtrID", "WtrCode", []),
    43: ("MstKCat", "KCatID", "KCatCode", ["kcatname"]),
    39: ("MstBCat", "BCatID", "BCatCode", []),
    156: ("MstPriceCat", "PriceCatID", "PriceCatCode", []),
    3: ("MstUOM", "UOMID", "UOMCode", []),
    1: ("MstItemGroup", "ItemGroupID", "ItemGroupCode", ["ItemGroupName", "ParentGroupID"]),
    42: ("MstItemMenuGroup", "ItemMenuGroupID", "ItemMenuGroupCode", ["MENUORDER"]),
    46: ("MstModGroup", "ModGroupID", "ModGroupCode", []),
    # the rest of UtlTransactions' Master documents that fit the same (table, id, code) shape —
    # a composite-key table like MstItemPriceList or MstOpBalance, or one with no table of its own
    # like MstMenuGroupItems, doesn't fit here and stays read-only under "Other designer documents".
    10: ("MstSupp", "SuppID", "SuppCode", ["SuppName"]),            # Supplier Master
    9: ("MstSuppGroup", "SuppGroupID", "SuppGroupCode", []),        # Supplier Group Master
    18: ("MstLed", "LedID", "LedCode", []),                        # Ledger Master
    155: ("MstLedGroup", "LedGroupID", "LedGroupName", ["GroupClass"]),  # Ledger Group Master
    7: ("MstCust", "CustID", "CustCode", ["CustName"]),             # Customer Master
    6: ("MstCustGroup", "CustGroupID", "CustGroupCode", []),        # Customer Group Master
    13: ("MstLocation", "LocID", "LocName", []),                    # Location Master
    25: ("MstSalesCounter", "SalesCounterID", "SalesCounterCode", ["SalesCounterPfx"]),  # Sales Counter Master
    17: ("MstComp", "CompNo", "CompName", ["ShortName", "Address1", "Address2", "PhNo", "MobileNo"]),  # Company Master
    197: ("MstCurrency", "CurID", "CurCode", ["Curname", "CurDecimal", "ExgRate"]),  # Currency Master
}


# ---------------------------------------------------------------- doc designer
@router.get("/docs")
def docs(_: dict = Depends(current_user)) -> list[dict[str, Any]]:
    with read() as c:
        r = rows(c, "SELECT DocID, DocType, DocName, HdrTblName, DtlTblName, DocShForm FROM UtlTransactions WHERE DocID<>0 ORDER BY DocType, DocID")
        counts = {x["DocID"]: x["n"] for x in rows(c, "SELECT DocID, COUNT(*) n FROM UtlDocDsgrFlds GROUP BY DocID")}
    return [{"docId": d["DocID"], "type": d["DocType"], "name": d["DocName"], "hdrTable": d["HdrTblName"],
             "dtlTable": d["DtlTblName"], "short": d["DocShForm"], "fields": counts.get(d["DocID"], 0),
             "editable": d["DocID"] in SIMPLE} for d in r]


@router.get("/docs/{doc_id}/schema")
def schema(doc_id: int, _: dict = Depends(current_user)) -> dict[str, Any]:
    with read() as c:
        return public_schema(get_doc(c, doc_id))


@router.get("/docs/{doc_id}/combo/{field}")
def combo(doc_id: int, field: str, _: dict = Depends(current_user)) -> list[dict[str, Any]]:
    with read() as c:
        doc = get_doc(c, doc_id)
        f = next((x for x in doc["fields"] if x["code"] == field.upper() and x["combo"] and not x["sensitive"]), None)
        if not f:
            raise HTTPException(404, "No combo for this field")
        return combo_rows(c, f["combo"])


class ComputeIn(BaseModel):
    header: dict[str, Any] = {}
    detail: list[dict[str, Any]] = []


@router.post("/docs/{doc_id}/compute")
def compute_doc(doc_id: int, body: ComputeIn, _: dict = Depends(current_user)) -> dict[str, Any]:
    with read() as c:
        doc = get_doc(c, doc_id)
    detail = [dict(r) for r in body.detail]
    return {"header": compute(doc["fields"], dict(body.header), detail), "detail": detail}


# ---------------------------------------------------------------- doc designer (admin): edit UtlDocDsgrFlds
# This is PosInn's equivalent of the legacy DNDocDsgr.exe tool: both edit the same
# UtlTransactions / UtlDocDsgrFlds rows, so a change made in either place shows up in the other
# (after a cache refresh — see `/docs/refresh` and the designer.changed event below).
@router.post("/docs/refresh")
def refresh_designer(_: dict = Depends(current_user)) -> dict[str, Any]:
    """Drops PosInn's doc-designer cache so the next read picks up edits made here or in
    DNDocDsgr.exe directly against the database. Bound to the refresh icon in the top bar."""
    invalidate()
    hub.publish("designer.changed")
    return {"ok": True}


@router.get("/docs/{doc_id}/designer")
def designer_fields(doc_id: int, _: dict = Depends(_admin)) -> dict[str, Any]:
    with read() as c:
        return get_doc(c, doc_id)  # unfiltered: the designer itself needs to see sensitive fields to manage them


class DesignerFieldIn(BaseModel):
    model_config = {"populate_by_name": True}

    code: str
    caption: str = ""
    section: str = "Header"
    dataType: str = "Text"
    width: int | None = None
    decimals: int = 0
    mandatory: bool = False
    hidden: bool = False
    readOnly: bool = False
    formula: str | None = None
    options: list[str] | None = Field(default=None, alias="list")
    combo: dict[str, Any] | None = None
    default: str | None = None
    tooltip: str | None = None
    order: int = 0


def _designer_values(body: DesignerFieldIn) -> dict[str, Any]:
    combo = body.combo or {}
    return {
        "code": body.code.strip().upper(), "caption": body.caption.strip() or body.code.strip().upper(),
        "section": body.section, "dtype": body.dataType, "width": body.width, "dec": body.decimals,
        "mand": "Y" if body.mandatory else "N", "hide": "Y" if body.hidden else "N",
        "ro": "Y" if body.readOnly else "N", "formula": (body.formula or "").strip() or None,
        "list": "|".join(body.options) if body.options else None,
        "isCombo": "Y" if combo.get("table") else "N", "cmbTbl": (combo.get("table") or "").strip() or None,
        "cmbVal": (combo.get("valueField") or "").strip() or None,
        "cmbDisp": ",".join(combo.get("displayCols") or []) or None,
        "default": (body.default or "").strip() or None, "tooltip": (body.tooltip or "").strip() or None,
        "order": body.order,
    }


@router.post("/docs/{doc_id}/designer/fields")
def designer_field_create(doc_id: int, body: DesignerFieldIn, user: dict = Depends(_admin)) -> dict[str, Any]:
    v = _designer_values(body)
    with write() as c:
        fld_id = scalar(c, """INSERT INTO UtlDocDsgrFlds
                (DocID, FldCode, FldCaption, FldSection, FldDataType, FldDataWidth, FldNumDecimals,
                 FldBlnMandatory, FLdBlnHide, FldBlnReadOnly, FldFormula, FldNumStringListContent,
                 FldBlnComboData, FldCmbTblName, FldCmbStorageFldName, FldCmbDisplayCols,
                 FldDefStdDefault, FldToolTip, FldOrderBy)
                OUTPUT INSERTED.FldID
                VALUES (:d,:code,:caption,:section,:dtype,:width,:dec,:mand,:hide,:ro,:formula,:list,
                        :isCombo,:cmbTbl,:cmbVal,:cmbDisp,:default,:tooltip,:order)""", d=doc_id, **v)
        ops.audit(c, user, "designer.field.create", "UtlDocDsgrFlds", fld_id, f"{doc_id}:{body.code}")
    invalidate(doc_id)
    hub.publish("designer.changed")
    return {"fldId": fld_id}


@router.put("/docs/{doc_id}/designer/fields/{fld_id}")
def designer_field_update(doc_id: int, fld_id: int, body: DesignerFieldIn, user: dict = Depends(_admin)) -> dict[str, Any]:
    v = _designer_values(body)
    with write() as c:
        n = execute(c, """UPDATE UtlDocDsgrFlds SET FldCode=:code, FldCaption=:caption, FldSection=:section,
                FldDataType=:dtype, FldDataWidth=:width, FldNumDecimals=:dec, FldBlnMandatory=:mand,
                FLdBlnHide=:hide, FldBlnReadOnly=:ro, FldFormula=:formula, FldNumStringListContent=:list,
                FldBlnComboData=:isCombo, FldCmbTblName=:cmbTbl, FldCmbStorageFldName=:cmbVal,
                FldCmbDisplayCols=:cmbDisp, FldDefStdDefault=:default, FldToolTip=:tooltip, FldOrderBy=:order
                WHERE FldID=:f AND DocID=:d""", d=doc_id, f=fld_id, **v)
        if not n:
            raise HTTPException(404, "Field not found")
        ops.audit(c, user, "designer.field.update", "UtlDocDsgrFlds", fld_id, f"{doc_id}:{body.code}")
    invalidate(doc_id)
    hub.publish("designer.changed")
    return {"updated": n}


@router.delete("/docs/{doc_id}/designer/fields/{fld_id}")
def designer_field_delete(doc_id: int, fld_id: int, user: dict = Depends(_admin)) -> dict[str, Any]:
    with write() as c:
        n = execute(c, "DELETE FROM UtlDocDsgrFlds WHERE FldID=:f AND DocID=:d", f=fld_id, d=doc_id)
        ops.audit(c, user, "designer.field.delete", "UtlDocDsgrFlds", fld_id, str(doc_id))
    invalidate(doc_id)
    hub.publish("designer.changed")
    return {"deleted": n}


# ---------------------------------------------------------------- simple masters
def _meta(c, doc_id: int) -> tuple[dict[str, Any], tuple[str, str, str, list[str]], dict[str, str]]:
    if doc_id not in SIMPLE:
        raise HTTPException(404, "This master is not editable in PosInn")
    doc = get_doc(c, doc_id)
    spec = SIMPLE[doc_id]
    cols = {x["name"].upper(): x["name"] for x in table_columns(c, spec[0])}
    return doc, spec, cols


def _fields(doc, spec, cols) -> list[str]:
    names = [spec[2], *spec[3], *[f["code"] for f in doc["fields"] if f["section"] == "Header" and not f["sensitive"]]]
    out = []
    for n in names:
        real = cols.get(n.upper())
        if real and real not in out and real != spec[1]:
            out.append(real)
    return out


@router.get("/masters/{doc_id}")
def master_rows(doc_id: int, _: dict = Depends(MS)) -> dict[str, Any]:
    with read() as c:
        doc, spec, cols = _meta(c, doc_id)
        fields = _fields(doc, spec, cols)
        sel = ", ".join(f"[{f}]" for f in [spec[1], *fields] + ([cols["INACTIVE"]] if "INACTIVE" in cols else []))
        data = rows(c, f"SELECT {sel} FROM [{spec[0]}] WHERE [{spec[1]}]<>0 ORDER BY [{spec[1]}]")
    return {"doc": public_schema(doc), "idField": spec[1], "codeField": spec[2], "fields": fields, "rows": data}


class MasterIn(BaseModel):
    values: dict[str, Any]
    inactive: bool = False


def _clean_values(body: MasterIn, fields: list[str], doc) -> dict[str, Any]:
    allowed = {f.upper(): f for f in fields}
    out = {}
    for k, v in body.values.items():
        real = allowed.get(k.upper())
        if real:
            out[real] = None if v == "" else v
    for f in doc["fields"]:
        if f["mandatory"] and f["section"] == "Header" and f["code"] in {k.upper() for k in out} and out.get(allowed[f["code"]]) in (None, ""):
            raise HTTPException(400, f"{f['caption']} is required")
    return out


@router.post("/masters/{doc_id}")
def master_create(doc_id: int, body: MasterIn, user: dict = Depends(MS)) -> dict[str, Any]:
    with write() as c:
        doc, spec, cols = _meta(c, doc_id)
        fields = _fields(doc, spec, cols)
        vals = _clean_values(body, fields, doc)
        code = str(vals.get(spec[2]) or "").strip()
        if not code:
            raise HTTPException(400, "Code is required")
        if scalar(c, f"SELECT COUNT(*) FROM [{spec[0]}] WHERE [{spec[2]}]=:c", c=code):
            raise HTTPException(409, f"{code} already exists")
        new_id = int(scalar(c, f"SELECT ISNULL(MAX([{spec[1]}]),0) FROM [{spec[0]}] WITH (UPDLOCK, HOLDLOCK)") or 0) + 1
        vals[spec[2]] = code
        if "INACTIVE" in cols:
            vals[cols["INACTIVE"]] = "Y" if body.inactive else "N"
        if "ADDEDBY" in cols:
            vals[cols["ADDEDBY"]] = ops.added_by(user)
        if "ADDEDON" in cols:
            vals[cols["ADDEDON"]] = now()
        if doc_id == 40:
            vals.setdefault(cols.get("STATUS", "Status"), "V")
            vals.setdefault(cols.get("PRICECATID", "PRICECATID"), 1)
            vals.setdefault(cols.get("TBLGROUP", "TBLGROUP"), "Service")
            vals.setdefault("QuickServiceTable", "N")
        names = [spec[1], *vals.keys()]
        params = {f"p{i}": v for i, v in enumerate([new_id, *vals.values()])}
        execute(c, f"INSERT INTO [{spec[0]}] ({', '.join(f'[{n}]' for n in names)}) VALUES ({', '.join(':' + k for k in params)})", **params)
        ops.audit(c, user, "master.create", spec[0], new_id, code)
        if doc_id == 40:
            sync_layout(c)
    if doc_id == 40:
        hub.publish("tables.changed")
    return {"id": new_id}


@router.put("/masters/{doc_id}/{row_id}")
def master_update(doc_id: int, row_id: int, body: MasterIn, user: dict = Depends(MS)) -> dict[str, Any]:
    with write() as c:
        doc, spec, cols = _meta(c, doc_id)
        if not one(c, f"SELECT [{spec[1]}] FROM [{spec[0]}] WHERE [{spec[1]}]=:i", i=row_id):
            raise HTTPException(404, "Not found")
        fields = _fields(doc, spec, cols)
        vals = _clean_values(body, fields, doc)
        if spec[2] in vals and scalar(c, f"SELECT COUNT(*) FROM [{spec[0]}] WHERE [{spec[2]}]=:c AND [{spec[1]}]<>:i", c=vals[spec[2]], i=row_id):
            raise HTTPException(409, f"{vals[spec[2]]} already exists")
        if "INACTIVE" in cols:
            vals[cols["INACTIVE"]] = "Y" if body.inactive else "N"
        if "CHANGEDBY" in cols:
            vals[cols["CHANGEDBY"]] = ops.added_by(user)
        if "CHANGEDON" in cols:
            vals[cols["CHANGEDON"]] = now()
        params = {f"p{i}": v for i, v in enumerate(vals.values())}
        sets = ", ".join(f"[{n}]=:p{i}" for i, n in enumerate(vals))
        execute(c, f"UPDATE [{spec[0]}] SET {sets} WHERE [{spec[1]}]=:rid", rid=row_id, **params)
        ops.audit(c, user, "master.update", spec[0], row_id)
    if doc_id == 40:
        hub.publish("tables.changed")
    return {"id": row_id}


# ---------------------------------------------------------------- item master (doc 2)
@router.get("/items")
def items(q: str = "", group: int | None = None, _: dict = Depends(MS)) -> dict[str, Any]:
    with read() as c:
        doc = get_doc(c, 2)
        extra = [f["code"] for f in doc["fields"] if f["section"] == "Header" and not f["sensitive"]]
        cols = {x["name"].upper(): x["name"] for x in table_columns(c, "MstItem")}
        sel = ", ".join(f"i.[{cols[e]}]" for e in extra if e in cols)
        where, params = ["i.ItemID<>0"], {}
        if q:
            where.append("(i.ItemName LIKE :q OR i.ItemCode LIKE :q)")
            params["q"] = f"%{q}%"
        if group:
            where.append("i.ItemGroupID=:g")
            params["g"] = group
        data = rows(c, f"""SELECT TOP 400 i.ItemID, i.ItemCode, i.ItemName, i.ItemGroupID, g.ItemGroupName, i.KCatID, i.BCatID,
                                  i.ShowInMenu, ISNULL(i.InActive,'N') InActive, p1.ITEMRATE rate1, p2.ITEMRATE rate2, m.ImageUrl, m.IsVeg
                                  {', ' + sel if sel else ''}
                           FROM MstItem i LEFT JOIN MstItemGroup g ON g.ItemGroupID=i.ItemGroupID
                           LEFT JOIN MstItemPriceList p1 ON p1.ItemID=i.ItemID AND p1.PriceCatID=1
                           LEFT JOIN MstItemPriceList p2 ON p2.ItemID=i.ItemID AND p2.PriceCatID=2
                           LEFT JOIN PinItemMedia m ON m.ItemID=i.ItemID
                           WHERE {' AND '.join(where)} ORDER BY i.ItemName""", **params)
        pcats = rows(c, "SELECT PriceCatID, PriceCatCode FROM MstPriceCat WHERE PriceCatID<>0 ORDER BY PriceCatID")
    return {"doc": public_schema(doc), "items": data, "priceCats": pcats}


class ItemPatch(BaseModel):
    inactive: bool | None = None
    showInMenu: bool | None = None
    rates: dict[int, float] = {}
    designer: dict[str, Any] = {}
    imageUrl: str | None = None
    isVeg: bool | None = None


@router.patch("/items/{item_id}")
def patch_item(item_id: int, body: ItemPatch, user: dict = Depends(MS)) -> dict[str, Any]:
    with write() as c:
        if not scalar(c, "SELECT COUNT(*) FROM MstItem WHERE ItemID=:i", i=item_id):
            raise HTTPException(404, "Item not found")
        doc = get_doc(c, 2)
        allowed = {f["code"] for f in doc["fields"] if f["section"] == "Header" and not f["sensitive"]}
        sets, params = [], {"i": item_id, "by": ops.added_by(user), "on": now()}
        for n, (k, v) in enumerate(body.designer.items()):
            if k.upper() in allowed:
                sets.append(f"[{k.upper()}]=:d{n}")
                params[f"d{n}"] = v
        if body.inactive is not None:
            sets.append("InActive=:ina")
            params["ina"] = "Y" if body.inactive else "N"
        if body.showInMenu is not None:
            sets.append("ShowInMenu=:sim")
            params["sim"] = "Y" if body.showInMenu else "N"
        if sets:
            execute(c, f"UPDATE MstItem SET {', '.join(sets)}, ChangedBy=:by, ChangedOn=:on WHERE ItemID=:i", **params)
        for pc, rate in body.rates.items():
            if rate < 0:
                raise HTTPException(400, "Rate cannot be negative")
            n = execute(c, "UPDATE MstItemPriceList SET ITEMRATE=:r WHERE PriceCatID=:p AND ItemID=:i", r=rate, p=pc, i=item_id)
            if not n:
                execute(c, "INSERT INTO MstItemPriceList (PriceCatID, ItemID, ITEMRATE) VALUES (:p, :i, :r)", p=pc, i=item_id, r=rate)
        if body.imageUrl is not None or body.isVeg is not None:
            ex = one(c, "SELECT ItemID FROM PinItemMedia WHERE ItemID=:i", i=item_id)
            img = body.imageUrl
            veg = None if body.isVeg is None else ("Y" if body.isVeg else "N")
            if ex:
                execute(c, "UPDATE PinItemMedia SET ImageUrl=ISNULL(:u, ImageUrl), IsVeg=ISNULL(:v, IsVeg) WHERE ItemID=:i", u=img, v=veg, i=item_id)
            else:
                execute(c, "INSERT INTO PinItemMedia (ItemID, ImageUrl, IsVeg) VALUES (:i, :u, :v)", i=item_id, u=img, v=veg)
        ops.audit(c, user, "item.update", "MstItem", item_id)
    return {"ok": True}


# ---------------------------------------------------------------- tagged sample data (admin)
@router.get("/demo")
def demo_status(_: dict = Depends(_admin)) -> dict[str, Any]:
    from ..db import demo
    with read() as c:
        return demo.status(c)


@router.post("/demo/{action}")
def demo_action(action: str, _: dict = Depends(_admin)) -> dict[str, Any]:
    from ..db import demo
    if action not in ("seed", "clear"):
        raise HTTPException(404, "Unknown action")
    try:
        with write() as c:
            r = demo.seed(c) if action == "seed" else demo.clear(c)
    except RuntimeError as e:
        raise HTTPException(409, str(e)) from e
    for ev in ("tables.changed", "kds.changed", "token.changed", "bill.changed"):
        hub.publish(ev)
    return r
