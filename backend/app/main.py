"""PosInn API + static frontend.  Run:  uvicorn app.main:app --host 0.0.0.0 --port 8000"""
from __future__ import annotations

import asyncio
import logging
import mimetypes
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.exc import DBAPIError

from .config import get_settings
from .db.engine import read, scalar
from .modules import (auth, business_insights, expense, kitchen_live, masters, party_order, production_issue,
                      purchase_bill, quick_bill, smart_kot, smart_tables, stock_control, takeaway_express,
                      user_master)
from .print import router as print_router
from .realtime import hub
from .security import decode

# Windows can map .js to text/plain through the registry; browsers then refuse to run ES modules.
for _ext, _type in ((".js", "text/javascript"), (".mjs", "text/javascript"), (".css", "text/css"), (".svg", "image/svg+xml"),
                    (".webmanifest", "application/manifest+json"), (".woff", "font/woff"), (".woff2", "font/woff2"), (".hdr", "application/octet-stream")):
    mimetypes.add_type(_type, _ext)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("posinn")


@asynccontextmanager
async def lifespan(_: FastAPI):
    task = asyncio.create_task(hub.poll_forever())
    yield
    task.cancel()


app = FastAPI(title="PosInn API", version="1.0.0", lifespan=lifespan)

for r in (auth.router, smart_tables.router, smart_kot.router, kitchen_live.router, quick_bill.router,
          takeaway_express.router, stock_control.router, business_insights.router, masters.router,
          expense.router, party_order.router, production_issue.router, purchase_bill.router, print_router.router,
          user_master.router):
    app.include_router(r)


@app.middleware("http")
async def timing(request: Request, call_next):
    import time
    t = time.perf_counter()
    response = await call_next(request)
    response.headers["Server-Timing"] = f"app;dur={(time.perf_counter() - t) * 1000:.1f}"
    return response


@app.exception_handler(DBAPIError)
async def db_error(_: Request, exc: DBAPIError):
    # SQLSTATE 08xxx: no connection. One line in the log, and a message the user can act on.
    if str(next(iter(getattr(exc.orig, "args", ())), "")).startswith("08"):
        log.error("cannot reach the database server (DB_SERVER in .env)")
        return JSONResponse({"detail": "Cannot reach the database server. Check that the database PC is on and connected."}, status_code=503)
    log.exception("database error", exc_info=exc)
    return JSONResponse({"detail": "Database error: " + str(exc.orig).split("[SQL Server]")[-1][:300]}, status_code=500)


@app.get("/api/health")
def health() -> dict:
    s = get_settings()
    with read() as c:
        v = scalar(c, "SELECT COUNT(*) FROM PinFloor")
    return {"ok": True, "db": s.db_name, "floors": v, "writes": s.writes_enabled}


@app.websocket("/ws")
async def ws(websocket: WebSocket, token: str = ""):
    try:
        decode(token)
    except HTTPException:
        await websocket.close(code=4401)
        return
    await hub.connect(websocket)
    try:
        while True:
            await websocket.receive_text()  # keep-alive pings from the client
    except WebSocketDisconnect:
        hub.disconnect(websocket)


# ------------------------------------------------------------- frontend (built by `npm run build`)
dist = get_settings().frontend_dist
if (dist / "assets").exists():
    app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")


@app.get("/{path:path}", include_in_schema=False)
def spa(path: str):
    if path.startswith(("api/", "ws")):
        raise HTTPException(404)
    f = (dist / path).resolve()
    if path and f.is_file() and dist.resolve() in f.parents:
        return FileResponse(f)
    index = dist / "index.html"
    if index.exists():
        return FileResponse(index, headers={"Cache-Control": "no-cache"})
    return JSONResponse({"detail": "Frontend not built yet: run `npm run build` in frontend/"}, status_code=503)
