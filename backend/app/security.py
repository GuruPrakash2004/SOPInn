"""Login against MstUser and JWT sessions.  Rights follow the legacy tables:
MstUserRights (first character '1' = access to a menu item) and MstUserRightsKOT ('1' = allowed)."""
from __future__ import annotations

import datetime as dt
import hmac
from typing import Any

import jwt
from fastapi import Depends, HTTPException, Request
from sqlalchemy.engine import Connection

from .config import get_settings
from .db.engine import rows

# PosInn module -> legacy MstMenu.MenuItemID that grants it (front of house needs "Restaurant" = 1)
MODULE_MENU = {
    "smart-tables": 1, "smart-kot": 1, "kitchen-live": 1, "quick-bill": 1,
    "takeaway-express": 1,
    "stock-control": 155,       # Food Wastage
    "business-insights": 200,   # Customised Reports
    "masters": 101,             # Item Master
    "expense-entry": 156,       # mnuTrnExp
    "party-order": 157,         # mnuTrnParty
    "production-issue": 158,    # mnuTrnPrndIss
    "purchase-bill": 551,       # mnuTrnPB
}
# KOT action -> MstMenuKOT ids (normal screen, touch screen)
KOT_ACTIONS = {
    "shiftTable": (100, 200), "receivePayment": (101, 201), "generateBill": (102, 202),
    "reprintKot": (103, 204), "reprintBill": (104, 205), "cancelKot": (109, 203), "sendKot": (108, 208),
}


def _eq(a: Any, b: Any) -> bool:
    if a is None or b is None:
        return False
    return hmac.compare_digest(str(a).strip().encode(), str(b).strip().encode())


def authenticate(conn: Connection, username: str | None, password: str | None, pin: str | None) -> dict[str, Any]:
    if pin:
        if not pin.isdigit():
            raise HTTPException(401, "Invalid PIN")
        found = rows(conn, "SELECT UserID, LoginName, UserName FROM MstUser WHERE PIN=:p", p=int(pin))
        if len(found) != 1:
            raise HTTPException(401, "Invalid PIN")
        return found[0]
    if not username or not password:
        raise HTTPException(400, "User name and password are required")
    found = rows(
        conn,
        "SELECT UserID, LoginName, UserName, Pwd, LoginPwd, EnforceValidity, ValidUpto FROM MstUser "
        "WHERE UPPER(LoginName)=UPPER(:u) OR UPPER(UserName)=UPPER(:u)",
        u=username.strip(),
    )
    for u in found:
        if _eq(u.get("Pwd"), password) or _eq(u.get("LoginPwd"), password):
            if str(u.get("EnforceValidity") or "").upper() == "Y" and u.get("ValidUpto") and u["ValidUpto"] < dt.datetime.now():
                raise HTTPException(403, "This login has expired")
            return {k: u[k] for k in ("UserID", "LoginName", "UserName")}
    raise HTTPException(401, "Wrong user name or password")


def rights_for(conn: Connection, user: dict[str, Any]) -> dict[str, Any]:
    admin = int(user["UserID"]) == 1 or str(user["LoginName"]).upper() == "ADMIN"
    menu = {r["MenuItemID"]: str(r["UserRights"] or "") for r in
            rows(conn, "SELECT MenuItemID, UserRights FROM MstUserRights WHERE UserId=:u", u=user["UserID"])}
    kot = {r["KOTMenuItemID"]: str(r["UserRights"] or "") for r in
           rows(conn, "SELECT KOTMenuItemID, UserRights FROM MstUserRightsKOT WHERE UserID=:u", u=user["UserID"])}
    modules = [m for m, mid in MODULE_MENU.items() if admin or menu.get(mid, "").startswith("1")]
    actions = {a: admin or any(kot.get(i) == "1" for i in ids) for a, ids in KOT_ACTIONS.items()}
    if not admin and "smart-kot" in modules and not any(kot.get(i) for i in (108, 208)):
        actions["sendKot"] = True  # sending a KOT is the base of the KOT screen when no explicit row exists
    return {"admin": admin, "modules": modules, "actions": actions}


def issue_token(user: dict[str, Any], rights: dict[str, Any]) -> str:
    s = get_settings()
    payload = {
        "sub": str(user["UserID"]),
        "login": user["LoginName"],
        "name": user["UserName"],
        "rights": rights,
        "exp": dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=s.jwt_hours),
    }
    return jwt.encode(payload, s.jwt_secret, algorithm="HS256")


def decode(token: str) -> dict[str, Any]:
    try:
        return jwt.decode(token, get_settings().jwt_secret, algorithms=["HS256"])
    except jwt.PyJWTError as e:
        raise HTTPException(401, "Session expired, please log in again") from e


def current_user(request: Request) -> dict[str, Any]:
    auth = request.headers.get("authorization", "")
    if not auth.lower().startswith("bearer "):
        raise HTTPException(401, "Not logged in")
    return decode(auth[7:])


# Cashier/billing is admin-only, independent of whatever MstUserRights says — set by explicit
# request, not derived from the legacy rights tables.
ADMIN_ONLY_MODULES = {"quick-bill"}


def need_module(module: str):
    def dep(user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
        if module in ADMIN_ONLY_MODULES and not user["rights"]["admin"]:
            raise HTTPException(403, f"No access to {module}")
        if module not in user["rights"]["modules"]:
            raise HTTPException(403, f"No access to {module}")
        return user
    return dep


def need_action(action: str):
    def dep(user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
        if not user["rights"]["actions"].get(action):
            raise HTTPException(403, f"Not allowed: {action}")
        return user
    return dep
