"""Run PosInn migrations and seed floors.  Usage:  python -m app.db.migrate"""
from __future__ import annotations

import re
from pathlib import Path

from sqlalchemy import text

from .engine import get_engine
from ..modules.layout_seed import sync_layout

MIGRATIONS = Path(__file__).parent / "migrations"


def run() -> None:
    eng = get_engine()
    for f in sorted(MIGRATIONS.glob("*.sql")):
        batches = [b.strip() for b in re.split(r"^\s*GO\s*$", f.read_text(), flags=re.M | re.I)]
        with eng.begin() as conn:
            for b in batches:
                if b and not all(l.strip().startswith("--") or not l.strip() for l in b.splitlines()):
                    conn.execute(text(b))
        print("applied", f.name)
    with eng.begin() as conn:
        print(sync_layout(conn))


if __name__ == "__main__":
    run()
