/**
 * Live equity data via Yahoo Finance public chart API (server-side only).
 * Requires User-Agent; short TTL cache to respect rate limits.
 */

import type { HistoryPoint } from "./instruments";

export type LiveQuote = {
  symbol: string;
  name: string;
  currency: string;
  exchange: string;
  price: number;
  previousClose: number;
  change: number;
  changePct: number;
  dayHigh: number;
  dayLow: number;
  volume: number;
  fiftyTwoWeekHigh: number;
  fiftyTwoWeekLow: number;
  marketState: string;
  regularMarketTime: number;
  fetchedAt: number;
};

export type LiveHistoryResult = {
  symbol: string;
  name: string;
  currency: string;
  quote: LiveQuote;
  history: HistoryPoint[];
  source: "yahoo";
  fetchedAt: number;
};

type CacheEntry<T> = { expires: number; value: T };

const quoteCache = new Map<string, CacheEntry<LiveQuote>>();
const historyCache = new Map<string, CacheEntry<LiveHistoryResult>>();

const QUOTE_TTL_MS = 30_000;
const HISTORY_TTL_MS = 120_000;

function cacheGet<T>(map: Map<string, CacheEntry<T>>, key: string): T | null {
  const e = map.get(key);
  if (!e) return null;
  if (Date.now() > e.expires) {
    map.delete(key);
    return null;
  }
  return e.value;
}

function cacheSet<T>(
  map: Map<string, CacheEntry<T>>,
  key: string,
  value: T,
  ttl: number,
) {
  map.set(key, { value, expires: Date.now() + ttl });
}

function yahooHeaders(): HeadersInit {
  return {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
    Accept: "application/json,text/plain,*/*",
    "Accept-Language": "en-US,en;q=0.9",
  };
}

function normalizeSymbol(symbol: string): string {
  return symbol.trim().toUpperCase().replace(/[^A-Z0-9.^-]/g, "");
}

type YahooChartResult = {
  meta?: {
    currency?: string;
    symbol?: string;
    exchangeName?: string;
    regularMarketPrice?: number;
    previousClose?: number;
    chartPreviousClose?: number;
    regularMarketDayHigh?: number;
    regularMarketDayLow?: number;
    regularMarketVolume?: number;
    fiftyTwoWeekHigh?: number;
    fiftyTwoWeekLow?: number;
    regularMarketTime?: number;
    longName?: string;
    shortName?: string;
    instrumentType?: string;
    marketState?: string;
  };
  timestamp?: number[];
  indicators?: {
    quote?: Array<{
      close?: Array<number | null>;
      open?: Array<number | null>;
      high?: Array<number | null>;
      low?: Array<number | null>;
      volume?: Array<number | null>;
    }>;
    adjclose?: Array<{ adjclose?: Array<number | null> }>;
  };
};

async function fetchYahooChart(
  symbol: string,
  range: string,
  interval: string,
): Promise<YahooChartResult> {
  const sym = encodeURIComponent(symbol);
  const urls = [
    `https://query1.finance.yahoo.com/v8/finance/chart/${sym}?range=${range}&interval=${interval}&includePrePost=false&events=div%7Csplit`,
    `https://query2.finance.yahoo.com/v8/finance/chart/${sym}?range=${range}&interval=${interval}&includePrePost=false&events=div%7Csplit`,
  ];

  let lastErr: Error | null = null;
  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: yahooHeaders(),
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) {
        lastErr = new Error(`Yahoo HTTP ${res.status} for ${symbol}`);
        continue;
      }
      const json = (await res.json()) as {
        chart?: { result?: YahooChartResult[]; error?: { description?: string } };
      };
      if (json.chart?.error) {
        lastErr = new Error(
          json.chart.error.description ?? `Yahoo error for ${symbol}`,
        );
        continue;
      }
      const result = json.chart?.result?.[0];
      if (!result?.meta) {
        lastErr = new Error(`No data for symbol ${symbol}`);
        continue;
      }
      return result;
    } catch (e) {
      lastErr = e instanceof Error ? e : new Error(String(e));
    }
  }
  throw lastErr ?? new Error(`Failed to fetch ${symbol}`);
}

