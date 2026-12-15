from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from ..db.engine import read, one
from ..security import authenticate, current_user, issue_token, rights_for

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginIn(BaseModel):
    username: str | None = None
    password: str | None = None
    pin: str | None = None


@router.post("/login")
def login(body: LoginIn) -> dict[str, Any]:
    with read() as c:
        user = authenticate(c, body.username, body.password, body.pin)
        rights = rights_for(c, user)
        comp = one(c, "SELECT TOP 1 CompName, ShortName FROM MstComp") or {}
    return {
        "token": issue_token(user, rights),
        "user": {"id": user["UserID"], "login": user["LoginName"], "name": user["UserName"], "rights": rights},
        "outlet": comp.get("CompName") or "PosInn",
    }


@router.get("/me")
def me(user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    return {"id": int(user["sub"]), "login": user["login"], "name": user["name"], "rights": user["rights"]}
