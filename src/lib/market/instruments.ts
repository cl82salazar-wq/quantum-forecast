export type InstrumentMeta = {
  symbol: string;
  name: string;
  sector: string;
  color: string;
};

/** Curated US liquid names — prices come from live market data */
export const WATCHLIST: InstrumentMeta[] = [
  {
    symbol: "AAPL",
    name: "Apple Inc.",
    sector: "Technology",
    color: "var(--color-chart-1)",
  },
  {
    symbol: "MSFT",
    name: "Microsoft Corp.",
    sector: "Technology",
    color: "var(--color-chart-2)",
  },
  {
    symbol: "NVDA",
    name: "NVIDIA Corp.",
    sector: "Semiconductors",
    color: "var(--color-chart-3)",
  },
  {
    symbol: "GOOGL",
    name: "Alphabet Inc.",
    sector: "Communication",
    color: "var(--color-chart-4)",
  },
  {
    symbol: "AMZN",
    name: "Amazon.com Inc.",
    sector: "Consumer",
    color: "var(--color-chart-5)",
  },
  {
    symbol: "META",
    name: "Meta Platforms",
    sector: "Communication",
    color: "var(--color-chart-1)",
  },
  {
    symbol: "TSLA",
    name: "Tesla Inc.",
    sector: "Consumer",
    color: "var(--color-chart-2)",
  },
  {
    symbol: "JPM",
    name: "JPMorgan Chase",
    sector: "Financials",
    color: "var(--color-chart-3)",
  },
  {
    symbol: "XOM",
    name: "Exxon Mobil",
    sector: "Energy",
    color: "var(--color-chart-4)",
  },
  {
    symbol: "SPY",
    name: "SPDR S&P 500 ETF",
    sector: "Index ETF",
    color: "var(--color-chart-5)",
  },
  {
    symbol: "QQQ",
    name: "Invesco QQQ Trust",
    sector: "Index ETF",
    color: "var(--color-chart-1)",
  },
  {
    symbol: "IWM",
    name: "iShares Russell 2000",
    sector: "Index ETF",
    color: "var(--color-chart-2)",
  },
  {
    symbol: "TQQQ",
    name: "ProShares UltraPro QQQ",
    sector: "3x Bull ETF",
    color: "var(--color-chart-3)",
  },
  {
    symbol: "SQQQ",
    name: "ProShares UltraPro Short QQQ",
    sector: "3x Bear ETF",
    color: "var(--color-chart-4)",
  },
  {
    symbol: "SOXL",
    name: "Direxion Daily Semi Bull 3X",
    sector: "3x Bull ETF",
    color: "var(--color-chart-5)",
  },
  {
    symbol: "SOXS",
    name: "Direxion Daily Semi Bear 3X",
    sector: "3x Bear ETF",
    color: "var(--color-chart-1)",
  },
  {
    symbol: "AMD",
    name: "Advanced Micro Devices",
    sector: "Semiconductors",
    color: "var(--color-chart-2)",
  },
  {
    symbol: "PLTR",
    name: "Palantir Technologies",
    sector: "Software",
    color: "var(--color-chart-3)",
  },
  {
    symbol: "COIN",
    name: "Coinbase Global",
    sector: "Crypto",
    color: "var(--color-chart-4)",
  },
  {
    symbol: "MARA",
    name: "Marathon Digital",
    sector: "Crypto",
    color: "var(--color-chart-5)",
  },
  {
    symbol: "UVXY",
    name: "ProShares Ultra VIX ST Futures",
    sector: "Volatility",
    color: "var(--color-chart-1)",
  },
];

/** High-beta day-trade universe for the $100 → $1k challenge */
export const DAY_TRADE_UNIVERSE = [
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
] as const;

/** @deprecated use WATCHLIST — kept alias for imports */
export const INSTRUMENTS = WATCHLIST;

export type HistoryPoint = {
  day: number;
  date: string;
  close: number;
  volume: number;
  open?: number;
  high?: number;
  low?: number;
};

export function estimateParams(history: HistoryPoint[]): {
  mu: number;
  sigma: number;
} {
  if (history.length < 5) return { mu: 0.08, sigma: 0.2 };
  const rets: number[] = [];
  for (let i = 1; i < history.length; i++) {
    const a = history[i - 1]!.close;
    const b = history[i]!.close;
    if (a > 0 && b > 0) rets.push(Math.log(b / a));
  }
  if (rets.length < 3) return { mu: 0.08, sigma: 0.2 };
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance =
    rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, rets.length - 1);
  const dailyVol = Math.sqrt(Math.max(variance, 0));
  return {
    mu: mean * 252,
    sigma: Math.max(0.05, Math.min(1.5, dailyVol * Math.sqrt(252))),
  };
}

export function lookupMeta(symbol: string): InstrumentMeta {
  const s = symbol.toUpperCase().trim();
  return (
    WATCHLIST.find((w) => w.symbol === s) ?? {
      symbol: s,
      name: s,
      sector: "Custom",
      color: "var(--color-chart-1)",
    }
  );
}
