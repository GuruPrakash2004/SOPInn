"""SQL Server access through SQLAlchemy Core. All SQL is parameterised."""
from __future__ import annotations

import datetime as dt
from contextlib import contextmanager
from decimal import Decimal
from typing import Any, Iterator
from urllib.parse import quote_plus

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Connection, Engine

from ..config import get_settings

_engine: Engine | None = None


def get_engine() -> Engine:
    global _engine
    if _engine is None:
        s = get_settings()
        odbc = (
            f"DRIVER={{{s.db_driver}}};SERVER={s.db_server};DATABASE={s.db_name};"
            f"UID={s.db_user};PWD={s.db_password};TrustServerCertificate=yes"
        )
        _engine = create_engine(
            "mssql+pyodbc:///?odbc_connect=" + quote_plus(odbc),
            pool_pre_ping=True,
            pool_size=8,
            max_overflow=8,
            pool_recycle=1800,
            fast_executemany=True,
        )
    return _engine


def _clean(v: Any) -> Any:
    if isinstance(v, Decimal):
        return float(v)
    if isinstance(v, str):
        return v.rstrip()
    if isinstance(v, (bytes, bytearray, memoryview)):
        return None  # image columns are never sent to the client
    return v


def rows(conn: Connection, sql: str, **params: Any) -> list[dict[str, Any]]:
    res = conn.execute(text(sql), params)
    return [{k: _clean(v) for k, v in r._mapping.items()} for r in res]


def one(conn: Connection, sql: str, **params: Any) -> dict[str, Any] | None:
    r = rows(conn, sql, **params)
    return r[0] if r else None


def scalar(conn: Connection, sql: str, **params: Any) -> Any:
    return _clean(conn.execute(text(sql), params).scalar())


def execute(conn: Connection, sql: str, **params: Any) -> int:
    return conn.execute(text(sql), params).rowcount


@contextmanager
def read() -> Iterator[Connection]:
    with get_engine().connect() as conn:
        yield conn


@contextmanager
def write() -> Iterator[Connection]:
    """One transaction; commits on success, rolls back on any error."""
    from fastapi import HTTPException

    if not get_settings().writes_enabled:
        raise HTTPException(503, "Writes are disabled (WRITES_ENABLED=false in backend/.env)")
    with get_engine().begin() as conn:
        yield conn


def now() -> dt.datetime:
    # smalldatetime has minute precision; keep seconds out to match legacy rows
    return dt.datetime.now().replace(second=0, microsecond=0)


def today() -> dt.datetime:
    return dt.datetime.combine(dt.date.today(), dt.time())
