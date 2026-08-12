/**
 * Grok Super Heavy — $100 → $1,000 paper day-trade challenge (2 market days).
 *
 * Uses live Yahoo prices only. No real brokerage orders.
 * 10× in two sessions is lottery-odds territory; this maximizes aggression
 * under risk controls so the desk can actually fire with a $100 book.
 */

import {
  runQuantumForecast,
  consensusSignal,
  type ForecastResult,
} from "@/lib/quantum/engine";
import { runQuantumML } from "@/lib/quantum/qml";
import {
  estimateParams,
  type HistoryPoint,
} from "@/lib/market/instruments";
import {
  placeMarketOrder,
  equity,
  normalizeQty,
  type PaperAccount,
  CHALLENGE_CASH,
  CHALLENGE_TARGET,
} from "./paper";
import type { AgentDecision, MarketBundle } from "./agent";
import type { ExecutionReport } from "./microstructure";

export const CHALLENGE_MARKET_DAYS = 2;

export type ChallengeConfig = {
  startCash: number;
  targetEquity: number;
  marketDays: number;
  /** Max fraction of equity to risk on a single entry (0–1) */
  riskPerTrade: number;
  /** Take-profit on open position (fraction) */
  takeProfit: number;
  /** Stop-loss on open position (fraction) */
  stopLoss: number;
  /** Min |score| to open a new risk */
  entryThreshold: number;
  universe: string[];
  intervalSec: number;
};

export const DEFAULT_CHALLENGE_CONFIG: ChallengeConfig = {
  startCash: CHALLENGE_CASH,
  targetEquity: CHALLENGE_TARGET,
  marketDays: CHALLENGE_MARKET_DAYS,
  riskPerTrade: 0.92,
  takeProfit: 0.12,
  stopLoss: 0.06,
  // Low enough that autonomous desk deploys on real sessions
  entryThreshold: 0.08,
  universe: [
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
  ],
  intervalSec: 15,
};

export type ChallengeMeta = {
  active: boolean;
  startedAt: number | null;
  /** Wall-clock end of challenge window (~2 market sessions ≈ 48h wall for weekend-safe demo) */
  deadlineAt: number | null;
  targetEquity: number;
  startCash: number;
  peakEquity: number;
  wins: number;
  losses: number;
  status: "idle" | "running" | "won" | "lost" | "expired";
};

export function createChallengeMeta(
  cfg: ChallengeConfig = DEFAULT_CHALLENGE_CONFIG,
): ChallengeMeta {
  return {
    active: false,
    startedAt: null,
    deadlineAt: null,
    targetEquity: cfg.targetEquity,
    startCash: cfg.startCash,
    peakEquity: cfg.startCash,
    wins: 0,
    losses: 0,
    status: "idle",
  };
}

export function startChallengeMeta(
  cfg: ChallengeConfig = DEFAULT_CHALLENGE_CONFIG,
): ChallengeMeta {
  const now = Date.now();
  // ~2 trading sessions: allow 48h wall so weekend still has a live window
  const deadlineAt = now + cfg.marketDays * 24 * 60 * 60 * 1000;
  return {
    active: true,
    startedAt: now,
    deadlineAt,
    targetEquity: cfg.targetEquity,
    startCash: cfg.startCash,
    peakEquity: cfg.startCash,
    wins: 0,
    losses: 0,
    status: "running",
  };
}

export function progressToTarget(eq: number, target: number, start: number) {
  const span = Math.max(1, target - start);
  return Math.min(1, Math.max(0, (eq - start) / span));
}

export function multipleOfStart(eq: number, start: number) {
  return start > 0 ? eq / start : 0;
}

type Scored = {
  symbol: string;
  last: number;
  history: HistoryPoint[];
  score: number;
  pathSignal: ForecastResult["signal"];
  qmlSignal: "bullish" | "bearish" | "neutral";
  label: string;
  sigma: number;
  pathRet: number;
  qmlRet: number;
  dayRet: number;
  momentum3: number;
  edge: number;
};

function dayReturn(history: HistoryPoint[], last: number): number {
  if (history.length < 2) return 0;
  const prev = history[history.length - 2]!.close;
  if (prev <= 0) return 0;
  return last / prev - 1;
}

function momentumN(history: HistoryPoint[], n: number): number {
  if (history.length < n + 1) return 0;
  const a = history[history.length - 1 - n]!.close;
  const b = history[history.length - 1]!.close;
  if (a <= 0) return 0;
  return b / a - 1;
}

