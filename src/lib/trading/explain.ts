/**
 * Plain-language explanations for people who don't know the stock market.
 * Used across Super Heavy UI — keep jargon out of the first sentence.
 */

import { lookupMeta } from "@/lib/market/instruments";
import type { AgentDecision } from "./agent";
import type { BoardRow } from "./autopilot-types";
import type { Position } from "./paper";

/** One-line what each ticker is, in everyday words */
export const TICKER_PLAIN: Record<string, string> = {
  PLTR: "Palantir — a software company (data tools for businesses & governments)",
  NVDA: "NVIDIA — makes chips used for AI and gaming",
  AMD: "AMD — another major chip company",
  TSLA: "Tesla — electric cars and energy",
  COIN: "Coinbase — a company that runs a crypto exchange",
  MARA: "Marathon Digital — a bitcoin mining company",
  QQQ: "A basket of big tech stocks (you buy many companies at once)",
  TQQQ: "A riskier fund that moves about 3× like big tech (up or down harder)",
  SQQQ: "A fund that rises when big tech falls (bets against the market)",
  SOXL: "A riskier fund tied to chip companies (moves about 3×)",
  SOXS: "A fund that rises when chip stocks fall",
  UVXY: "A fund tied to market fear/volatility — often moves opposite calm markets",
  SPY: "A basket of 500 large U.S. companies",
  AAPL: "Apple — iPhones, Macs, services",
  MSFT: "Microsoft — Windows, Office, cloud (Azure)",
  GOOGL: "Google / Alphabet — search, ads, YouTube, cloud",
  AMZN: "Amazon — shopping and cloud computing",
  META: "Meta — Facebook, Instagram, WhatsApp",
  JPM: "JPMorgan — a large bank",
  XOM: "Exxon — an energy (oil & gas) company",
  IWM: "A basket of smaller U.S. companies",
};

export function plainName(symbol: string): string {
  const s = symbol.toUpperCase();
  return TICKER_PLAIN[s] ?? `${lookupMeta(s).name} (${s})`;
}

export function shortCompany(symbol: string): string {
  const s = symbol.toUpperCase();
  const full = TICKER_PLAIN[s];
  if (full) return full.split("—")[0]!.trim();
  return lookupMeta(s).name;
}

export type Story = {
  headline: string;
  detail: string;
  mood: "up" | "down" | "wait" | "win" | "info";
};

/** What is happening with the whole account right now */
export function accountStory(opts: {
  equity: number;
  cash: number;
  startCash: number;
  target: number;
  positions: Record<string, Position>;
  status: string;
  tickCount: number;
}): Story {
  const { equity, cash, startCash, target, positions, status, tickCount } = opts;
  const posList = Object.values(positions);
  const pnl = equity - startCash;
  const toGo = Math.max(0, target - equity);

  if (status === "won") {
    return {
      headline: "Goal reached!",
      detail: `The practice account grew to ${money(equity)}. Remember: this was pretend money, but the prices were real.`,
      mood: "win",
    };
  }
  if (status === "lost") {
    return {
      headline: "Practice money nearly ran out",
      detail:
        "The robot lost most of the $100 practice cash. It will automatically start again with a fresh $100 to keep learning.",
      mood: "down",
    };
  }
  if (status === "expired") {
    return {
      headline: "Time is up",
      detail: `The 2-day practice window ended with ${money(equity)}. Hitting $1,000 in two days is extremely hard — that's okay.`,
      mood: "info",
    };
  }

  if (posList.length === 0) {
    return {
      headline: tickCount === 0 ? "Getting ready…" : "Holding only cash for now",
      detail:
        tickCount === 0
          ? "The robot is loading real prices from the market. In a few seconds it may buy something automatically."
          : `You have ${money(cash)} sitting as cash (not invested). The robot is waiting for a clearer opportunity before spending it.`,
      mood: "wait",
    };
  }

  const p = posList[0]!;
  const company = shortCompany(p.symbol);
  const posPnl = (p.last - p.avgCost) * p.qty;
  const worth = p.qty * p.last;

  const vsStart =
    Math.abs(pnl) < 0.05
      ? "Overall you’re about even with the starting $100."
      : pnl > 0
        ? `Overall you’re up ${money(pnl)} vs the starting $100.`
        : `Overall you’re down ${money(Math.abs(pnl))} vs the starting $100.`;

  if (pnl >= -0.05) {
    return {
      headline: `You currently “own” a slice of ${company}`,
      detail: `About ${money(worth)} is invested in ${p.symbol}, and ${money(cash)} is still cash. ${vsStart} Still need about ${money(toGo)} more to hit the $1,000 practice goal.`,
      mood: posPnl >= 0 ? "up" : "down",
    };
  }
  return {
    headline: `Invested in ${company} — currently below starting $100`,
    detail: `The investment is worth about ${money(worth)}. Markets move both ways. The robot may sell if it drops too far (stop-loss) or if it gains enough (take-profit). Need ${money(toGo)} more to reach $1,000 practice goal.`,
    mood: "down",
  };
}

