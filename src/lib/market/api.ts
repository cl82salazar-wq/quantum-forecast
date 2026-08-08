import { createServerFn } from "@tanstack/react-start";
import { fetchLiveHistory, fetchWatchlistQuotes } from "./live";
import { WATCHLIST } from "./instruments";

export const getLiveHistory = createServerFn({ method: "GET" })
  .validator((data: { symbol: string; range?: "3mo" | "6mo" | "1y" | "2y" }) => {
    if (!data?.symbol || typeof data.symbol !== "string") {
      throw new Error("symbol required");
    }
    return {
      symbol: data.symbol.trim().toUpperCase(),
      range: (data.range ?? "1y") as "3mo" | "6mo" | "1y" | "2y",
    };
  })
  .handler(async ({ data }) => {
    return fetchLiveHistory(data.symbol, data.range);
  });

export const getWatchlistQuotes = createServerFn({ method: "GET" })
  .validator((data?: { symbols?: string[] }) => {
    const symbols =
      data?.symbols?.map((s) => s.trim().toUpperCase()).filter(Boolean) ??
      WATCHLIST.map((w) => w.symbol);
    return { symbols: symbols.slice(0, 20) };
  })
  .handler(async ({ data }) => {
    return fetchWatchlistQuotes(data.symbols);
  });