function scoreMarkets(markets: MarketBundle[], seed: number): Scored[] {
  const scored: Scored[] = [];
  for (const m of markets) {
    if (m.history.length < 30 || m.last <= 0) continue;
    const est = estimateParams(m.history);
    const forecast = runQuantumForecast({
      mu: est.mu,
      sigma: est.sigma,
      days: 5,
      paths: 500,
      hbar: 0.28,
      decoherence: 0.35,
      decoherenceMode: "market_noise",
      seed: seed ^ (m.symbol.charCodeAt(0) * 97),
      spot: m.last,
    });
    const qml = runQuantumML(
      m.history.map((h) => h.close),
      8,
      seed + 17,
    );
    const c = consensusSignal(
      forecast.signal,
      forecast.expectedReturnQuantum,
      forecast.confidence,
      qml.signal,
      qml.predictedReturn,
      qml.reliability,
    );
    const dayRet = dayReturn(m.history, m.last);
    const momentum3 = momentumN(m.history, 3);
    // Blend quantum consensus with live momentum — day-trade edge
    const momBias = Math.tanh(dayRet * 8 + momentum3 * 4);
    const edge = c.score * 0.55 + momBias * 0.45;
    scored.push({
      symbol: m.symbol,
      last: m.last,
      history: m.history,
      score: c.score,
      pathSignal: forecast.signal,
      qmlSignal: qml.signal,
      label: c.label,
      sigma: est.sigma,
      pathRet: forecast.expectedReturnQuantum,
      qmlRet: qml.predictedReturn,
      dayRet,
      momentum3,
      edge,
    });
  }
  scored.sort((a, b) => Math.abs(b.edge) - Math.abs(a.edge));
  return scored;
}

function isInverseEtf(symbol: string): boolean {
  return symbol === "SQQQ" || symbol === "SOXS" || symbol === "UVXY";
}

/**
 * Prefer directional vehicles: bull edge → TQQQ/SOXL/TSLA…; bear → SQQQ/SOXS.
 */
function pickVehicle(scored: Scored[], preferBull: boolean): Scored | null {
  if (!scored.length) return null;
  const pool = scored.filter((s) =>
    preferBull ? !isInverseEtf(s.symbol) : isInverseEtf(s.symbol),
  );
  const list = pool.length ? pool : scored;
  // Among preferred, pick strongest aligned edge
  const aligned = list
    .filter((s) => (preferBull ? s.edge > 0 : s.edge < 0))
    .sort((a, b) => Math.abs(b.edge) - Math.abs(a.edge));
  if (aligned[0]) return aligned[0];
  // Fallback: absolute strongest in pool
  return [...list].sort((a, b) => Math.abs(b.edge) - Math.abs(a.edge))[0] ?? null;
}

function decisionBase(
  pick: Scored | null,
  partial: Partial<AgentDecision> & { action: AgentDecision["action"]; reason: string },
): AgentDecision {
  return {
    at: Date.now(),
    symbol: pick?.symbol ?? "—",
    action: partial.action,
    reason: partial.reason,
    pathSignal: pick?.pathSignal ?? "neutral",
    qmlSignal: pick?.qmlSignal ?? "neutral",
    consensus: pick?.label ?? "No edge",
    qty: partial.qty,
    exec: partial.exec,
    skipped: partial.skipped,
    grokNote: partial.grokNote,
  };
}

/**
 * One aggressive challenge tick:
 * 1) Manage open positions (TP / SL / reverse)
 * 2) Deploy cash into highest-edge vehicle (fractional OK)
 */
