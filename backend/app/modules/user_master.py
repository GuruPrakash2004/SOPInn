"""User Master: admin screen to grant/revoke module + KOT-action rights per user, the PosInn
equivalent of the legacy app's user rights screen. Writes the same MstUserRights / MstUserRightsKOT
rows `security.rights_for` reads at login — see that function's docstring for the row convention.

Deliberately gated by `rights.admin` directly, not a MODULE_MENU entry: a screen that can grant
any right (including admin-adjacent ones) must not itself be grantable through the rights it manages.
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..db.engine import execute, one, read, rows, write
from ..security import KOT_ACTIONS, MODULE_MENU, current_user
from . import ops

router = APIRouter(prefix="/api/users", tags=["User Master"])


def _admin(user: dict = Depends(current_user)) -> dict:
    if not user["rights"]["admin"]:
        raise HTTPException(403, "Admin only")
    return user


@router.get("")
def list_users(_: dict = Depends(_admin)) -> list[dict[str, Any]]:
    with read() as c:
        return rows(c, "SELECT UserID, LoginName, UserName FROM MstUser WHERE UserID<>0 ORDER BY UserName")


@router.get("/{user_id}/rights")
def get_rights(user_id: int, _: dict = Depends(_admin)) -> dict[str, Any]:
    with read() as c:
        u = one(c, "SELECT UserID, LoginName, UserName FROM MstUser WHERE UserID=:u", u=user_id)
        if not u:
            raise HTTPException(404, "User not found")
        menu = {r["MenuItemID"]: str(r["UserRights"] or "") for r in
                rows(c, "SELECT MenuItemID, UserRights FROM MstUserRights WHERE UserId=:u", u=user_id)}
        kot = {r["KOTMenuItemID"]: str(r["UserRights"] or "") for r in
               rows(c, "SELECT KOTMenuItemID, UserRights FROM MstUserRightsKOT WHERE UserID=:u", u=user_id)}
    is_admin = int(u["UserID"]) == 1 or str(u["LoginName"]).upper() == "ADMIN"
    modules = {m: menu.get(mid, "").startswith("1") for m, mid in MODULE_MENU.items()}
    actions = {a: any(kot.get(i) == "1" for i in ids) for a, ids in KOT_ACTIONS.items()}
    return {"user": u, "isAdmin": is_admin, "modules": modules, "actions": actions}


class RightsIn(BaseModel):
    modules: dict[str, bool] = {}
    actions: dict[str, bool] = {}


@router.put("/{user_id}/rights")
def set_rights(user_id: int, body: RightsIn, admin: dict = Depends(_admin)) -> dict[str, Any]:
    u = None
    with write() as c:
        u = one(c, "SELECT UserID, LoginName FROM MstUser WHERE UserID=:u", u=user_id)
        if not u:
            raise HTTPException(404, "User not found")
        for module, granted in body.modules.items():
            mid = MODULE_MENU.get(module)
            if mid is None:
                continue
            exists = one(c, "SELECT 1 x FROM MstUserRights WHERE UserId=:u AND MenuItemID=:m", u=user_id, m=mid)
            if granted:
                if exists:
                    execute(c, "UPDATE MstUserRights SET UserRights='1' WHERE UserId=:u AND MenuItemID=:m", u=user_id, m=mid)
                else:
                    execute(c, "INSERT INTO MstUserRights (UserId, MenuItemID, UserRights) VALUES (:u,:m,'1')", u=user_id, m=mid)
            elif exists:
                execute(c, "DELETE FROM MstUserRights WHERE UserId=:u AND MenuItemID=:m", u=user_id, m=mid)
        for action, granted in body.actions.items():
            ids = KOT_ACTIONS.get(action)
            if ids is None:
                continue
            for kid in ids:
                exists = one(c, "SELECT 1 x FROM MstUserRightsKOT WHERE UserID=:u AND KOTMenuItemID=:k", u=user_id, k=kid)
                if granted:
                    if exists:
                        execute(c, "UPDATE MstUserRightsKOT SET UserRights='1' WHERE UserID=:u AND KOTMenuItemID=:k", u=user_id, k=kid)
                    else:
                        execute(c, "INSERT INTO MstUserRightsKOT (UserID, KOTMenuItemID, UserRights) VALUES (:u,:k,'1')", u=user_id, k=kid)
                elif exists:
                    execute(c, "DELETE FROM MstUserRightsKOT WHERE UserID=:u AND KOTMenuItemID=:k", u=user_id, k=kid)
        ops.audit(c, admin, "user.rights.update", "MstUserRights", user_id, u["LoginName"])
    return {"ok": True}
