"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  RefreshCw,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { WATCHLIST, estimateParams } from "@/lib/market/instruments";
import { getLiveHistory, getWatchlistQuotes } from "@/lib/market/api";
import type { LiveQuote } from "@/lib/market/live";
import type { HistoryPoint } from "@/lib/market/instruments";
import {
  equity,
  unrealizedPnl,
  aggregateMicro,
} from "@/lib/trading/paper";
import { useTradingStore } from "@/lib/trading/store";
import { buildNbbo } from "@/lib/trading/microstructure";
import { cn, formatPct, formatUsd } from "@/lib/utils";

export function TradeDesk() {
  const account = useTradingStore((s) => s.account);
  const place = useTradingStore((s) => s.place);
  const resetAccount = useTradingStore((s) => s.resetAccount);
  const lastExec = useTradingStore((s) => s.lastExec);
  const setAccount = useTradingStore((s) => s.setAccount);

  const [symbol, setSymbol] = useState("AAPL");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [qty, setQty] = useState(10);
  const [quotes, setQuotes] = useState<Record<string, LiveQuote>>({});
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [name, setName] = useState("Apple Inc.");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [orderMsg, setOrderMsg] = useState<string | null>(null);

  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
  }, []);


  const load = useCallback(async (sym: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await getLiveHistory({ data: { symbol: sym, range: "6mo" } });
      setHistory(data.history);
      setName(data.name);
      setQuotes((q) => ({ ...q, [data.symbol]: data.quote }));
      // mark position
      const marks: Record<string, number> = { [data.symbol]: data.quote.price };
      const acc = useTradingStore.getState().account;
      const positions = { ...acc.positions };
      if (positions[sym]) {
        positions[sym] = { ...positions[sym]!, last: data.quote.price };
        setAccount({ ...acc, positions });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Load failed");
    } finally {
      setLoading(false);
    }
  }, [setAccount]);

  const loadQuotes = useCallback(async () => {
    try {
      const list = await getWatchlistQuotes({
        data: { symbols: WATCHLIST.map((w) => w.symbol) },
      });
      const map: Record<string, LiveQuote> = {};
      for (const q of list) map[q.symbol] = q;
      setQuotes((prev) => ({ ...prev, ...map }));
      const acc = useTradingStore.getState().account;
      const positions = { ...acc.positions };
      let dirty = false;
      for (const [sym, pos] of Object.entries(positions)) {
        if (map[sym]) {
          positions[sym] = { ...pos, last: map[sym]!.price };
          dirty = true;
        }
      }
      if (dirty) setAccount({ ...acc, positions });
    } catch {
      /* non-fatal */
    }
  }, [setAccount]);

  useEffect(() => {
    void load(symbol);
  }, [symbol, load]);

  useEffect(() => {
    void loadQuotes();
    const id = window.setInterval(() => {
      void load(symbol);
      void loadQuotes();
    }, 60_000);
    return () => window.clearInterval(id);
  }, [symbol, load, loadQuotes]);

  const quote = quotes[symbol];
  const last = quote?.price ?? history[history.length - 1]?.close ?? 0;
  const est = useMemo(() => estimateParams(history), [history]);
  const nbbo = useMemo(
    () => (last > 0 ? buildNbbo(last, est.sigma, Date.now() >> 3) : null),
    [last, est.sigma],
  );

  const eq = equity(account);
  const uPnl = unrealizedPnl(account);
  const micro = aggregateMicro(account);

  const chartData = useMemo(
    () =>
      history.slice(-90).map((h) => ({
        date: h.date.slice(5),
        close: h.close,
      })),
    [history],
  );

  function submit() {
    setOrderMsg(null);
    const res = place({
      symbol,
      side,
      qty,
      last,
      sigmaAnn: est.sigma,
    });
    if (!res.ok) {
      setOrderMsg(res.error);
      return;
    }
    setOrderMsg(
      `Filled ${side.toUpperCase()} ${qty} ${symbol} — see hidden costs below`,
    );
  }

  return (
    <AppShell
      right={
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            void load(symbol);
            void loadQuotes();
          }}
        >
          <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
          <span className="hidden sm:inline">Refresh</span>
        </Button>
      }
    >
      <main className="mx-auto max-w-7xl space-y-4 px-3 py-4 sm:px-6 sm:py-6">
        <div className="rounded-lg border border-quantum/30 bg-quantum/5 px-3 py-3 text-xs text-muted-foreground sm:text-sm leading-relaxed">
          <span className="font-medium text-foreground">Manual practice desk.</span>{" "}
          Prefer the automatic Home robot if you’re new. Here you can buy or sell
          yourself with <span className="text-foreground">pretend money</span> and
          real prices. “Buy” spends cash to own a company; “Sell” turns shares back
          into cash. No real brokerage — you can’t lose real money here.
        </div>

        {/* Portfolio strip — Robinhood-like equity hero */}
        <section className="grid gap-3 sm:grid-cols-4">
          <Card className="sm:col-span-2">
            <CardContent className="p-4 sm:p-5">
              <p className="text-xs text-muted-foreground">Paper equity</p>
              <p className="mt-1 text-3xl font-semibold tabular tracking-tight" suppressHydrationWarning>
                {hydrated ? formatUsd(eq) : "—"}
              </p>
              <p
                className={cn(
                  "mt-1 text-sm tabular",
                  uPnl >= 0 ? "text-success" : "text-danger",
                )}
                suppressHydrationWarning
              >
                {hydrated
                  ? `${uPnl >= 0 ? "+" : ""}${formatUsd(uPnl)} unrealized · realized ${formatUsd(account.realizedPnl)}`
                  : "…"}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Cash</p>
              <p className="mt-1 text-xl font-semibold tabular" suppressHydrationWarning>
                {hydrated ? formatUsd(account.cash) : "—"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Buying power (paper)
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Broker PFOF earned</p>
              <p className="mt-1 text-xl font-semibold tabular text-warning" suppressHydrationWarning>
                {hydrated ? formatUsd(account.brokerPfofTotal, 4) : "—"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Paid by wholesalers — not shown in retail apps
              </p>
            </CardContent>
          </Card>
        </section>

        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <div className="space-y-4 min-w-0">
            <Card>
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-lg">
                      {name}{" "}
                      <span className="text-muted-foreground font-medium">
                        {symbol}
                      </span>
                    </CardTitle>
                    <CardDescription>
                      {quote ? (
                        <span className="flex flex-wrap items-baseline gap-2 text-foreground">
                          <span className="text-2xl font-semibold tabular">
                            {formatUsd(quote.price)}
                          </span>
                          <span
                            className={cn(
                              "text-sm tabular",
                              quote.changePct >= 0
                                ? "text-success"
                                : "text-danger",
                            )}
                          >
                            {formatPct(quote.changePct)}
                          </span>
                        </span>
                      ) : (
                        "Loading live quote…"
                      )}
                    </CardDescription>
                  </div>
                  {nbbo ? (
                    <div className="rounded-lg border border-border bg-surface-elevated px-3 py-2 text-xs">
                      <p className="text-muted-foreground">Synthetic NBBO</p>
                      <p className="font-mono tabular text-foreground">
                        {nbbo.bid.toFixed(2)} × {nbbo.ask.toFixed(2)}
                      </p>
                      <p className="text-muted-foreground">
                        spread {nbbo.spreadBps.toFixed(1)} bps
                      </p>
                    </div>
                  ) : null}
                </div>
              </CardHeader>
              <CardContent className="h-[280px] sm:h-[320px]">
                {error ? (
                  <p className="text-sm text-danger">{error}</p>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData}>
                      <defs>
                        <linearGradient id="tfill" x1="0" y1="0" x2="0" y2="1">
                          <stop
                            offset="0%"
                            stopColor="var(--color-quantum)"
                            stopOpacity={0.3}
                          />
                          <stop
                            offset="100%"
                            stopColor="var(--color-quantum)"
                            stopOpacity={0}
                          />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        stroke="var(--color-border)"
                        strokeDasharray="3 3"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="date"
                        tick={{
                          fill: "var(--color-muted-foreground)",
                          fontSize: 10,
                        }}
                        tickLine={false}
                        axisLine={false}
                        minTickGap={24}
                      />
                      <YAxis
                        domain={["auto", "auto"]}
                        width={52}
                        tick={{
                          fill: "var(--color-muted-foreground)",
                          fontSize: 11,
                        }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          background: "var(--color-surface-elevated)",
                          border: "1px solid var(--color-border)",
                          borderRadius: 8,
                          fontSize: 12,
                        }}
                        formatter={(v: number) => [formatUsd(v), "Close"]}
                      />
                      <Area
                        type="monotone"
                        dataKey="close"
                        stroke="var(--color-quantum)"
                        fill="url(#tfill)"
                        strokeWidth={2}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            {/* Positions */}
            <Card>
              <CardHeader>
                <CardTitle>Positions</CardTitle>
                <CardDescription>Paper holdings marked to live</CardDescription>
              </CardHeader>
              <CardContent>
                {!hydrated ? (
                  <p className="text-sm text-muted-foreground">Loading book…</p>
                ) : Object.keys(account.positions).length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No positions — place a buy order to start.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {Object.values(account.positions).map((p) => {
                      const pnl = (p.last - p.avgCost) * p.qty;
                      return (
                        <button
                          key={p.symbol}
                          type="button"
                          onClick={() => setSymbol(p.symbol)}
                          className="flex w-full items-center justify-between rounded-lg border border-border px-3 py-2.5 text-left hover:bg-surface-elevated/50"
                        >
                          <div>
                            <p className="text-sm font-medium">{p.symbol}</p>
                            <p className="text-xs text-muted-foreground">
                              {p.qty.toFixed(4)} sh · avg {formatUsd(p.avgCost)}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-sm tabular">
                              {formatUsd(p.last * p.qty)}
                            </p>
                            <p
                              className={cn(
                                "text-xs tabular",
                                pnl >= 0 ? "text-success" : "text-danger",
                              )}
                            >
                              {formatUsd(pnl)}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Last execution transparency */}
            {lastExec ? (
              <Card className="border-warning/30">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <AlertTriangle className="h-4 w-4 text-warning" />
                    What your fill actually did
                  </CardTitle>
                  <CardDescription>
                    Simple apps show the left column. The right is usually
                    buried or absent.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <p className="mb-2 text-xs font-medium text-success">
                      Shown to user
                    </p>
                    <ul className="space-y-1.5 text-sm">
                      {lastExec.shownToUser.map((line) => (
                        <li
                          key={line}
                          className="rounded-md border border-border bg-surface-elevated/40 px-2.5 py-1.5"
                        >
                          {line}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="mb-2 text-xs font-medium text-warning">
                      Hidden from public UI
                    </p>
                    <ul className="space-y-1.5 text-xs text-muted-foreground">
                      {lastExec.hiddenFromUser.map((line) => (
                        <li
                          key={line}
                          className="rounded-md border border-warning/20 bg-warning/5 px-2.5 py-1.5 text-foreground/90"
                        >
                          {line}
                        </li>
                      ))}
                    </ul>
                  </div>
                </CardContent>
              </Card>
            ) : null}
          </div>

          <aside className="space-y-4">
            {/* Order ticket */}
            <Card>
              <CardHeader>
                <CardTitle>Order</CardTitle>
                <CardDescription>Market · paper · $0 commission</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
                  <button
                    type="button"
                    onClick={() => setSide("buy")}
                    className={cn(
                      "rounded-md py-2 text-sm font-medium",
                      side === "buy"
                        ? "bg-success/20 text-success"
                        : "text-muted-foreground",
                    )}
                  >
                    Buy
                  </button>
                  <button
                    type="button"
                    onClick={() => setSide("sell")}
                    className={cn(
                      "rounded-md py-2 text-sm font-medium",
                      side === "sell"
                        ? "bg-danger/20 text-danger"
                        : "text-muted-foreground",
                    )}
                  >
                    Sell
                  </button>
                </div>

                <div className="space-y-2">
                  <Label>Symbol</Label>
                  <select
                    value={symbol}
                    onChange={(e) => setSymbol(e.target.value)}
                    className="h-10 w-full rounded-md border border-border bg-bg px-3 text-sm"
                  >
                    {WATCHLIST.map((w) => (
                      <option key={w.symbol} value={w.symbol}>
                        {w.symbol} — {w.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <Label>Shares (fractional OK)</Label>
                  <input
                    type="number"
                    min={0.0001}
                    step={0.0001}
                    value={qty}
                    onChange={(e) =>
                      setQty(Math.max(0.0001, Number(e.target.value) || 0.0001))
                    }
                    className="h-10 w-full rounded-md border border-border bg-bg px-3 text-sm tabular"
                  />
                  <p className="text-xs text-muted-foreground">
                    Est. notional{" "}
                    {last ? formatUsd(last * qty) : "—"}
                  </p>
                </div>

                <Button
                  className="w-full"
                  onClick={submit}
                  disabled={!last || loading}
                >
                  {side === "buy" ? (
                    <ArrowUpRight className="h-4 w-4" />
                  ) : (
                    <ArrowDownRight className="h-4 w-4" />
                  )}
                  {side === "buy" ? "Buy" : "Sell"} {symbol}
                </Button>
                {orderMsg ? (
                  <p className="text-xs text-muted-foreground">{orderMsg}</p>
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Watchlist</CardTitle>
              </CardHeader>
              <CardContent className="max-h-64 space-y-1 overflow-y-auto">
                {WATCHLIST.map((w) => {
                  const q = quotes[w.symbol];
                  return (
                    <button
                      key={w.symbol}
                      type="button"
                      onClick={() => setSymbol(w.symbol)}
                      className={cn(
                        "flex w-full items-center justify-between rounded-md px-2 py-2 text-left text-sm",
                        symbol === w.symbol
                          ? "bg-surface-elevated"
                          : "hover:bg-muted/60",
                      )}
                    >
                      <span className="font-medium">{w.symbol}</span>
                      <span className="tabular text-muted-foreground">
                        {q ? formatUsd(q.price) : "…"}
                      </span>
                    </button>
                  );
                })}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Session micro stats</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-muted-foreground">
                <p>
                  Fills{" "}
                  <span className="text-foreground tabular">{micro.trades}</span>
                </p>
                <p>
                  Total PFOF{" "}
                  <span className="text-foreground tabular">
                    {formatUsd(micro.totalPfof, 4)}
                  </span>
                </p>
                <p>
                  Wholesaler edge est.{" "}
                  <span className="text-foreground tabular">
                    {formatUsd(micro.totalWholesalerEdge, 4)}
                  </span>
                </p>
                <p>
                  Dark opp. cost{" "}
                  <span className="text-foreground tabular">
                    {formatUsd(micro.totalDarkOpp)}
                  </span>
                </p>
                <p>
                  Avg mid slip{" "}
                  <span className="text-foreground tabular">
                    {micro.avgMidSlippageBps.toFixed(2)} bps
                  </span>
                </p>
                <div className="flex flex-wrap gap-1 pt-1">
                  <Badge variant="muted">
                    Whole {micro.venueMix.wholesaler}
                  </Badge>
                  <Badge variant="muted">Dark {micro.venueMix.dark_pool}</Badge>
                  <Badge variant="muted">
                    Lit {micro.venueMix.lit_exchange}
                  </Badge>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2 w-full"
                  onClick={() => {
                    if (
                      window.confirm(
                        "Reset paper account to $100,000 and clear history?",
                      )
                    )
                      resetAccount();
                  }}
                >
                  Reset paper ($100k)
                </Button>
                <Button
                  variant="default"
                  size="sm"
                  className="mt-2 w-full"
                  onClick={() => {
                    if (
                      window.confirm(
                        "Start Super Heavy challenge? Paper book resets to $100.",
                      )
                    ) {
                      useTradingStore.getState().startChallenge();
                      window.location.href = "/challenge";
                    }
                  }}
                >
                  Super Heavy $100 challenge
                </Button>
              </CardContent>
            </Card>
          </aside>
        </div>

        {/* Recent ledger */}
        <Card>
          <CardHeader>
            <CardTitle>Activity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {!hydrated ? (
              <p className="text-sm text-muted-foreground">Loading activity…</p>
            ) : null}
            {hydrated && account.ledger.slice(0, 12).map((e) => (
              <div
                key={e.id}
                className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 py-2 text-sm last:border-0"
              >
                <div>
                  <p className="font-medium">{e.note}</p>
                  <p className="text-xs text-muted-foreground" suppressHydrationWarning>
                    {hydrated ? new Date(e.at).toLocaleString() : "—"}
                    {e.exec
                      ? ` · ${e.exec.route.venue}${e.exec.route.wholesalerName ? ` / ${e.exec.route.wholesalerName}` : ""}`
                      : ""}
                  </p>
                </div>
                <p
                  className={cn(
                    "tabular text-sm",
                    e.cashDelta >= 0 ? "text-success" : "text-danger",
                  )}
                >
                  {e.cashDelta >= 0 ? "+" : ""}
                  {formatUsd(e.cashDelta)}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      </main>
    </AppShell>
  );
}
