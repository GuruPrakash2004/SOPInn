# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

PosInn is a restaurant POS (Create Order with a 3D floor, 2D plan, table list, touch tiles and takeaway; Kitchen Live KDS; Cashier; Stock Control; Business Insights; Masters). It is a FastAPI backend in `backend/` and a React 19 + TypeScript + Vite frontend in `frontend/`.

**It runs on top of a live legacy database.** The backend reads and writes the existing Softvent POS SQL Server database (tables `MstTbl`, `TrnHdrKOT`, `TrnHdrINV`, `MstUser`, `UtlDocDsgrFlds`, ...), and the legacy POS app keeps running against it at the same time. `docs/plan.md` describes PostgreSQL and a new data model. That was the first plan; the code reuses the legacy schema instead.

## Commands

Run all commands from PowerShell. The venv lives at `backend/.venv` and is gitignored.

### Backend (`backend/`)

```powershell
cd backend
# one-time setup
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env          # then fill in DB_* and JWT_SECRET

# create/update the Pin* side tables and seed floor layouts (idempotent)
python -m app.db.migrate

# dev server (Vite proxies /api and /ws here)
uvicorn app.main:app --reload --port 8000
# production / LAN: also serves frontend/dist
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Tests (activate the venv first, or call `.\.venv\Scripts\python -m pytest ...`):

```powershell
python -m pytest -m "not db"                                    # pure unit tests, no database
python -m pytest                                                # all tests, including the SQL Server ones
python -m pytest tests/test_formula.py::test_bar_items_are_not_taxed   # a single test
```

Tests marked `db` connect to the SQL Server in `backend/.env`. Their write tests run the whole KOT → print → settle flow inside one transaction that is always rolled back. They assume real outlet data exists, for example more than 100 tables and items and a vacant table on the highest floor.

The pytest warning `Unknown config option: asyncio_default_fixture_loop_scope` is expected, because pytest-asyncio is not installed.

### Frontend (`frontend/`)

```powershell
cd frontend
npm install
npm run dev         # http://localhost:5173, proxies /api and /ws to :8000
npm run typecheck   # tsc -b --noEmit (strict, noUnusedLocals/Parameters)
npm run build       # tsc + vite build -> frontend/dist, which FastAPI serves
npm run preview
```

The frontend has no linter and no test runner. `npm run typecheck` is the check to run.

The entry point is `src/main.tsx`, as `index.html` names it.

## Configuration and safety

- Settings come only from `backend/.env`, read by `app/config.py` (pydantic-settings). `.env.example` lists every key.
- **`WRITES_ENABLED`** guards every write. `db.engine.write()` returns 503 while it is false. Keep it false on a client database until a backup has been taken. `.env` records the backup that was taken before writes were first enabled.
- `SALES_COUNTER_ID` chooses the legacy sales counter used for bill numbers. `POLL_SECONDS` sets how often the server checks for changes made by the legacy POS.

## Backend architecture

- **Data access** (`app/db/engine.py`): SQLAlchemy Core with hand-written, parameterised SQL through the helpers `rows` / `one` / `scalar` / `execute` on a `Connection`. There is no ORM. `_clean` converts `Decimal` to `float`, strips trailing spaces from CHAR columns and drops binary columns. `now()` truncates to the minute to match the legacy `smalldatetime` rows. Use `with read() as c:` for queries. Use `with write() as c:` for a single committed transaction, which is gated by `WRITES_ENABLED`.
- **Route pattern**: each feature in `app/modules/<feature>.py` is a thin `APIRouter` with Pydantic input models. It authorizes with `Depends(need_module("..."))` or `Depends(need_action("..."))`, opens `read()` or `write()`, calls a function in **`app/modules/ops.py`**, and then calls `hub.publish(...)` after the transaction commits. The business logic lives in `ops.py`, and every function there takes a `Connection`. That is how the `db` tests can call `ops.*` inside a transaction they roll back. Keep new logic in that shape.
- **Writing legacy tables**: `ops.py` writes rows exactly the way the Softvent POS does. Its module docstring describes the table status values `V`/`O`/`P`, the KOT and invoice tables, and the cancel tables. Follow that docstring and the existing functions when you touch legacy tables. Never alter a legacy table. PosInn-only state goes in `Pin*` tables: `PinFloor`, `PinTableLayout`, `PinKdsTicket`, `PinToken`, `PinItemMedia`, `PinAudit`, `PinTableSession`. Those tables are created by `app/db/migrations/*.sql`, which are additive and idempotent, with batches split on `GO`. Log user actions with `ops.audit()`.
- **Doc designer** (`app/docdesigner/`): the legacy app stores document metadata in `UtlTransactions` and `UtlDocDsgrFlds`, and that metadata drives masters and bill totals.
  - `registry.get_doc` loads a document's fields, cached for 60 seconds. Columns matching `SENSITIVE` are never sent to clients.
  - `formula.py` evaluates the legacy formula language (`#FLD#`, `SVTCOLSUM`, `SVTCOLSUMGROUP`, `SVTROUNDOFFAMT`, `SVTROUND50`) through a whitelisted `ast` walk, not `eval`.
  - `numbering.py` reproduces the legacy KOT and invoice number series under `UPDLOCK, HOLDLOCK`.
  - Important document IDs: 200 is the invoice, 201 the invoice bill-category document and 206 food wastage. Bill totals must match the legacy invoices to the paisa; `test_formulas_match_stored_invoices` checks this.
- **Auth** (`app/security.py`): login checks `MstUser` by password or PIN. Rights come from the legacy `MstUserRights` and `MstUserRightsKOT` tables through the `MODULE_MENU` and `KOT_ACTIONS` maps and are embedded in the HS256 JWT. A user is admin when `UserID` is 1 or the login is `ADMIN`. A new module or action needs an entry in those maps. The frontend checks rights with `useSession().can(module)` and `.allowed(action)`.
- **Realtime** (`app/realtime.py`): a single `hub`. Route handlers are sync, so they call the thread-safe `hub.publish(event)`. A poller started in the app lifespan compares a snapshot of the legacy tables every `POLL_SECONDS` and broadcasts when something changes, which picks up changes made by the legacy POS. Event names must match `LiveEvent` in `frontend/src/ws.ts`.
- **Serving the SPA**: `main.py` serves `frontend/dist` with an index.html fallback for every path that is not `/api/*` or `/ws`. The `/assets` mount is decided at import time, so restart uvicorn after the first `npm run build`.

## Frontend architecture

- `src/api.ts` is the only HTTP layer. It holds every endpoint as `api.*` along with the shared response types. It sends same-origin `/api` requests with a Bearer token from the session store, and a 401 logs the user out. When you add a backend route, add it here too.
- `src/ws.ts` keeps one auto-reconnecting socket per tab at `/ws?token=...`. Components subscribe with `useLive([...events], fn)` and read the connection state with `useOnline()`.
- The zustand stores in `src/store/` are persisted to localStorage:
  - `session` (`posinn-session`) holds the token, the user and their rights.
  - `stage` (`posinn-stage`) drives the **single persistent 3D canvas**. Its scenes run `entrance` → `opening` → `building` → `diving` → `floor` (or `hidden`). It also stores the quality preset, the 3D/2D view and the selected table.
- The 3D stack is three.js with `@react-three/fiber`, `drei` and `postprocessing`; GSAP and Motion handle animation. `vite.config.ts` splits these libraries into their own chunks. HDRIs and fonts are in `public/`.
- **Ordering flow**: `modules/CreateOrder.tsx` is the only order page (route `order`); `stage.view` picks 3D / 2D / list / touch and `stage.mode` dine-in / takeaway. Every view renders `ui/OrderPane.tsx` (`OrderComposer` with Send to Kitchen and Print Bill, `TableStatus`). Print Bill sends unsent dishes, then opens `ui/BillPanel.tsx`. `modules/Cashier.tsx` bills open tables and tokens, lists today's bills and makes direct bills (`ui/DirectBill.tsx` → `POST /api/bill/direct`, KOT and invoice in one transaction).
- **Page rights keys** stay the old module names: `smart-tables` = Create Order, `quick-bill` = Cashier (`modules/registry.tsx`).
- **Meal tabs**: the item master has no time of day, so `backend/app/modules/meals.py` derives Morning / Lunch / Dinner from dish name and group.
- **Table status overrides** go through `ops.set_table_status`; freeing a table with dishes cancels them with a reason.
- **Branding**: `ui/Logo.tsx` (theme-aware, files in `public/brand/`, sources in `docs/`), `ui/SoftventCard.tsx`, `three/Sign.tsx`.
- `src/index.css` holds the Tailwind v4 `@theme` tokens (espresso/brass palette) and the component classes `.panel`, `.glass`, `.field`, `.btn-*`, `.chip` and `.label`. The table-state colours appear in both `@theme` and `STATE_COLOR` in `api.ts`, and the two must stay in sync. The six states are free, seated, cooking, ready, dining and bill.
- `public/sw.js` is a minimal PWA service worker. It never caches `/api` or `/ws`.
- The floor layout uses metres, with x pointing right, z pointing toward the entrance and the origin at the building centre. The `grand` floor follows the floor-plan PNG in the repo root, using `GRAND_SLOTS` in `backend/app/modules/layout_seed.py`. Tables with no layout are placed by `sync_layout`, which runs from `python -m app.db.migrate` or the admin-only `POST /api/tables/layout/sync`.
