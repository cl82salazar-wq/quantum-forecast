/**
 * Market microstructure layer — the entities retail apps rarely surface.
 *
 * Educational models of:
 * - NBBO (National Best Bid/Offer) vs mid vs effective spread
 * - Payment for Order Flow (PFOF) to the broker
 * - Wholesaler / internalization routing (Citadel, Virtu, Jane Street, …)
 * - Dark pool / ATS unlit liquidity path
 * - Price improvement vs "true" mid and adverse selection proxy
 * - Rule 605-style execution quality metrics
 *
 * Why brokers hide this: complexity kills conversion; PFOF is the business
 * model behind "commission-free"; marketing shows price improvement vs NBBO
 * without showing the full unlit book or wholesaler economics.
 */

export type Side = "buy" | "sell";

export type VenueKind = "lit_exchange" | "wholesaler" | "dark_pool";

export type WholesalerId =
  | "citadel"
  | "virtu"
  | "jane_street"
  | "two_sigma"
  | "wolverine";

export const WHOLESALERS: {
  id: WholesalerId;
  name: string;
  shareHint: number; // relative weight for retail flow
}[] = [
  { id: "citadel", name: "Citadel Securities", shareHint: 0.38 },
  { id: "virtu", name: "Virtu Americas", shareHint: 0.28 },
  { id: "jane_street", name: "Jane Street Capital", shareHint: 0.14 },
  { id: "two_sigma", name: "Two Sigma Securities", shareHint: 0.12 },
  { id: "wolverine", name: "Wolverine Securities", shareHint: 0.08 },
];

export type NbboSnapshot = {
  bid: number;
  ask: number;
  mid: number;
  spread: number;
  spreadBps: number;
  /** Synthetic lit depth (shares) */
  bidSize: number;
  askSize: number;
  /** Odd-lot / non-displayed liquidity estimate inside spread (not in NBBO) */
  hiddenInsideMid: number;
  /** Dark pool midpoint interest estimate (shares) */
  darkMidInterest: number;
  asOf: number;
};

export type OrderRoutePlan = {
  venue: VenueKind;
  wholesaler?: WholesalerId;
  wholesalerName?: string;
  darkPoolName?: string;
  /** Probability weights considered by router */
  weights: { lit: number; wholesaler: number; dark: number };
  reason: string;
};

export type ExecutionReport = {
  symbol: string;
  side: Side;
  qty: number;
  /** What the simple app shows as "fill price" */
  fillPrice: number;
  nbbo: NbboSnapshot;
  route: OrderRoutePlan;
  /** Signed: buy improves if fill < ask; sell improves if fill > bid */
  priceImprovement: number;
  priceImprovementBps: number;
  /** Distance from mid (always adverse for taker as positive cost) */
  midSlippage: number;
  midSlippageBps: number;
  /** Effective spread / 2 in $ */
  halfEffectiveSpread: number;
  /** PFOF paid to "broker" for this order (cents → $) */
  pfofUsd: number;
  /** Est. wholesaler edge on the trade */
  wholesalerEdgeUsd: number;
  /** Portion of half-spread captured by investor / broker / MM */
  split: {
    investorPct: number;
    brokerPfofPct: number;
    marketMakerPct: number;
  };
  /** Adverse selection score 0-1 (higher = more likely toxic flow) */
  adverseSelection: number;
  /** Would a sophisticated mid/dark path have been better? */
  darkOpportunityUsd: number;
  /** What a typical retail app shows vs hides */
  shownToUser: string[];
  hiddenFromUser: string[];
  timestamp: number;
};