/** Translate one robot decision into plain English */
export function explainDecision(d: AgentDecision): Story {
  const company = shortCompany(d.symbol);
  const qty =
    d.qty != null
      ? d.qty >= 1
        ? `${d.qty.toFixed(2)} shares`
        : `${d.qty.toFixed(4)} shares (a fractional piece)`
      : "";

  if (d.action === "buy") {
    const why = sellBuyWhy(d.reason, "buy");
    return {
      headline: `Bought ${company}`,
      detail: `The robot spent practice money to buy ${qty} of ${d.symbol}. If the price goes up later, that slice is worth more; if it goes down, it's worth less.${why}`,
      mood: "up",
    };
  }
  if (d.action === "sell") {
    const why = sellBuyWhy(d.reason, "sell");
    return {
      headline: `Sold ${company}`,
      detail: `The robot sold ${qty || "shares"} of ${d.symbol} back into cash. That locks in a gain or a loss on that piece.${why}`,
      mood: d.reason.toLowerCase().includes("take-profit") ? "up" : "down",
    };
  }

  // hold
  if (d.skipped === "position_max" || d.reason.toLowerCase().includes("maxed")) {
    return {
      headline: `Still holding ${company}`,
      detail: `Almost all practice money is already in ${d.symbol}. The robot is waiting — it will sell if the price rises enough (take profit) or falls enough (cut losses).`,
      mood: "wait",
    };
  }
  if (d.skipped === "below_threshold" || d.reason.toLowerCase().includes("weak")) {
    return {
      headline: "Waiting for a clearer signal",
      detail:
        "None of the companies looked like a strong enough opportunity right now, so the robot did nothing. Doing nothing is a real decision.",
      mood: "wait",
    };
  }
  if (d.skipped === "fully_invested") {
    return {
      headline: "Fully invested — watching",
      detail: `Money is already in the market. The robot is monitoring prices for when to sell or switch.`,
      mood: "wait",
    };
  }
  if (d.reason.toLowerCase().includes("no market")) {
    return {
      headline: "Couldn’t read prices this moment",
      detail: "The live market data feed hiccuped. The robot will try again on the next check.",
      mood: "info",
    };
  }
  return {
    headline: "No change this check",
    detail: trimReason(d.reason) || "The robot looked at the market and decided not to buy or sell yet.",
    mood: "wait",
  };
}

export function explainEdge(row: BoardRow): string {
  const company = shortCompany(row.symbol);
  const day = row.dayRet;
  const dayTxt =
    Math.abs(day) < 0.001
      ? "barely moved today"
      : day > 0
        ? `up about ${(day * 100).toFixed(1)}% today`
        : `down about ${(Math.abs(day) * 100).toFixed(1)}% today`;

  if (row.edge > 0.2) {
    return `${company} looks more attractive to the robot right now (${dayTxt}). Higher “interest score” means more likely to buy.`;
  }
  if (row.edge < -0.2) {
    return `${company} looks less attractive or better for a “bet against” style fund (${dayTxt}).`;
  }
  return `${company} is mixed / unclear (${dayTxt}). The robot often ignores weak scores.`;
}

export function explainActionLabel(action: string): string {
  switch (action) {
    case "buy":
      return "Bought";
    case "sell":
      return "Sold";
    case "hold":
      return "Waited";
    default:
      return action;
  }
}

