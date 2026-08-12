# Quantum Forecast — Windows PowerShell guide

Continue this build on your PC with **PowerShell** and Grok in chat.

## What you need once

1. **Node.js LTS** — https://nodejs.org  
2. **Git for Windows** — https://git-scm.com/download/win  
3. Close PowerShell after installing, then open a **new** PowerShell window.

There is a **space** between every command and its argument.  
The hyphen key is `-` (next to `0` on most keyboards).

---

## Option A — fastest (copy one block at a time)

### 1) Go to Downloads

```powershell
cd $env:USERPROFILE\Downloads
```

### 2) Clone the app (only once)

```powershell
git clone https://github.com/cl82salazar-wq/quantum-forecast.git
```

### 3) Enter the folder

```powershell
cd quantum-forecast
```

### 4) Install packages (only once, or after updates)

```powershell
npm install
```

### 5) Start the app

```powershell
npm run dev
```

### 6) Open in browser

When it says the server is ready, open:

**http://localhost:8080**

Leave the PowerShell window open. Stop with `Ctrl+C`.

---

## Option B — scripts (after clone)

```powershell
cd $env:USERPROFILE\Downloads\quantum-forecast
powershell -ExecutionPolicy Bypass -File .\scripts\windows\Setup-QuantumForecast.ps1
powershell -ExecutionPolicy Bypass -File .\scripts\windows\Start-QuantumForecast.ps1
```

---

## Tabs in the app

| Path | What it is |
|------|------------|
| `/` or `/challenge` | Super Heavy paper challenge (robot trades for you) |
| `/forecast` | Live quantum forecast |
| `/trade` | Manual paper broker + hidden PFOF/routing |
| `/structure` | What retail apps hide |
| `/agent` | Older client-side paper agent |

The autonomous book is saved locally as `data/autopilot-state.json` (not committed). Delete that file or use Hard reset for a fresh $100 book. |

---

## Common errors

| Message | Fix |
|---------|-----|
| `git` is not recognized | Install Git, **new** PowerShell window |
| `npm` / `node` is not recognized | Install Node LTS, **new** PowerShell window |
| `running scripts is disabled` | `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser` |
| `fatal: repository ... does not exist` | Use the **full** URL including `https://` and `.git` |
| Folder not found | `cd $env:USERPROFILE\Downloads` then `dir` |

---

## Update later

```powershell
cd $env:USERPROFILE\Downloads\quantum-forecast
git pull
npm install
npm run dev
```

---

## Working with Grok

1. Keep PowerShell open on your machine.  
2. In Grok chat, paste any error text (or describe the red message).  
3. Grok will give the **next exact command**.  
4. Type it in PowerShell, press Enter, report back.

This app is **educational / paper trading**. Not a real broker. Not investment advice.
