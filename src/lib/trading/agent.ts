/**
 * Continuous paper-trading agent.
 *
 * Uses local quantum + QML signals (free, always available) to place
 * paper orders. Optional Grok commentary is throttled when XAI_API_KEY
 * is present — never spammed on every tick (spend discipline).
 *
 * This is NOT live brokerage trading. No real orders are ever sent.
 */

import {
  runQuantumForecast,
  consensusSignal,
  type ForecastResult,
} from "@/lib/quantum/engine";
import { runQuantumML } from "@/lib/quantum/qml";
import { estimateParams, type HistoryPoint } from "@/lib/market/instruments";
import {
  placeMarketOrder,
  type PaperAccount,
  equity,
} from "./paper";
import type { ExecutionReport } from "./microstructure";

export type AgentConfig = {
  enabled: boolean;
  /** Seconds between decision ticks */
  intervalSec: number;
  /** Max notional per trade as fraction of equity */
  riskPerTrade: number;
  /** Symbols the agent may trade */
  universe: string[];
  /** Include Grok natural-language rationale (throttled) */
  grokCommentary: boolean;
};

export type AgentDecision = {
  at: number;
  symbol: string;
  action: "buy" | "sell" | "hold";
  reason: string;
  pathSignal: ForecastResult["signal"];
  qmlSignal: "bullish" | "bearish" | "neutral";
  consensus: string;
  qty?: number;
  exec?: ExecutionReport;
  skipped?: string;
  grokNote?: string;
};

export const DEFAULT_AGENT_CONFIG: AgentConfig = {
  enabled: false,
  intervalSec: 45,
  riskPerTrade: 0.08,
  universe: ["AAPL", "MSFT", "NVDA", "SPY", "QQQ", "META", "AMZN", "TSLA"],
  grokCommentary: false,
};

export type MarketBundle = {
  symbol: string;
  last: number;
  history: HistoryPoint[];
};

/**
 * One decision cycle: pick symbol with strongest |consensus score|, size, trade.
 */
export function runAgentTick(opts: {
  account: PaperAccount;
  config: AgentConfig;
  markets: MarketBundle[];
  seed: number;
}): {
  account: PaperAccount;
  decision: AgentDecision;
} {
  const { config, markets, seed } = opts;
  let account = opts.account;

  if (!markets.length) {
    return {
      account,
      decision: {
        at: Date.now(),
        symbol: "—",
        action: "hold",
        reason: "No market data",
        pathSignal: "neutral",
        qmlSignal: "neutral",
        consensus: "No edge",
        skipped: "empty_universe",
      },
    };
  }

  // Score each name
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
  };

  const scored: Scored[] = [];
  for (const m of markets) {
    if (m.history.length < 40 || m.last <= 0) continue;
    const est = estimateParams(m.history);
    const forecast = runQuantumForecast({
      mu: est.mu,
      sigma: est.sigma,
      days: 21,
      paths: 400,
      hbar: 0.35,
      decoherence: 0.4,
      decoherenceMode: "market_noise",
      seed: seed ^ m.symbol.charCodeAt(0),
      spot: m.last,
    });
    const qml = runQuantumML(
      m.history.map((h) => h.close),
      10,
      seed + 3,
    );
    const c = consensusSignal(
      forecast.signal,
      forecast.expectedReturnQuantum,
      forecast.confidence,
      qml.signal,
      qml.predictedReturn,
      qml.reliability,
    );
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
    });
  }

  if (!scored.length) {
    return {
      account,
      decision: {
        at: Date.now(),
        symbol: "—",
        action: "hold",
        reason: "Insufficient history",
        pathSignal: "neutral",
        qmlSignal: "neutral",
        consensus: "No edge",
        skipped: "no_scores",
      },
    };
  }

  // Best absolute conviction
  scored.sort((a, b) => Math.abs(b.score) - Math.abs(a.score));
  const pick = scored[0]!;

  // Thresholds: stay flat unless clear lean
  if (Math.abs(pick.score) < 0.2) {
    return {
      account,
      decision: {
        at: Date.now(),
        symbol: pick.symbol,
        action: "hold",
        reason: `Weak conviction (${pick.score.toFixed(3)}). ${pick.label}`,
        pathSignal: pick.pathSignal,
        qmlSignal: pick.qmlSignal,
        consensus: pick.label,
        skipped: "below_threshold",
      },
    };
  }

  const eq = equity(account);
  const notional = eq * config.riskPerTrade;
  // Fractional shares — critical for $100 books
  let qty = Math.floor((notional / pick.last) * 10_000) / 10_000;

  // Position limits
  const pos = account.positions[pick.symbol];
  const action: "buy" | "sell" =
    pick.score > 0 ? "buy" : "sell";

  if (action === "sell") {
    const held = pos?.qty ?? 0;
    if (held <= 0) {
      // No shorting in basic paper book — flip to hold
      return {
        account,
        decision: {
          at: Date.now(),
          symbol: pick.symbol,
          action: "hold",
          reason: "Bearish signal but no long inventory (no shorting).",
          pathSignal: pick.pathSignal,
          qmlSignal: pick.qmlSignal,
          consensus: pick.label,
          skipped: "no_inventory",
        },
      };
    }
    qty = Math.min(qty, held);
  } else {
    // Cap by cash (fractional)
    const maxByCash = Math.floor((account.cash / pick.last) * 10_000) / 10_000;
    qty = Math.min(qty, maxByCash);
    if (qty * pick.last < 0.5) {
      return {
        account,
        decision: {
          at: Date.now(),
          symbol: pick.symbol,
          action: "hold",
          reason: "Insufficient cash for buy.",
          pathSignal: pick.pathSignal,
          qmlSignal: pick.qmlSignal,
          consensus: pick.label,
          skipped: "no_cash",
        },
      };
    }
  }

  const result = placeMarketOrder({
    account,
    symbol: pick.symbol,
    side: action,
    qty,
    last: pick.last,
    sigmaAnn: pick.sigma,
    seed,
    agent: true,
    note: `Agent ${action.toUpperCase()} · score ${pick.score.toFixed(3)} · ${pick.label}`,
  });

  if (!result.ok) {
    return {
      account,
      decision: {
        at: Date.now(),
        symbol: pick.symbol,
        action: "hold",
        reason: result.error,
        pathSignal: pick.pathSignal,
        qmlSignal: pick.qmlSignal,
        consensus: pick.label,
        skipped: "order_failed",
      },
    };
  }

  return {
    account: result.account,
    decision: {
      at: Date.now(),
      symbol: pick.symbol,
      action,
      reason: `Quantum+QML consensus ${pick.score.toFixed(3)}. Path ret ${ (pick.pathRet * 100).toFixed(2)}%, QML ${(pick.qmlRet * 100).toFixed(2)}%. ${pick.label}`,
      pathSignal: pick.pathSignal,
      qmlSignal: pick.qmlSignal,
      consensus: pick.label,
      qty,
      exec: result.exec,
    },
  };
}
