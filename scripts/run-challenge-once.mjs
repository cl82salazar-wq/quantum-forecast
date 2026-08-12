/**
 * One-shot Super Heavy challenge tick against live Yahoo data.
 * Node ESM — no build step. Used to verify edge + fills outside the browser.
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

// Lightweight Yahoo fetch (mirrors src/lib/market/live.ts)
const UNIVERSE = [
  "TQQQ",
  "SQQQ",
  "SOXL",
  "SOXS",
  "TSLA",
  "NVDA",
  "AMD",
  "PLTR",
  "COIN",
  "MARA",
  "QQQ",
  "UVXY",
];

async function fetchHistory(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=6mo&interval=1d&includePrePost=false`;
  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
      Accept: "application/json",
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${symbol}`);
  const json = await res.json();
  const result = json?.chart?.result?.[0];
  if (!result?.meta) throw new Error(`No data ${symbol}`);
  const meta = result.meta;
  const timestamps = result.timestamp ?? [];
  const q = result.indicators?.quote?.[0] ?? {};
  const closes = q.close ?? [];
  const history = [];
  for (let i = 0; i < timestamps.length; i++) {
    const c = closes[i];
    if (c == null || !Number.isFinite(c) || c <= 0) continue;
    history.push({
      day: history.length,
      date: new Date(timestamps[i] * 1000).toISOString().slice(0, 10),
      close: Math.round(c * 100) / 100,
      volume: q.volume?.[i] ?? 0,
    });
  }
  const price = meta.regularMarketPrice ?? history.at(-1)?.close ?? 0;
  if (history.length && price > 0) history[history.length - 1].close = price;
  // Prefer prior bar close (stable) over meta fields that can be split/stale
  const prevBar = history.length >= 2 ? history[history.length - 2].close : 0;
  const prevMeta = meta.previousClose;
  const prev =
    prevBar > 0
      ? prevBar
      : prevMeta && prevMeta > 0
        ? prevMeta
        : price;
  const dayRet = prev > 0 ? price / prev - 1 : 0;
  return { symbol, last: price, history, dayRet, name: meta.longName ?? symbol };
}

function momentum3(history) {
  if (history.length < 4) return 0;
  const a = history[history.length - 4].close;
  const b = history[history.length - 1].close;
  return a > 0 ? b / a - 1 : 0;
}

function score(m) {
  const day = m.dayRet;
  const mom = momentum3(m.history);
  // Pure momentum board for CLI (quantum engine is TS app-only)
  const edge = Math.tanh(day * 8 + mom * 4);
  return { ...m, edge, mom };
}

async function main() {
  console.log("=== GROK SUPER HEAVY — live scan ===");
  console.log("Start cash: $100 | Target: $1,000 | Mode: paper\n");

  const markets = [];
  for (const sym of UNIVERSE) {
    try {
      const m = await fetchHistory(sym);
      markets.push(score(m));
      process.stdout.write(".");
    } catch (e) {
      process.stdout.write("x");
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  console.log("\n");

  markets.sort((a, b) => Math.abs(b.edge) - Math.abs(a.edge));

  console.log("EDGE BOARD (momentum proxy)");
  console.log("─".repeat(64));
  for (const m of markets.slice(0, 12)) {
    const d = (m.dayRet * 100).toFixed(2);
    const e = m.edge.toFixed(3);
    console.log(
      `${m.symbol.padEnd(6)} $${String(m.last.toFixed(2)).padStart(8)}  day ${d.padStart(7)}%  edge ${e.padStart(7)}  3d ${(m.mom * 100).toFixed(1)}%`,
    );
  }

  const inv = new Set(["SQQQ", "SOXS", "UVXY"]);
  const bullBias =
    markets.filter((m) => !inv.has(m.symbol)).reduce((a, m) => a + m.edge, 0) >= 0;
  const pool = markets.filter((m) => (bullBias ? !inv.has(m.symbol) : inv.has(m.symbol)));
  const pick =
    pool
      .filter((m) => (bullBias ? m.edge > 0 : m.edge < 0))
      .sort((a, b) => Math.abs(b.edge) - Math.abs(a.edge))[0] ??
    pool.sort((a, b) => Math.abs(b.edge) - Math.abs(a.edge))[0] ??
    markets[0];

  if (!pick || pick.last <= 0) {
    console.log("\nNo tradeable pick.");
    process.exit(1);
  }

  const cash = 100;
  const risk = 0.92;
  const qty = Math.floor(((cash * risk) / pick.last) * 10000) / 10000;
  const notional = qty * pick.last;

  console.log("\n=== FIRST DEPLOYMENT (paper) ===");
  console.log(`Bias: ${bullBias ? "BULL" : "BEAR"}`);
  console.log(`BUY ${qty} ${pick.symbol} @ $${pick.last.toFixed(2)}`);
  console.log(`Notional: $${notional.toFixed(2)} (${(risk * 100).toFixed(0)}% of $100)`);
  console.log(`Day move: ${(pick.dayRet * 100).toFixed(2)}%`);
  console.log(
    `Path to $1k: need ${((1000 / cash - 1) * 100).toFixed(0)}% total return in 2 sessions`,
  );
  console.log(
    `\nHonesty: 10× in 2 days on equities/3× ETFs is lottery-odds. Agent will TP@12% / SL@6% and rotate.`,
  );
  console.log("Open /challenge in the app for continuous ticks with quantum+QML.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
