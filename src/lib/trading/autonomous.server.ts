/**
 * Server-side Super Heavy autopilot — fully autonomous paper desk.
 *
 * Starts on first ensureAutopilot() call (from any page / API poll).
 * Keeps a singleton book in process memory, restores from disk on boot,
 * and persists after meaningful mutations so restarts keep the challenge.
 * Ticks on a timer with live Yahoo data. No human click required.
 *
 * PAPER ONLY — never sends real brokerage orders.
 */

import { fetchLiveHistory } from "@/lib/market/live";
import {
  createAccount,
  equity,
  CHALLENGE_CASH,
  type PaperAccount,
} from "./paper";
import type { AgentDecision, MarketBundle } from "./agent";
import {
  DEFAULT_CHALLENGE_CONFIG,
  rankUniverse,
  runChallengeTick,
  startChallengeMeta,
  type ChallengeConfig,
  type ChallengeMeta,
  type ChallengeScored,
} from "./challenge";
import type { AutopilotSnapshot, BoardRow } from "./autopilot-types";
import {
  loadPersistedAutopilot,
  persistAutopilotNow,
  schedulePersistAutopilot,
} from "./autopilot-persist.server";

export type { AutopilotSnapshot, BoardRow } from "./autopilot-types";

const config: ChallengeConfig = {
  ...DEFAULT_CHALLENGE_CONFIG,
  intervalSec: 15,
};

type Engine = {
  account: PaperAccount;
  meta: ChallengeMeta;
  decisions: AgentDecision[];
  board: BoardRow[];
  tickCount: number;
  lastTickAt: number | null;
  lastError: string | null;
  statusLine: string;
  seed: number;
  timer: ReturnType<typeof setInterval> | null;
  ticking: boolean;
  started: boolean;
};

function bootMeta(): ChallengeMeta {
  return startChallengeMeta(config);
}

function freshBook(): PaperAccount {
  return createAccount(config.startCash || CHALLENGE_CASH);
}

const engine: Engine = {
  account: freshBook(),
  meta: bootMeta(),
  decisions: [],
  board: [],
  tickCount: 0,
  lastTickAt: null,
  lastError: null,
  statusLine: "Autopilot booting…",
  seed: Date.now() % 1_000_000,
  timer: null,
  ticking: false,
  started: false,
};

function persistSnapshot(immediate = false): void {
  const payload = {
    account: engine.account,
    meta: engine.meta,
    decisions: engine.decisions,
    board: engine.board,
    tickCount: engine.tickCount,
    lastTickAt: engine.lastTickAt,
    lastError: engine.lastError,
    statusLine: engine.statusLine,
    seed: engine.seed,
  };
  if (immediate) persistAutopilotNow(payload);
  else schedulePersistAutopilot(payload);
}

function slimBoard(scored: ChallengeScored[]): BoardRow[] {
  return scored.slice(0, 12).map((s) => ({
    symbol: s.symbol,
    last: s.last,
    edge: s.edge,
    dayRet: s.dayRet,
    pathRet: s.pathRet,
    qmlRet: s.qmlRet,
    label: s.label,
    pathSignal: s.pathSignal,
    qmlSignal: s.qmlSignal,
  }));
}

async function loadMarkets(): Promise<MarketBundle[]> {
  const bundles: MarketBundle[] = [];
  for (const sym of config.universe) {
    try {
      const data = await fetchLiveHistory(sym, "6mo");
      bundles.push({
        symbol: data.symbol,
        last: data.quote.price,
        history: data.history,
      });
    } catch {
      /* skip */
    }
    // light pacing for Yahoo
    await new Promise((r) => setTimeout(r, 60));
  }
  return bundles;
}

function maybeRestart(): void {
  const { meta, account } = engine;
  const eq = equity(account);

  // Keep hunting: restart book after loss / expiry (never sit idle)
  if (meta.status === "lost" || meta.status === "expired") {
    engine.account = freshBook();
    engine.meta = bootMeta();
    engine.statusLine = `Auto-restart after ${meta.status} · new $100 book`;
    return;
  }

  // Target hit — stay won (mission complete)
  if (meta.status === "won") {
    engine.statusLine = `TARGET HIT · equity ${eq.toFixed(2)} — mission complete`;
    return;
  }

  // Stale idle — re-arm
  if (!meta.active || meta.status === "idle") {
    engine.account = freshBook();
    engine.meta = bootMeta();
    engine.statusLine = "Auto-armed Super Heavy · $100 book";
  }
}

