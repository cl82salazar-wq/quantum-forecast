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

## App routes

- `/` — Live forecast (path integral, decoherence, QML)
- `/trade` — Robinhood-style paper desk + hidden execution economics
- `/structure` — Research: what retail apps don’t show
- `/agent` — Continuous quantum+QML paper agent

## Stack

React 19, TanStack Start, Vite, Tailwind, Zustand, Recharts, live Yahoo chart data (server-side).

## Scripts

| Command | Purpose |
|---------|---------|
| `npm run dev` | Dev server on `0.0.0.0:8080` |
| `npm run build` | Production build |
| `npm run typecheck` | TypeScript check |
