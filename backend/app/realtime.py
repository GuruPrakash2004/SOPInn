"""WebSocket hub.  PosInn actions publish events directly; a light poller also picks up
changes the legacy POS makes (table status, new KOTs, new bills)."""
from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

from fastapi import WebSocket

from .config import get_settings
from .db.engine import read, rows, scalar

log = logging.getLogger("posinn.realtime")


class Hub:
    def __init__(self) -> None:
        self.clients: set[WebSocket] = set()
        self._loop: asyncio.AbstractEventLoop | None = None

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        self.clients.add(ws)

    def disconnect(self, ws: WebSocket) -> None:
        self.clients.discard(ws)

    async def broadcast(self, event: str, data: Any = None) -> None:
        msg = json.dumps({"event": event, "data": data}, default=str)
        dead = []
        for ws in list(self.clients):
            try:
                await ws.send_text(msg)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.disconnect(ws)

    def publish(self, event: str, data: Any = None) -> None:
        """Thread-safe publish from sync route handlers."""
        if self._loop and self.clients:
            asyncio.run_coroutine_threadsafe(self.broadcast(event, data), self._loop)

    def _snapshot(self) -> tuple[Any, ...]:
        with read() as c:
            status = rows(c, "SELECT TblID, Status FROM MstTbl WHERE TblID<>0 ORDER BY TblID")
            kot = scalar(c, "SELECT ISNULL(MAX(KOTID),0) FROM TrnHdrKOT")
            inv = scalar(c, "SELECT ISNULL(MAX(INVID),0) FROM TrnHdrINV")
            kds = scalar(c, "SELECT ISNULL(MAX(UpdatedOn),0) FROM PinKdsTicket")
            kotb = scalar(c, "SELECT COUNT(*) FROM TrnHdrKOT WHERE KOTDate=CAST(GETDATE() AS DATE) AND Billed='Y'")
        return tuple((r["TblID"], r["Status"]) for r in status), kot, inv, str(kds), kotb

    async def poll_forever(self) -> None:
        self._loop = asyncio.get_running_loop()
        last: tuple[Any, ...] | None = None
        while True:
            await asyncio.sleep(get_settings().poll_seconds)
            if not self.clients:
                continue
            try:
                snap = await asyncio.to_thread(self._snapshot)
            except Exception as e:  # DB hiccup: keep polling
                log.warning("poll failed: %s", e)
                continue
            if last is not None and snap != last:
                if snap[0] != last[0]:
                    await self.broadcast("tables.changed")
                if snap[1] != last[1] or snap[4] != last[4]:
                    await self.broadcast("kot.changed")
                if snap[2] != last[2]:
                    await self.broadcast("bill.changed")
                if snap[3] != last[3]:
                    await self.broadcast("kds.changed")
            last = snap


hub = Hub()
