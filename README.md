# Quantum Forecast

Live equities · quantum path-integral forecasts · paper trading · market microstructure transparency (PFOF, dark pools, routing) · continuous paper agent.

**Educational only. Not investment advice. Paper trading only — no real brokerage orders.**

## Quick start (Windows PowerShell)

See **[POWERSHELL.md](./POWERSHELL.md)** for copy-paste steps.

```powershell
cd $env:USERPROFILE\Downloads
git clone https://github.com/cl82salazar-wq/quantum-forecast.git
cd quantum-forecast
npm install
npm run dev
```

Open http://localhost:8080

Or:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\windows\Setup-QuantumForecast.ps1
powershell -ExecutionPolicy Bypass -File .\scripts\windows\Start-QuantumForecast.ps1
```

## Quick start (macOS / Linux)

```bash
git clone https://github.com/cl82salazar-wq/quantum-forecast.git
cd quantum-forecast
npm install
npm run dev
```

## Super Heavy challenge (paper autopilot)

Home (`/`) is the **$100 → $1,000** educational paper challenge. A server-side autopilot (“Super Heavy”) ticks on live Yahoo prices — no clicks required. **Paper only; never sends brokerage orders.**

| Path | What it is |
|------|------------|
| `/` or `/challenge` | Super Heavy desk (autonomous paper book) |
| `/forecast` | Path-integral / QML charts |
| `/trade` | Manual paper desk + hidden execution economics |
| `/structure` | Research: what retail apps don’t show |
| `/agent` | Older client-side quantum+QML paper agent |

### Persistence

The autopilot book (cash, positions, challenge meta, tick count) is restored across server restarts from **`data/autopilot-state.json`**. That file is **gitignored** — do not commit it. Delete the file (or use **Hard reset** in the UI) to start a fresh $100 book.

## Stack

React 19, TanStack Start, Vite, Tailwind, Zustand, Recharts, live Yahoo chart data (server-side).

## Scripts

| Command | Purpose |
|---------|---------|
| `npm run dev` | Dev server on `0.0.0.0:8080` |
| `npm run build` | Production build |
| `npm run typecheck` | TypeScript check |