/** Beginner glossary shown in the app */
export const GLOSSARY: { term: string; meaning: string }[] = [
  {
    term: "Practice money (paper trading)",
    meaning:
      "Fake money used to practice. Prices are real, but you cannot win or lose real cash here.",
  },
  {
    term: "Stock / share",
    meaning:
      "A tiny ownership slice of a company. If the company becomes more valuable, your slice can be worth more.",
  },
  {
    term: "Ticker (like PLTR)",
    meaning: "A short code for a company or fund on the stock market.",
  },
  {
    term: "Buy",
    meaning: "Spend cash to own shares. Cash goes down; you now hold an investment.",
  },
  {
    term: "Sell",
    meaning: "Give up shares to get cash back. Locks in whatever gain or loss happened since you bought.",
  },
  {
    term: "Your total (equity)",
    meaning: "Cash + value of everything you own right now. The main score to watch.",
  },
  {
    term: "Cash",
    meaning: "Money not currently invested — sitting ready to buy something later.",
  },
  {
    term: "Profit / loss",
    meaning:
      "Green usually means up vs what you paid. Red means down. Unrealized = still holding; realized = already sold.",
  },
  {
    term: "Interest score (edge)",
    meaning:
      "How strongly the robot likes (or dislikes) a name right now. Not a guarantee — just a ranking.",
  },
  {
    term: "Take-profit",
    meaning: "Automatic sell after a gain reaches a set amount (here, about +12%).",
  },
  {
    term: "Stop-loss",
    meaning: "Automatic sell after a loss hits a set amount (here, about −6%) to limit damage.",
  },
  {
    term: "Robot / autopilot",
    meaning:
      "Software that checks prices every ~15 seconds and may buy, sell, or wait — without you clicking.",
  },
  {
    term: "Why $100 → $1,000 is hard",
    meaning:
      "That’s 10× in two days. Even pros rarely do this safely. This app shows the attempt with practice money.",
  },
];

function money(n: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(n);
}

function trimReason(r: string): string {
  if (!r) return "";
  if (r.length > 160) return r.slice(0, 157) + "…";
  return r;
}

/** Map technical robot notes to a short plain “why” */
function sellBuyWhy(reason: string, kind: "buy" | "sell"): string {
  const r = reason.toLowerCase();
  if (kind === "sell") {
    if (r.includes("take-profit")) {
      return " Why: it hit the automatic “take profit” (sold after a gain).";
    }
    if (r.includes("stop-loss")) {
      return " Why: it hit the automatic “stop loss” (sold to limit further loss).";
    }
    if (r.includes("rotate") || r.includes("edge flipped")) {
      return " Why: the robot preferred a different idea, so it sold this one.";
    }
    return " Why: its rules said it was time to exit.";
  }
  // buy
  if (r.includes("day") || r.includes("edge") || r.includes("deploy")) {
    return " Why: this name ranked high on its shortlist (recent move + models).";
  }
  return "";
}

export function ledgerPlain(note: string, cashDelta: number): string {
  if (note.toLowerCase().includes("deposit")) {
    return "Started with practice money";
  }
  if (note.toLowerCase().includes("buy")) {
    const m = note.match(/BUY\s+(\w+)/i) || note.match(/Challenge BUY\s+(\w+)/i);
    const sym = m?.[1] ?? "shares";
    return `Bought ${shortCompany(sym)} (spent ${money(Math.abs(cashDelta))})`;
  }
  if (note.toLowerCase().includes("exit") || note.toLowerCase().includes("sell") || note.toLowerCase().includes("rotate")) {
    return `Sold something for cash (${cashDelta >= 0 ? "received" : "adjusted"} ${money(Math.abs(cashDelta))})`;
  }
  return note;
}

export function statusPlain(statusLine: string): string {
  if (!statusLine) return "Checking the market…";
  if (statusLine.toLowerCase().includes("fetching")) {
    return "Looking up live prices…";
  }
  if (statusLine.toLowerCase().includes("buy")) {
    return "Just bought something with practice money.";
  }
  if (statusLine.toLowerCase().includes("sell") || statusLine.toLowerCase().includes("exit")) {
    return "Just sold something back to cash.";
  }
  if (statusLine.toLowerCase().includes("hold") || statusLine.toLowerCase().includes("position_max")) {
    return "Holding the current investment and watching the price.";
  }
  if (statusLine.toLowerCase().includes("target hit") || statusLine.toLowerCase().includes("won")) {
    return "Practice goal reached!";
  }
  if (statusLine.toLowerCase().includes("error")) {
    return "Something went wrong reading the market; will retry.";
  }
  return statusLine;
}