function mulberry(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Build a synthetic but realistic NBBO from last trade / mid.
 * Spreads scale with inverse price and vol.
 */
export function buildNbbo(
  last: number,
  sigmaAnn: number,
  seed: number,
): NbboSnapshot {
  const rng = mulberry(seed ^ Math.floor(last * 100));
  // Typical retail-name spread: half-penny to a few cents
  const baseSpread =
    last < 20
      ? 0.02 + rng() * 0.03
      : last < 100
        ? 0.01 + rng() * 0.02
        : 0.01 + rng() * 0.015;
  const volBump = Math.min(0.04, sigmaAnn * 0.02);
  const spread = Math.max(0.01, Math.round((baseSpread + volBump) * 100) / 100);
  const midJitter = (rng() - 0.5) * spread * 0.15;
  const mid = last + midJitter;
  const bid = Math.round((mid - spread / 2) * 100) / 100;
  const ask = Math.round((mid + spread / 2) * 100) / 100;
  const trueMid = (bid + ask) / 2;
  return {
    bid,
    ask,
    mid: trueMid,
    spread: ask - bid,
    spreadBps: ((ask - bid) / trueMid) * 10_000,
    bidSize: Math.round(200 + rng() * 1800),
    askSize: Math.round(200 + rng() * 1800),
    hiddenInsideMid: Math.round(50 + rng() * 400),
    darkMidInterest: Math.round(100 + rng() * 2000),
    asOf: Date.now(),
  };
}

function pickWholesaler(rng: () => number): {
  id: WholesalerId;
  name: string;
} {
  const total = WHOLESALERS.reduce((s, w) => s + w.shareHint, 0);
  let u = rng() * total;
  for (const w of WHOLESALERS) {
    u -= w.shareHint;
    if (u <= 0) return { id: w.id, name: w.name };
  }
  const last = WHOLESALERS[WHOLESALERS.length - 1]!;
  return { id: last.id, name: last.name };
}

const DARK_POOLS = [
  "UBS ATS",
  "MS Pool (ATS)",
  "Level ATS",
  "CrossFinder",
  "SIGMA X2",
];

/**
 * Robinhood-style router: ~90%+ wholesaler for marketable retail,
 * small dark / lit residual. Real RH historically routes almost all
 * equity flow to wholesalers in exchange for PFOF.
 */
export function planRoute(
  side: Side,
  qty: number,
  nbbo: NbboSnapshot,
  seed: number,
): OrderRoutePlan {
  const rng = mulberry(seed + qty * 17);
  // Retail marketable → wholesaler dominant
  const wWhole = 0.82 + rng() * 0.1;
  const wDark = 0.05 + rng() * 0.08;
  const wLit = Math.max(0.02, 1 - wWhole - wDark);
  const u = rng();
  if (u < wWhole) {
    const wh = pickWholesaler(rng);
    return {
      venue: "wholesaler",
      wholesaler: wh.id,
      wholesalerName: wh.name,
      weights: { lit: wLit, wholesaler: wWhole, dark: wDark },
      reason:
        "Retail marketable order internalized by wholesaler (PFOF contract). Not sent to lit exchange matching engine.",
    };
  }
  if (u < wWhole + wDark) {
    const name = DARK_POOLS[Math.floor(rng() * DARK_POOLS.length)]!;
    return {
      venue: "dark_pool",
      darkPoolName: name,
      weights: { lit: wLit, wholesaler: wWhole, dark: wDark },
      reason:
        "Unlit ATS midpoint / conditional cross — size and price not fully reflected in public NBBO.",
    };
  }
  return {
    venue: "lit_exchange",
    weights: { lit: wLit, wholesaler: wWhole, dark: wDark },
    reason:
      "Routed to lit exchange (NYSE/Nasdaq/ARCA). Rare for pure retail marketables under PFOF model.",
  };
}

/**
 * Simulate fill economics: price improvement vs NBBO, PFOF, MM edge.
 * Calibrated roughly to industry E/Q studies (investor gets ~1/3 of half-spread,
 * broker PFOF ~10-15%, MM remainder) — illustrative, not a live 605 feed.
 */
export function executeWithMicrostructure(opts: {
  symbol: string;
  side: Side;
  qty: number;
  last: number;
  sigmaAnn: number;
  seed: number;
  /** Optional urgency 0-1 increases adverse selection */
  urgency?: number;
}): ExecutionReport {
  const { symbol, side, qty, last, sigmaAnn, seed } = opts;
  const urgency = opts.urgency ?? 0.35;
  const rng = mulberry(seed ^ (qty * 31) ^ Math.floor(last * 10));
  const nbbo = buildNbbo(last, sigmaAnn, seed);
  const route = planRoute(side, qty, nbbo, seed + 9);

  // Half spread in $
  const half = nbbo.spread / 2;

  // Price improvement fraction of half-spread offered to retail (0.2–0.55)
  let piFrac = 0.25 + rng() * 0.3;
  if (route.venue === "dark_pool") piFrac = 0.45 + rng() * 0.25; // mid-ish
  if (route.venue === "lit_exchange") piFrac = 0.05 + rng() * 0.2;

  // Adverse selection: larger size / higher vol / urgency → worse PI
  const sizeTox = Math.min(1, qty / 500);
  const adverseSelection = Math.min(
    1,
    0.15 + sizeTox * 0.35 + urgency * 0.25 + sigmaAnn * 0.2 + rng() * 0.1,
  );
  piFrac *= 1 - adverseSelection * 0.45;
  piFrac = Math.max(0.02, Math.min(0.7, piFrac));

  let fillPrice: number;
  if (side === "buy") {
    // Improve from ask toward mid
    fillPrice = nbbo.ask - half * piFrac;
    if (route.venue === "dark_pool") {
      fillPrice = nbbo.mid + half * (0.05 + rng() * 0.15);
    }
  } else {
    fillPrice = nbbo.bid + half * piFrac;
    if (route.venue === "dark_pool") {
      fillPrice = nbbo.mid - half * (0.05 + rng() * 0.15);
    }
  }
  fillPrice = Math.round(fillPrice * 100) / 100;

  const priceImprovement =
    side === "buy" ? nbbo.ask - fillPrice : fillPrice - nbbo.bid;
  const priceImprovementBps = (priceImprovement / nbbo.mid) * 10_000;
  const midSlippage =
    side === "buy" ? fillPrice - nbbo.mid : nbbo.mid - fillPrice;
  const midSlippageBps = (midSlippage / nbbo.mid) * 10_000;
  const halfEffectiveSpread = Math.abs(fillPrice - nbbo.mid);

  // PFOF: typically fractions of a penny per share for equities
  // ~0.001–0.0025 $/share illustrative
  const pfofPerShare =
    route.venue === "wholesaler"
      ? 0.0012 + rng() * 0.0015
      : route.venue === "dark_pool"
        ? 0.0003 + rng() * 0.0005
        : 0;
  const pfofUsd = Math.round(pfofPerShare * qty * 10000) / 10000;

  // Wholesaler edge ≈ half spread − PI − PFOF (simplified)
  const grossHalf = half * qty;
  const piUsd = priceImprovement * qty;
  const wholesalerEdgeUsd = Math.max(
    0,
    Math.round((grossHalf - piUsd - pfofUsd) * 10000) / 10000,
  );

  const denom = grossHalf || 1;
  const split = {
    investorPct: Math.min(100, (piUsd / denom) * 100),
    brokerPfofPct: Math.min(100, (pfofUsd / denom) * 100),
    marketMakerPct: Math.min(
      100,
      Math.max(0, 100 - (piUsd / denom) * 100 - (pfofUsd / denom) * 100),
    ),
  };

  // Opportunity cost: if dark mid had been available for full size
  const darkFill = nbbo.mid;
  const darkOpportunityUsd =
    side === "buy"
      ? Math.max(0, (fillPrice - darkFill) * qty)
      : Math.max(0, (darkFill - fillPrice) * qty);

  return {
    symbol,
    side,
    qty,
    fillPrice,
    nbbo,
    route,
    priceImprovement: Math.round(priceImprovement * 10000) / 10000,
    priceImprovementBps: Math.round(priceImprovementBps * 100) / 100,
    midSlippage: Math.round(midSlippage * 10000) / 10000,
    midSlippageBps: Math.round(midSlippageBps * 100) / 100,
    halfEffectiveSpread: Math.round(halfEffectiveSpread * 10000) / 10000,
    pfofUsd,
    wholesalerEdgeUsd,
    split,
    adverseSelection: Math.round(adverseSelection * 1000) / 1000,
    darkOpportunityUsd: Math.round(darkOpportunityUsd * 100) / 100,
    shownToUser: [
      `Filled ${qty} ${symbol} @ $${fillPrice.toFixed(2)}`,
      priceImprovement > 0
        ? `Price improvement $${priceImprovement.toFixed(4)} vs NBBO`
        : "Executed at NBBO",
      "Commission $0.00",
    ],
    hiddenFromUser: [
      `Route: ${route.venue}${route.wholesalerName ? ` → ${route.wholesalerName}` : ""}${route.darkPoolName ? ` → ${route.darkPoolName}` : ""}`,
      `NBBO ${nbbo.bid.toFixed(2)} × ${nbbo.ask.toFixed(2)} (spread ${nbbo.spreadBps.toFixed(1)} bps)`,
      `PFOF to broker ≈ $${pfofUsd.toFixed(4)} (${(pfofPerShare * 100).toFixed(3)}¢/sh)`,
      `Est. wholesaler edge ≈ $${wholesalerEdgeUsd.toFixed(4)}`,
      `Mid slippage ${midSlippageBps.toFixed(2)} bps (cost vs fair mid)`,
      `Hidden inside-spread size est. ${nbbo.hiddenInsideMid} sh (not in NBBO)`,
      `Dark mid interest est. ${nbbo.darkMidInterest} sh`,
      `Adverse selection score ${adverseSelection.toFixed(2)}`,
      `Dark mid opportunity cost ≈ $${darkOpportunityUsd.toFixed(2)}`,
      route.reason,
    ],
    timestamp: Date.now(),
  };
}

export type AggregateMicroStats = {
  trades: number;
  totalPfof: number;
  totalWholesalerEdge: number;
  totalPriceImprovement: number;
  totalDarkOpp: number;
  avgMidSlippageBps: number;
  venueMix: Record<VenueKind, number>;
};
