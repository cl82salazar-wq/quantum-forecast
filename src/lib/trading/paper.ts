/**
 * Paper brokerage — Robinhood-style portfolio primitives without real money.
 */

import {
  executeWithMicrostructure,
  type ExecutionReport,
  type Side,
  type AggregateMicroStats,
  type VenueKind,
} from "./microstructure";

export type Position = {
  symbol: string;
  qty: number;
  avgCost: number;
  /** Mark from last known quote */
  last: number;
};

export type LedgerEntry = {
  id: string;
  type: "fill" | "deposit" | "reset" | "agent";
  symbol?: string;
  side?: Side;
  qty?: number;
  price?: number;
  cashDelta: number;
  note: string;
  exec?: ExecutionReport;
  at: number;
};

export type PaperAccount = {
  cash: number;
  buyingPower: number;
  positions: Record<string, Position>;
  ledger: LedgerEntry[];
  realizedPnl: number;
  /** Sum of PFOF captured by "broker" on this account's flow */
  brokerPfofTotal: number;
  createdAt: number;
};

export const DEFAULT_CASH = 100_000;
/** Grok Super Heavy challenge: $100 → $1,000 in 2 market days */
export const CHALLENGE_CASH = 100;
export const CHALLENGE_TARGET = 1_000;

export function createAccount(cash = DEFAULT_CASH): PaperAccount {
  return {
    cash,
    buyingPower: cash,
    positions: {},
    ledger: [
      {
        id: uid(),
        type: "deposit",
        cashDelta: cash,
        note: `Paper deposit $${cash.toLocaleString(undefined, { maximumFractionDigits: 2 })}`,
        at: Date.now(),
      },
    ],
    realizedPnl: 0,
    brokerPfofTotal: 0,
    createdAt: Date.now(),
  };
}

/** Fractional share qty (4 dp) for small-account day trading */
export function normalizeQty(qty: number): number {
  if (!Number.isFinite(qty) || qty <= 0) return 0;
  return Math.floor(qty * 10_000) / 10_000;
}

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function markPositions(
  account: PaperAccount,
  marks: Record<string, number>,
): PaperAccount {
  const positions = { ...account.positions };
  for (const [sym, pos] of Object.entries(positions)) {
    if (marks[sym] != null) {
      positions[sym] = { ...pos, last: marks[sym]! };
    }
  }
  return { ...account, positions, buyingPower: equity(account) }; // refreshed below
}

export function equity(account: PaperAccount): number {
  let pos = 0;
  for (const p of Object.values(account.positions)) {
    pos += p.qty * (p.last || p.avgCost);
  }
  return account.cash + pos;
}

export function unrealizedPnl(account: PaperAccount): number {
  let u = 0;
  for (const p of Object.values(account.positions)) {
    u += p.qty * ((p.last || p.avgCost) - p.avgCost);
  }
  return u;
}

export type PlaceOrderInput = {
  account: PaperAccount;
  symbol: string;
  side: Side;
  qty: number;
  last: number;
  sigmaAnn: number;
  seed?: number;
  note?: string;
  agent?: boolean;
};

export type PlaceOrderResult =
  | { ok: true; account: PaperAccount; exec: ExecutionReport }
  | { ok: false; error: string };

export function placeMarketOrder(input: PlaceOrderInput): PlaceOrderResult {
  const { symbol, side, last, sigmaAnn } = input;
  const qty = normalizeQty(input.qty);
  if (qty <= 0) return { ok: false, error: "Quantity must be positive" };
  if (last <= 0) return { ok: false, error: "No market price" };
  if (qty * last < 0.5) return { ok: false, error: "Notional too small (< $0.50)" };

  const seed =
    input.seed ??
    (Math.floor(Date.now() / 1000) ^
      Math.floor(last * 100) ^
      (qty * 9973));

  const exec = executeWithMicrostructure({
    symbol,
    side,
    qty,
    last,
    sigmaAnn,
    seed,
    urgency: input.agent ? 0.25 : 0.4,
  });

  let account = { ...input.account };
  const positions = { ...account.positions };
  let cash = account.cash;
  let realized = account.realizedPnl;

  if (side === "buy") {
    const cost = exec.fillPrice * qty;
    if (cost > cash + 1e-6) {
      return { ok: false, error: "Insufficient paper cash" };
    }
    cash -= cost;
    const prev = positions[symbol];
    if (prev) {
      const newQty = prev.qty + qty;
      const avgCost = (prev.avgCost * prev.qty + exec.fillPrice * qty) / newQty;
      positions[symbol] = {
        symbol,
        qty: newQty,
        avgCost,
        last: exec.fillPrice,
      };
    } else {
      positions[symbol] = {
        symbol,
        qty,
        avgCost: exec.fillPrice,
        last: exec.fillPrice,
      };
    }
  } else {
    const prev = positions[symbol];
    if (!prev || prev.qty < qty) {
      return { ok: false, error: "Insufficient shares to sell" };
    }
    const proceeds = exec.fillPrice * qty;
    cash += proceeds;
    realized += (exec.fillPrice - prev.avgCost) * qty;
    const newQty = prev.qty - qty;
    if (newQty === 0) delete positions[symbol];
    else
      positions[symbol] = {
        ...prev,
        qty: newQty,
        last: exec.fillPrice,
      };
  }

  const entry: LedgerEntry = {
    id: uid(),
    type: input.agent ? "agent" : "fill",
    symbol,
    side,
    qty,
    price: exec.fillPrice,
    cashDelta: side === "buy" ? -exec.fillPrice * qty : exec.fillPrice * qty,
    note:
      input.note ??
      `${side.toUpperCase()} ${qty} ${symbol} @ ${exec.fillPrice.toFixed(2)}`,
    exec,
    at: Date.now(),
  };

  account = {
    ...account,
    cash,
    positions,
    realizedPnl: realized,
    brokerPfofTotal: account.brokerPfofTotal + exec.pfofUsd,
    ledger: [entry, ...account.ledger].slice(0, 500),
    buyingPower: cash,
  };
  account.buyingPower = equity(account);

  return { ok: true, account, exec };
}

export function aggregateMicro(
  account: PaperAccount,
): AggregateMicroStats {
  const venueMix: Record<VenueKind, number> = {
    lit_exchange: 0,
    wholesaler: 0,
    dark_pool: 0,
  };
  let trades = 0;
  let totalPfof = 0;
  let totalWholesalerEdge = 0;
  let totalPriceImprovement = 0;
  let totalDarkOpp = 0;
  let slip = 0;

  for (const e of account.ledger) {
    if (!e.exec) continue;
    trades++;
    totalPfof += e.exec.pfofUsd;
    totalWholesalerEdge += e.exec.wholesalerEdgeUsd;
    totalPriceImprovement += e.exec.priceImprovement * (e.exec.qty || 0);
    totalDarkOpp += e.exec.darkOpportunityUsd;
    slip += e.exec.midSlippageBps;
    venueMix[e.exec.route.venue] += 1;
  }

  return {
    trades,
    totalPfof,
    totalWholesalerEdge,
    totalPriceImprovement,
    totalDarkOpp,
    avgMidSlippageBps: trades ? slip / trades : 0,
    venueMix,
  };
}