export function runChallengeTick(opts: {
  account: PaperAccount;
  config: ChallengeConfig;
  markets: MarketBundle[];
  seed: number;
  meta: ChallengeMeta;
}): {
  account: PaperAccount;
  decision: AgentDecision;
  meta: ChallengeMeta;
  decisions: AgentDecision[];
} {
  const { config, markets, seed } = opts;
  let account = opts.account;
  let meta = { ...opts.meta };
  const decisions: AgentDecision[] = [];

  const eq0 = equity(account);
  meta.peakEquity = Math.max(meta.peakEquity, eq0);

  if (meta.deadlineAt && Date.now() > meta.deadlineAt && meta.status === "running") {
    meta = { ...meta, status: eq0 >= meta.targetEquity ? "won" : "expired", active: false };
  }
  if (eq0 >= meta.targetEquity && meta.status === "running") {
    meta = { ...meta, status: "won", active: false };
  }
  if (eq0 < meta.startCash * 0.05 && meta.status === "running") {
    meta = { ...meta, status: "lost", active: false };
  }

  if (!markets.length) {
    return {
      account,
      meta,
      decisions,
      decision: decisionBase(null, {
        action: "hold",
        reason: "No live market data",
        skipped: "empty_universe",
      }),
    };
  }

  const scored = scoreMarkets(markets, seed);
  if (!scored.length) {
    return {
      account,
      meta,
      decisions,
      decision: decisionBase(null, {
        action: "hold",
        reason: "Insufficient history for universe",
        skipped: "no_scores",
      }),
    };
  }

  const marks: Record<string, number> = {};
  for (const m of markets) marks[m.symbol] = m.last;

  // —— Manage open positions first ——
  for (const pos of Object.values(account.positions)) {
    const mark = marks[pos.symbol] ?? pos.last;
    if (mark <= 0) continue;
    const ret = mark / pos.avgCost - 1;
    const row = scored.find((s) => s.symbol === pos.symbol);
    const edge = row?.edge ?? 0;

    let exitWhy: string | null = null;
    if (ret >= config.takeProfit) {
      exitWhy = `Take-profit ${(ret * 100).toFixed(1)}% ≥ ${(config.takeProfit * 100).toFixed(0)}%`;
      meta = { ...meta, wins: meta.wins + 1 };
    } else if (ret <= -config.stopLoss) {
      exitWhy = `Stop-loss ${(ret * 100).toFixed(1)}% ≤ -${(config.stopLoss * 100).toFixed(0)}%`;
      meta = { ...meta, losses: meta.losses + 1 };
    } else if (edge < -config.entryThreshold && ret > -config.stopLoss * 0.5) {
      // Signal flipped hard against us
      exitWhy = `Edge flipped (${edge.toFixed(3)}) — cut before full stop`;
      meta = { ...meta, losses: meta.losses + (ret < 0 ? 1 : 0) };
      if (ret >= 0) meta = { ...meta, wins: meta.wins + 1 };
    }

    if (exitWhy) {
      const sigma = row?.sigma ?? 0.4;
      const result = placeMarketOrder({
        account,
        symbol: pos.symbol,
        side: "sell",
        qty: pos.qty,
        last: mark,
        sigmaAnn: sigma,
        seed: seed ^ pos.symbol.length,
        agent: true,
        note: `Challenge EXIT ${pos.symbol} · ${exitWhy}`,
      });
      if (result.ok) {
        account = result.account;
        const d = decisionBase(row ?? null, {
          action: "sell",
          reason: exitWhy,
          qty: pos.qty,
          exec: result.exec,
        });
        decisions.push(d);
      }
    }
  }

  // Refresh equity after exits
  let eq = equity(account);
  meta.peakEquity = Math.max(meta.peakEquity, eq);

  if (eq >= meta.targetEquity) {
    meta = { ...meta, status: "won", active: false };
    const d =
      decisions[0] ??
      decisionBase(scored[0]!, {
        action: "hold",
        reason: `TARGET HIT · equity ${eq.toFixed(2)} ≥ ${meta.targetEquity}`,
      });
    return { account, meta, decision: d, decisions: decisions.length ? decisions : [d] };
  }

  // Already fully invested and no exit? Hold.
  const cashRatio = account.cash / Math.max(eq, 1e-9);
  if (cashRatio < 0.08 && Object.keys(account.positions).length > 0) {
    const top = scored[0]!;
    const d =
      decisions[0] ??
      decisionBase(top, {
        action: "hold",
        reason: `Deployed · watching ${Object.keys(account.positions).join(",")} · best edge ${top.symbol} ${top.edge.toFixed(3)} (day ${(top.dayRet * 100).toFixed(1)}%)`,
        skipped: "fully_invested",
      });
    return { account, meta, decision: d, decisions: decisions.length ? decisions : [d] };
  }

  // —— Open / add risk ——
  const marketBull = scored
    .filter((s) => !isInverseEtf(s.symbol))
    .reduce((a, s) => a + s.edge, 0);
  const preferBull = marketBull >= 0;
  const pick = pickVehicle(scored, preferBull);

  if (!pick || Math.abs(pick.edge) < config.entryThreshold) {
    const d =
      decisions[0] ??
      decisionBase(pick, {
        action: "hold",
        reason: pick
          ? `Weak edge ${pick.edge.toFixed(3)} on ${pick.symbol} — wait for cleaner setup`
          : "No vehicle",
        skipped: "below_threshold",
      });
    return { account, meta, decision: d, decisions: decisions.length ? decisions : [d] };
  }

  // If we hold something else with weak edge, rotate into pick
  for (const pos of Object.values(account.positions)) {
    if (pos.symbol === pick.symbol) continue;
    const mark = marks[pos.symbol] ?? pos.last;
    const row = scored.find((s) => s.symbol === pos.symbol);
    const result = placeMarketOrder({
      account,
      symbol: pos.symbol,
      side: "sell",
      qty: pos.qty,
      last: mark,
      sigmaAnn: row?.sigma ?? 0.4,
      seed: seed ^ 0xabc,
      agent: true,
      note: `Challenge ROTATE out ${pos.symbol} → into ${pick.symbol}`,
    });
    if (result.ok) {
      account = result.account;
      const ret = mark / pos.avgCost - 1;
      if (ret >= 0) meta = { ...meta, wins: meta.wins + 1 };
      else meta = { ...meta, losses: meta.losses + 1 };
      decisions.push(
        decisionBase(row ?? null, {
          action: "sell",
          reason: `Rotate out of ${pos.symbol} into higher-edge ${pick.symbol}`,
          qty: pos.qty,
          exec: result.exec,
        }),
      );
    }
  }

  eq = equity(account);
  const deployCash = Math.min(account.cash, eq * config.riskPerTrade);
  const qty = normalizeQty(deployCash / pick.last);
  if (qty * pick.last < 0.5) {
    const d =
      decisions[0] ??
      decisionBase(pick, {
        action: "hold",
        reason: "Cash too small to deploy",
        skipped: "no_cash",
      });
    return { account, meta, decision: d, decisions: decisions.length ? decisions : [d] };
  }

  // Skip if already long this name heavily
  const existing = account.positions[pick.symbol];
  if (existing && existing.qty * pick.last > eq * 0.85) {
    const d =
      decisions[0] ??
      decisionBase(pick, {
        action: "hold",
        reason: `Already maxed ${pick.symbol} · edge ${pick.edge.toFixed(3)} · day ${(pick.dayRet * 100).toFixed(1)}%`,
        skipped: "position_max",
      });
    return { account, meta, decision: d, decisions: decisions.length ? decisions : [d] };
  }

  const result = placeMarketOrder({
    account,
    symbol: pick.symbol,
    side: "buy",
    qty,
    last: pick.last,
    sigmaAnn: pick.sigma,
    seed,
    agent: true,
    note: `Challenge BUY ${pick.symbol} · edge ${pick.edge.toFixed(3)} · day ${(pick.dayRet * 100).toFixed(1)}% · ${pick.label}`,
  });

  if (!result.ok) {
    const d =
      decisions[0] ??
      decisionBase(pick, {
        action: "hold",
        reason: result.error,
        skipped: "order_failed",
      });
    return { account, meta, decision: d, decisions: decisions.length ? decisions : [d] };
  }

  account = result.account;
  const buyDecision = decisionBase(pick, {
    action: "buy",
    reason: `Deploy ${(config.riskPerTrade * 100).toFixed(0)}% book into ${pick.symbol}. Edge ${pick.edge.toFixed(3)}, day ${(pick.dayRet * 100).toFixed(1)}%, 3d mom ${(pick.momentum3 * 100).toFixed(1)}%. Path ${(pick.pathRet * 100).toFixed(2)}% · QML ${(pick.qmlRet * 100).toFixed(2)}%. Target ${meta.targetEquity}.`,
    qty,
    exec: result.exec,
  });
  decisions.unshift(buyDecision);

  eq = equity(account);
  meta.peakEquity = Math.max(meta.peakEquity, eq);
  if (eq >= meta.targetEquity) {
    meta = { ...meta, status: "won", active: false };
  }

  return { account, meta, decision: buyDecision, decisions };
}

export function summarizeBoard(scoredPreview: {
  symbol: string;
  edge: number;
  dayRet: number;
  last: number;
}[]) {
  return scoredPreview
    .slice(0, 6)
    .map(
      (s) =>
        `${s.symbol} $${s.last.toFixed(2)} edge ${s.edge >= 0 ? "+" : ""}${s.edge.toFixed(2)} day ${(s.dayRet * 100).toFixed(1)}%`,
    )
    .join(" · ");
}

/** Public scoreboard helper for UI (no orders). */
export function rankUniverse(
  markets: MarketBundle[],
  seed = 1,
): Scored[] {
  return scoreMarkets(markets, seed);
}

export type { Scored as ChallengeScored };
export type { ExecutionReport };