function metaToQuote(symbol: string, meta: YahooChartResult["meta"]): LiveQuote {
  const price = meta?.regularMarketPrice ?? 0;
  const prev =
    meta?.previousClose ?? meta?.chartPreviousClose ?? price;
  const change = price - prev;
  const changePct = prev !== 0 ? change / prev : 0;
  return {
    symbol: meta?.symbol ?? symbol,
    name: meta?.longName ?? meta?.shortName ?? symbol,
    currency: meta?.currency ?? "USD",
    exchange: meta?.exchangeName ?? "",
    price,
    previousClose: prev,
    change,
    changePct,
    dayHigh: meta?.regularMarketDayHigh ?? price,
    dayLow: meta?.regularMarketDayLow ?? price,
    volume: meta?.regularMarketVolume ?? 0,
    fiftyTwoWeekHigh: meta?.fiftyTwoWeekHigh ?? price,
    fiftyTwoWeekLow: meta?.fiftyTwoWeekLow ?? price,
    marketState: meta?.marketState ?? "UNKNOWN",
    regularMarketTime: meta?.regularMarketTime ?? Math.floor(Date.now() / 1000),
    fetchedAt: Date.now(),
  };
}

export async function fetchLiveHistory(
  rawSymbol: string,
  range: "3mo" | "6mo" | "1y" | "2y" = "1y",
): Promise<LiveHistoryResult> {
  const symbol = normalizeSymbol(rawSymbol);
  if (!symbol) throw new Error("Symbol required");

  const cacheKey = `${symbol}:${range}`;
  const cached = cacheGet(historyCache, cacheKey);
  if (cached) return cached;

  const chart = await fetchYahooChart(symbol, range, "1d");
  const quote = metaToQuote(symbol, chart.meta);
  const timestamps = chart.timestamp ?? [];
  const q = chart.indicators?.quote?.[0];
  const closes = q?.close ?? [];
  const opens = q?.open ?? [];
  const highs = q?.high ?? [];
  const lows = q?.low ?? [];
  const volumes = q?.volume ?? [];

  const history: HistoryPoint[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const c = closes[i];
    if (c == null || !Number.isFinite(c) || c <= 0) continue;
    const ts = timestamps[i]!;
    const d = new Date(ts * 1000);
    history.push({
      day: history.length,
      date: d.toISOString().slice(0, 10),
      close: Math.round(c * 100) / 100,
      open: opens[i] ?? undefined,
      high: highs[i] ?? undefined,
      low: lows[i] ?? undefined,
      volume: volumes[i] ?? 0,
    });
  }

  if (history.length < 10) {
    throw new Error(`Insufficient history for ${symbol}`);
  }

  const last = history[history.length - 1]!;
  if (quote.price > 0) {
    last.close = Math.round(quote.price * 100) / 100;
  }

  const result: LiveHistoryResult = {
    symbol: quote.symbol,
    name: quote.name,
    currency: quote.currency,
    quote,
    history,
    source: "yahoo",
    fetchedAt: Date.now(),
  };
  cacheSet(historyCache, cacheKey, result, HISTORY_TTL_MS);
  cacheSet(quoteCache, symbol, quote, QUOTE_TTL_MS);
  return result;
}

export async function fetchLiveQuote(rawSymbol: string): Promise<LiveQuote> {
  const symbol = normalizeSymbol(rawSymbol);
  const cached = cacheGet(quoteCache, symbol);
  if (cached) return cached;

  const chart = await fetchYahooChart(symbol, "5d", "1d");
  const quote = metaToQuote(symbol, chart.meta);
  cacheSet(quoteCache, symbol, quote, QUOTE_TTL_MS);
  return quote;
}

export async function fetchWatchlistQuotes(
  symbols: string[],
): Promise<LiveQuote[]> {
  const out: LiveQuote[] = [];
  for (let i = 0; i < symbols.length; i++) {
    try {
      out.push(await fetchLiveQuote(symbols[i]!));
    } catch {
      // skip failed symbol
    }
    if (i < symbols.length - 1) {
      await new Promise((r) => setTimeout(r, 80));
    }
  }
  return out;
}