async function runOneTick(): Promise<void> {
  if (engine.ticking) return;
  engine.ticking = true;
  try {
    const beforeKey = bookFingerprint();
    maybeRestart();

    // Freeze after win
    if (engine.meta.status === "won") {
      engine.lastTickAt = Date.now();
      // Persist status/timestamp if book changed via maybeRestart path earlier
      if (bookFingerprint() !== beforeKey) persistSnapshot();
      return;
    }

    engine.statusLine = "Fetching live market data…";
    const markets = await loadMarkets();
    if (!markets.length) {
      engine.lastError = "No market data this tick";
      engine.statusLine = "Retry — Yahoo feed empty";
      engine.lastTickAt = Date.now();
      return;
    }

    engine.seed += 1;
    const {
      account,
      meta,
      decision,
      decisions: batch,
    } = runChallengeTick({
      account: engine.account,
      config,
      markets,
      seed: engine.seed,
      meta: engine.meta,
    });

    engine.account = account;
    engine.meta = meta;
    const added = batch.length ? batch : [decision];
    engine.decisions = [...added, ...engine.decisions].slice(0, 150);
    engine.board = slimBoard(rankUniverse(markets, engine.seed));
    engine.tickCount += 1;
    engine.lastTickAt = Date.now();
    engine.lastError = null;

    const eq = equity(account);
    engine.statusLine = `${new Date().toLocaleTimeString()} · ${decision.action.toUpperCase()} ${decision.symbol}${decision.qty != null ? ` ×${decision.qty}` : ""} · eq $${eq.toFixed(2)} · tick #${engine.tickCount} · ${decision.skipped ?? "ok"}`;
    persistSnapshot();
  } catch (e) {
    engine.lastError = e instanceof Error ? e.message : String(e);
    engine.statusLine = `Autopilot error: ${engine.lastError}`;
    engine.lastTickAt = Date.now();
  } finally {
    engine.ticking = false;
  }
}

function bookFingerprint(): string {
  return JSON.stringify({
    cash: engine.account.cash,
    positions: engine.account.positions,
    meta: engine.meta,
    tickCount: engine.tickCount,
  });
}

/** Idempotent — starts the autonomous loop once per process. */
export function ensureAutopilot(): void {
  if (engine.started) return;
  engine.started = true;

  const restored = loadPersistedAutopilot();
  if (restored) {
    engine.account = restored.account;
    engine.meta = restored.meta;
    engine.decisions = restored.decisions;
    engine.board = restored.board;
    engine.tickCount = restored.tickCount;
    engine.lastTickAt = restored.lastTickAt;
    engine.lastError = restored.lastError;
    engine.seed = restored.seed;
    const eq = equity(engine.account);
    engine.statusLine = `Restored paper book · eq $${eq.toFixed(2)} · tick #${engine.tickCount} · ${engine.meta.status}`;
  } else {
    engine.meta = bootMeta();
    engine.account = freshBook();
    engine.statusLine = "Autonomous Super Heavy online · first tick firing";
    persistSnapshot(true);
  }

  void runOneTick();
  const ms = Math.max(12, config.intervalSec) * 1000;
  engine.timer = setInterval(() => {
    void runOneTick();
  }, ms);
  // Don't keep process alive solely for this in tests; in Vite/Node server it's fine
  if (engine.timer && typeof engine.timer === "object" && "unref" in engine.timer) {
    try {
      (engine.timer as NodeJS.Timeout).unref?.();
    } catch {
      /* ignore */
    }
  }
}

export function getAutopilotSnapshot(): AutopilotSnapshot {
  ensureAutopilot();
  return {
    autonomous: true,
    running: engine.started && engine.meta.status !== "won",
    tickCount: engine.tickCount,
    lastTickAt: engine.lastTickAt,
    lastError: engine.lastError,
    statusLine: engine.statusLine,
    account: engine.account,
    meta: engine.meta,
    config,
    decisions: engine.decisions,
    board: engine.board,
    equity: equity(engine.account),
  };
}

/** Force a new $100 book and keep running (still autonomous). */
export function hardResetAutopilot(): AutopilotSnapshot {
  ensureAutopilot();
  engine.account = freshBook();
  engine.meta = bootMeta();
  engine.decisions = [];
  engine.board = [];
  engine.tickCount = 0;
  engine.lastError = null;
  engine.statusLine = "Hard reset · autonomous $100 book relaunched";
  persistSnapshot(true);
  void runOneTick();
  return getAutopilotSnapshot();
}
