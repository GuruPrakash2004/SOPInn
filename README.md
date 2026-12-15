# PosInn

Restaurant POS for Softvent: a cinematic 3D entry (doors open → building → floor) over the
existing SQL Server database `POSBARGGreen`, following its doc-designer concept.

- **Frontend**: React + TypeScript, Tailwind CSS v4, Motion, GSAP, three.js via React Three Fiber
  (`frontend/`). All server calls go through `src/api.ts`.
- **Backend**: Python FastAPI (`backend/`). It serves the built frontend at its base URL, the API at
  `/api/*` and live updates at `/ws`.

## Run

```powershell
# one-time
cd backend;  python -m pip install -r requirements.txt
cd ..\frontend;  npm install

# build the screens, then start the server (serves everything on :8000)
cd frontend;  npm run build
cd ..\backend; python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Open `http://<this-pc>:8000/`. For frontend work run `npm run dev` (Vite on :5173 proxies `/api` and `/ws` to :8000).

Settings live only in `backend/.env` (gitignored); `backend/.env.example` lists them. `WRITES_ENABLED`
must be `true` for KOTs and bills to be saved.

## Modules

| Module | Was | Route |
|---|---|---|
| Create Order | Tables, KOT, Touch and Takeaway | `/app/order` (3D floor, 2D plan, table list, touch tiles; dine-in or takeaway) |
| Kitchen Live | Kitchen Display | `/app/kitchen` |
| Cashier | Service Billing | `/app/cashier` (bill open orders, direct bill, today's bills) |
| Stock Control | Inventory | `/app/stock` |
| Business Insights | Reports | `/app/insights` |
| Masters | doc-designer masters | `/app/masters` |

## How PosInn writes to the legacy database

- **KOT**: `TrnHdrKOT`/`TrnDtlKOT` with the daily `KOTNo`, then `MstTbl.Status='O'` (as `USP_ADD_KOT`).
- **Print bill**: `MstTbl.Status='P'` only.
- **Receive payment**: `TrnHdrINV`/`TrnDtlINV`/`TrnHdrINVBC` with `Paid='Y'`, `INVNO = FinYear/Prefix-InvCNo`,
  totals from the doc-designer Invoice formulas (document 200), then the table returns to `'V'`.
- **Cancel item**: `TrnHdrKotCancel`/`TrnDtlKotCancel`; the original line keeps its row with the reduced quantity.
- **PosInn-only state** goes in new `Pin*` tables (`backend/app/db/migrations/001_pin_tables.sql`). No legacy table is altered.

The legacy stored procedures build SQL from strings, so PosInn re-implements their logic with parameterised SQL.

## Sample data (on the live database, tagged)

```powershell
cd backend
python -m app.db.demo status
python -m app.db.demo seed     # busy evening + a week of bills, wastage, reorder levels
python -m app.db.demo clear    # removes all of it and restores changed values
```

Admins can do the same from **Masters → Sample data**. Every sample row has `AddedBy = 'POSINN-DEMO'`,
sample bills are numbered `DEMO/yymmdd-n` with `InvCNo = 0` (the real bill series is untouched), only
free tables are used, and changed master values are restored by `clear`. Until it is cleared, the
legacy POS also sees those tables as occupied and the sample bills in date-wise reports.

## Tests

```powershell
cd backend;  python -m pytest -q        # write tests run in a transaction that is always rolled back
cd frontend; npm run typecheck; npm run build
```

Backup taken before the first write: `D:\ClientData\SQLBackups14\POSBARGGreen_pre_posinn_20261214_1544.bak` (on the SQL server).
