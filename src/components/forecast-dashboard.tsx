"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Bar,
  ReferenceLine,
  Legend,
} from "recharts";
import {
  Atom,
  Activity,
  Waves,
  Info,
  Play,
  RefreshCw,
  TrendingUp,
  TrendingDown,
  Minus,
  ShieldAlert,
  BrainCircuit,
  Sparkles,
  AlertTriangle,
  X,
  Radio,
  Search,
} from "lucide-react";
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
import { Slider } from "@/components/ui/slider";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  WATCHLIST,
  estimateParams,
  lookupMeta,
  type HistoryPoint,
} from "@/lib/market/instruments";
import { getLiveHistory, getWatchlistQuotes } from "@/lib/market/api";
import type { LiveHistoryResult, LiveQuote } from "@/lib/market/live";
import {
  runQuantumForecast,
  samplePathsForChart,
  consensusSignal,
  type ForecastResult,
} from "@/lib/quantum/engine";
import {
  DECOHERENCE_MODES,
  type DecoherenceMode,
} from "@/lib/quantum/decoherence";
import { runQuantumML } from "@/lib/quantum/qml";
import { cn, formatPct, formatUsd } from "@/lib/utils";
import { AppShell } from "@/components/app-shell";

const REFRESH_MS = 60_000;

function Metric({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "up" | "down" | "neutral";
}) {
  return (
    <div className="rounded-lg border border-border bg-surface-elevated/60 p-3">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 text-lg font-semibold tabular tracking-tight",
          tone === "up" && "text-success",
          tone === "down" && "text-danger",
        )}
      >
        {value}
      </p>
      {hint ? (
        <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

function SignalBadge({ signal }: { signal: ForecastResult["signal"] }) {
  if (signal === "bullish")
    return (
      <Badge variant="success" className="gap-1">
        <TrendingUp className="h-3 w-3" /> Bullish bias
      </Badge>
    );
  if (signal === "bearish")
    return (
      <Badge variant="danger" className="gap-1">
        <TrendingDown className="h-3 w-3" /> Bearish bias
      </Badge>
    );
  return (
    <Badge variant="muted" className="gap-1">
      <Minus className="h-3 w-3" /> Neutral
    </Badge>
  );
}

function DisclaimerBanner({
  collapsed,
  onToggle,
}: {
  collapsed: boolean;
  onToggle: () => void;
}) {
  if (collapsed) {
    return (
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-center gap-2 border-b border-warning/30 bg-warning/10 px-3 py-2 text-left text-xs text-foreground transition-colors hover:bg-warning/15"
      >
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" />
        <span className="font-medium">Risk disclaimer (tap to expand)</span>
      </button>
    );
  }
  return (
    <div
      role="note"
      className="border-b border-warning/40 bg-warning/10 px-4 py-3 sm:px-6"
    >
      <div className="mx-auto flex max-w-7xl gap-3">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
        <div className="min-w-0 flex-1 space-y-1 text-xs leading-relaxed text-foreground/90 sm:text-sm">
          <p className="font-semibold tracking-tight">
            Important disclaimer — not financial, investment, or trading advice
          </p>
          <p className="text-muted-foreground">
            Live market data is delayed/indicative via public market feeds and
            may be incomplete. Quantum models (path integral, decoherence, QML)
            are educational simulations —{" "}
            <span className="text-foreground">not</span> forecasts you should
            trade on. They ignore liquidity, fees, borrow, and regime breaks.
            You can lose money. Consult a licensed advisor before any real
            decision.
          </p>
        </div>
        <button
          type="button"
          onClick={onToggle}
          className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-surface-elevated hover:text-foreground"
          aria-label="Collapse disclaimer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export function ForecastDashboard() {
  const [symbol, setSymbol] = useState(WATCHLIST[0]!.symbol);
  const [customInput, setCustomInput] = useState("");
  const [days, setDays] = useState(63);
  const [paths, setPaths] = useState(600);
  const [hbar, setHbar] = useState(0.35);
  const [decoherence, setDecoherence] = useState(0.35);
  const [decoherenceMode, setDecoherenceMode] =
    useState<DecoherenceMode>("market_noise");
  const [seed, setSeed] = useState(1001);
  const [pending, startTransition] = useTransition();
  const [runKey, setRunKey] = useState(0);
  const [disclaimerCollapsed, setDisclaimerCollapsed] = useState(false);

  const [live, setLive] = useState<LiveHistoryResult | null>(null);
  const [watchQuotes, setWatchQuotes] = useState<Record<string, LiveQuote>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefresh, setLastRefresh] = useState<number | null>(null);

  const meta = useMemo(() => lookupMeta(symbol), [symbol]);

  const loadSymbol = useCallback(
    async (sym: string, opts?: { quiet?: boolean }) => {
      if (!opts?.quiet) setLoading(true);
      else setRefreshing(true);
      setLoadError(null);
      try {
        const data = await getLiveHistory({
          data: { symbol: sym, range: "1y" },
        });
        setLive(data);
        setLastRefresh(Date.now());
        setWatchQuotes((prev) => ({ ...prev, [data.symbol]: data.quote }));
      } catch (e) {
        setLoadError(
          e instanceof Error ? e.message : `Failed to load ${sym}`,
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [],
  );

  const loadWatchlist = useCallback(async () => {
    try {
      const quotes = await getWatchlistQuotes({
        data: { symbols: WATCHLIST.map((w) => w.symbol) },
      });
      const map: Record<string, LiveQuote> = {};
      for (const q of quotes) map[q.symbol] = q;
      setWatchQuotes((prev) => ({ ...prev, ...map }));
    } catch {
      // non-fatal — main series still works
    }
  }, []);

  useEffect(() => {
    void loadSymbol(symbol);
  }, [symbol, loadSymbol]);

  useEffect(() => {
    void loadWatchlist();
  }, [loadWatchlist]);

  // Auto-refresh live prices
  useEffect(() => {
    const id = window.setInterval(() => {
      void loadSymbol(symbol, { quiet: true });
      void loadWatchlist();
    }, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [symbol, loadSymbol, loadWatchlist]);

  const history: HistoryPoint[] = live?.history ?? [];
  const spot = live?.quote.price ?? history[history.length - 1]?.close ?? 0;
  const displayName = live?.name || meta.name;

  const estimated = useMemo(() => estimateParams(history), [history]);

  const forecast = useMemo(() => {
    void runKey;
    if (history.length < 10 || spot <= 0) return null;
    return runQuantumForecast({
      mu: estimated.mu,
      sigma: estimated.sigma,
      days,
      paths,
      hbar,
      decoherence,
      decoherenceMode,
      seed,
      spot,
    });
  }, [
    estimated.mu,
    estimated.sigma,
    days,
    paths,
    hbar,
    decoherence,
    decoherenceMode,
    seed,
    spot,
    history.length,
    runKey,
  ]);

  const qml = useMemo(() => {
    void runKey;
    if (history.length < 40) return null;
    return runQuantumML(
      history.map((h) => h.close),
      Math.min(days, 21),
      seed,
    );
  }, [history, days, seed, runKey]);

  const consensus = useMemo(() => {
    if (!forecast || !qml) return null;
    return consensusSignal(
      forecast.signal,
      forecast.expectedReturnQuantum,
      forecast.confidence,
      qml.signal,
      qml.predictedReturn,
      qml.reliability,
    );
  }, [forecast, qml]);

  const chartPaths = useMemo(
    () => (forecast ? samplePathsForChart(forecast.paths, 24) : []),
    [forecast],
  );

  const pathChartData = useMemo(() => {
    if (!forecast) return [];
    const len = days + 1;
    const rows: Record<string, number>[] = [];
    for (let t = 0; t < len; t++) {
      const row: Record<string, number> = { t };
      chartPaths.forEach((series, idx) => {
        row[`p${idx}`] = series[t]?.price ?? 0;
      });
      const mu = estimated.mu;
      const sigma = estimated.sigma;
      const dt = 1 / 252;
      row.mean = spot * Math.exp((mu - 0.5 * sigma * sigma) * dt * t);
      rows.push(row);
    }
    return rows;
  }, [chartPaths, days, estimated.mu, estimated.sigma, spot, forecast]);

  const densityData = useMemo(
    () =>
      forecast?.density.map((d) => ({
        price: Math.round(d.price * 100) / 100,
        Classical: d.classical * 100,
        "Decohered quantum": d.quantum * 100,
        "Pure quantum": d.pureQuantum * 100,
      })) ?? [],
    [forecast],
  );

  const waveData = useMemo(
    () =>
      forecast?.wavePacket.map((w) => ({
        price: Math.round(Math.exp(w.logPrice) * 100) / 100,
        amplitude: w.amplitude,
      })) ?? [],
    [forecast],
  );

  const historyData = useMemo(
    () =>
      history.slice(-180).map((h) => ({
        date: h.date.slice(5),
        close: h.close,
      })),
    [history],
  );

  const decoTimeline = useMemo(
    () =>
      forecast?.decoherenceTimeline.map((p) => ({
        t: Math.round(p.t * 100),
        Purity: p.purity,
        Coherence: p.coherence,
        "Classical weight": p.classicalWeight,
      })) ?? [],
    [forecast],
  );

  const featureChart = useMemo(
    () =>
      qml?.featureNames.map((name, i) => ({
        name,
        weight: Math.round((qml.featureWeights[i] ?? 0) * 1000) / 10,
        bloch: Math.round((qml.bloch[i]?.expectation ?? 0) * 100) / 100,
      })) ?? [],
    [qml],
  );

  function rerun() {
    startTransition(() => {
      setSeed((s) => s + 1);
      setRunKey((k) => k + 1);
    });
  }

  function applyCustomSymbol(e: React.FormEvent) {
    e.preventDefault();
    const s = customInput.trim().toUpperCase();
    if (!s) return;
    setSymbol(s);
    setCustomInput("");
  }

  const quote = live?.quote;
  const changeTone =
    (quote?.changePct ?? 0) > 0
      ? "up"
      : (quote?.changePct ?? 0) < 0
        ? "down"
        : "neutral";

  const retTone =
    (forecast?.expectedReturnQuantum ?? 0) > 0.005
      ? "up"
      : (forecast?.expectedReturnQuantum ?? 0) < -0.005
        ? "down"
        : "neutral";

  return (
    <AppShell
      right={
        <>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              void loadSymbol(symbol, { quiet: true });
              void loadWatchlist();
            }}
            disabled={refreshing || loading}
            className="hidden sm:inline-flex"
          >
            <RefreshCw
              className={cn("h-4 w-4", refreshing && "animate-spin")}
            />
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={rerun}
            disabled={pending || !forecast}
            className="hidden sm:inline-flex"
          >
            {pending ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            Run
          </Button>
        </>
      }
    >
      <DisclaimerBanner
        collapsed={disclaimerCollapsed}
        onToggle={() => setDisclaimerCollapsed((c) => !c)}
      />
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {loadError ? (
          <div className="flex items-start gap-3 rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
            <div>
              <p className="font-medium text-foreground">Market data error</p>
              <p className="text-muted-foreground">{loadError}</p>
              <Button
                size="sm"
                variant="outline"
                className="mt-2"
                onClick={() => void loadSymbol(symbol)}
              >
                Retry
              </Button>
            </div>
          </div>
        ) : null}

        <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="max-w-2xl space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="gap-1">
                  <Radio className="h-3 w-3 text-success" /> Live
                </Badge>
                {quote?.marketState ? (
                  <Badge variant="secondary">{quote.marketState}</Badge>
                ) : null}
                {consensus ? <SignalBadge signal={consensus.signal} /> : null}
                {forecast ? (
                  <Badge variant="muted">
                    Path conf. {(forecast.confidence * 100).toFixed(0)}%
                  </Badge>
                ) : null}
                {qml ? (
                  <Badge variant="muted">
                    QML rel. {(qml.reliability * 100).toFixed(0)}%
                  </Badge>
                ) : null}
              </div>
              <h2 className="text-balance text-xl font-semibold tracking-tight sm:text-2xl">
                {loading && !live ? (
                  <span className="inline-block h-7 w-48 animate-pulse rounded bg-muted" />
                ) : (
                  <>
                    {displayName}{" "}
                    <span className="font-medium text-muted-foreground">
                      ({symbol})
                    </span>
                  </>
                )}
              </h2>
              {quote ? (
                <div className="flex flex-wrap items-baseline gap-3">
                  <span className="text-3xl font-semibold tabular tracking-tight">
                    {formatUsd(quote.price)}
                  </span>
                  <span
                    className={cn(
                      "text-sm font-medium tabular",
                      changeTone === "up" && "text-success",
                      changeTone === "down" && "text-danger",
                    )}
                  >
                    {formatUsd(quote.change)} ({formatPct(quote.changePct)})
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {quote.exchange} · {quote.currency}
                    {lastRefresh
                      ? ` · updated ${new Date(lastRefresh).toLocaleTimeString()}`
                      : null}
                  </span>
                </div>
              ) : null}
              <p className="text-sm leading-relaxed text-muted-foreground">
                μ/σ estimated from 1y live daily bars. Quantum forecast uses
                decohered path integrals + kernel/VQC ML.{" "}
                {consensus ? (
                  <span className="text-foreground/80">{consensus.label}</span>
                ) : (
                  "Loading models…"
                )}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:min-w-[300px]">
              <Metric
                label="Quantum mean"
                value={
                  forecast ? formatUsd(forecast.quantumMean) : "—"
                }
                hint={
                  forecast
                    ? formatPct(forecast.expectedReturnQuantum)
                    : undefined
                }
                tone={retTone}
              />
              <Metric
                label="QML expected"
                value={qml ? formatPct(qml.predictedReturn) : "—"}
                hint={
                  qml ? `P(up) ${(qml.probUp * 100).toFixed(0)}%` : undefined
                }
                tone={
                  (qml?.predictedReturn ?? 0) > 0.005
                    ? "up"
                    : (qml?.predictedReturn ?? 0) < -0.005
                      ? "down"
                      : "neutral"
                }
              />
              <Metric
                label="Day range"
                value={
                  quote
                    ? `${formatUsd(quote.dayLow, 0)}–${formatUsd(quote.dayHigh, 0)}`
                    : "—"
                }
                hint="Session high / low"
              />
              <Metric
                label="State purity"
                value={
                  forecast ? forecast.decoherence.purity.toFixed(3) : "—"
                }
                hint={
                  forecast
                    ? `T2≈${forecast.decoherence.t2.toFixed(2)}y · γ=${forecast.decoherence.gamma.toFixed(2)}`
                    : undefined
                }
              />
            </div>
          </div>
        </section>

        <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
          <aside className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Live watchlist</CardTitle>
                <CardDescription>Real equities & ETFs</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <form onSubmit={applyCustomSymbol} className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                      value={customInput}
                      onChange={(e) =>
                        setCustomInput(e.target.value.toUpperCase())
                      }
                      placeholder="Ticker"
                      className="h-10 w-full rounded-md border border-border bg-bg pl-8 pr-3 text-sm outline-none ring-ring focus:ring-2"
                      aria-label="Custom ticker symbol"
                    />
                  </div>
                  <Button type="submit" size="sm" variant="secondary">
                    Go
                  </Button>
                </form>
                <div className="max-h-[420px] space-y-1.5 overflow-y-auto pr-1">
                  {WATCHLIST.map((inst) => {
                    const q = watchQuotes[inst.symbol];
                    const active = symbol === inst.symbol;
                    const up = (q?.changePct ?? 0) >= 0;
                    return (
                      <button
                        key={inst.symbol}
                        type="button"
                        onClick={() => setSymbol(inst.symbol)}
                        className={cn(
                          "flex w-full items-center justify-between rounded-lg border px-3 py-2.5 text-left transition-colors",
                          active
                            ? "border-primary/40 bg-surface-elevated"
                            : "border-border hover:bg-surface-elevated/50",
                        )}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium">{inst.symbol}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {inst.sector}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm tabular">
                            {q ? formatUsd(q.price) : "…"}
                          </p>
                          {q ? (
                            <p
                              className={cn(
                                "text-xs tabular",
                                up ? "text-success" : "text-danger",
                              )}
                            >
                              {formatPct(q.changePct)}
                            </p>
                          ) : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Quantum controls</CardTitle>
                <CardDescription>
                  ħ_eff, decoherence mode & strength
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <Control
                  label="Horizon"
                  value={`${days}d`}
                  min={21}
                  max={126}
                  step={7}
                  values={[days]}
                  onChange={(v) => setDays(v[0]!)}
                />
                <Control
                  label="Paths"
                  value={String(paths)}
                  min={200}
                  max={1500}
                  step={100}
                  values={[paths]}
                  onChange={(v) => setPaths(v[0]!)}
                />
                <Control
                  label="ħ effective"
                  value={hbar.toFixed(2)}
                  min={0.08}
                  max={1.2}
                  step={0.01}
                  values={[hbar]}
                  onChange={(v) => setHbar(v[0]!)}
                />
                <Control
                  label="Decoherence strength"
                  value={decoherence.toFixed(2)}
                  min={0}
                  max={1}
                  step={0.01}
                  values={[decoherence]}
                  onChange={(v) => setDecoherence(v[0]!)}
                />

                <div className="space-y-2">
                  <Label>Decoherence channel</Label>
                  <div className="space-y-1.5">
                    {DECOHERENCE_MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setDecoherenceMode(m.id)}
                        className={cn(
                          "w-full rounded-lg border px-3 py-2 text-left transition-colors",
                          decoherenceMode === m.id
                            ? "border-primary/40 bg-surface-elevated"
                            : "border-border hover:bg-surface-elevated/50",
                        )}
                      >
                        <p className="text-xs font-medium">{m.label}</p>
                        <p className="text-[11px] leading-snug text-muted-foreground">
                          {m.blurb}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>

                <Separator />
                <div className="space-y-1 rounded-lg border border-border bg-bg/50 p-3 text-xs text-muted-foreground">
                  <p>
                    Live μ{" "}
                    <span className="tabular text-foreground">
                      {formatPct(estimated.mu)}
                    </span>
                  </p>
                  <p>
                    Live σ{" "}
                    <span className="tabular text-foreground">
                      {formatPct(estimated.sigma)}
                    </span>
                  </p>
                  <p>
                    Spot{" "}
                    <span className="tabular text-foreground">
                      {spot ? formatUsd(spot) : "—"}
                    </span>
                  </p>
                  <p>
                    Bars{" "}
                    <span className="tabular text-foreground">
                      {history.length}
                    </span>
                  </p>
                  {forecast ? (
                    <p>
                      Coherence{" "}
                      <span className="tabular text-foreground">
                        {forecast.decoherence.meanCoherence.toFixed(4)}
                      </span>
                    </p>
                  ) : null}
                </div>
                <div className="flex gap-2 sm:hidden">
                  <Button
                    className="flex-1"
                    variant="outline"
                    onClick={() => void loadSymbol(symbol, { quiet: true })}
                    disabled={refreshing}
                  >
                    <RefreshCw
                      className={cn("h-4 w-4", refreshing && "animate-spin")}
                    />
                    Refresh
                  </Button>
                  <Button
                    className="flex-1"
                    onClick={rerun}
                    disabled={pending || !forecast}
                  >
                    <Play className="h-4 w-4" />
                    Run
                  </Button>
                </div>
              </CardContent>
            </Card>
          </aside>

          <div className="min-w-0 space-y-4">
            {loading && !forecast ? (
              <Card>
                <CardContent className="flex h-[320px] items-center justify-center gap-3 text-sm text-muted-foreground">
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  Fetching live market data…
                </CardContent>
              </Card>
            ) : (
              <Tabs defaultValue="history">
                <TabsList className="h-auto w-full flex-wrap justify-start gap-1">
                  <TabsTrigger value="history">History</TabsTrigger>
                  <TabsTrigger value="paths" className="gap-1.5">
                    <Activity className="h-3.5 w-3.5" /> Paths
                  </TabsTrigger>
                  <TabsTrigger value="density" className="gap-1.5">
                    <Waves className="h-3.5 w-3.5" /> Density
                  </TabsTrigger>
                  <TabsTrigger value="decoherence" className="gap-1.5">
                    <Sparkles className="h-3.5 w-3.5" /> Decoherence
                  </TabsTrigger>
                  <TabsTrigger value="qml" className="gap-1.5">
                    <BrainCircuit className="h-3.5 w-3.5" /> QML
                  </TabsTrigger>
                  <TabsTrigger value="wave" className="gap-1.5">
                    <Atom className="h-3.5 w-3.5" /> Wave
                  </TabsTrigger>
                  <TabsTrigger value="method" className="gap-1.5">
                    <Info className="h-3.5 w-3.5" /> Method
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="history">
                  <Card>
                    <CardHeader>
                      <CardTitle>{symbol} live history (1y)</CardTitle>
                      <CardDescription>
                        Daily closes from market feed · last{" "}
                        {historyData.length} sessions shown
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="h-[340px] sm:h-[400px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={historyData}>
                          <defs>
                            <linearGradient
                              id="histFill"
                              x1="0"
                              y1="0"
                              x2="0"
                              y2="1"
                            >
                              <stop
                                offset="0%"
                                stopColor="var(--color-quantum)"
                                stopOpacity={0.28}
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
                            minTickGap={28}
                          />
                          <YAxis
                            domain={["auto", "auto"]}
                            tick={{
                              fill: "var(--color-muted-foreground)",
                              fontSize: 11,
                            }}
                            tickLine={false}
                            axisLine={false}
                            width={56}
                          />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            formatter={(value: number) => [
                              formatUsd(value),
                              "Close",
                            ]}
                          />
                          <Area
                            type="monotone"
                            dataKey="close"
                            stroke="var(--color-quantum)"
                            fill="url(#histFill)"
                            strokeWidth={2}
                            isAnimationActive={false}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </CardContent>
                  </Card>
                </TabsContent>

                <TabsContent value="paths">
                  <Card>
                    <CardHeader>
                      <CardTitle>Ensemble trajectories</CardTitle>
                      <CardDescription>
                        Forward paths from live spot {formatUsd(spot)} · GBM mean
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="h-[340px] sm:h-[400px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart data={pathChartData}>
                          <CartesianGrid
                            stroke="var(--color-border)"
                            strokeDasharray="3 3"
                            vertical={false}
                          />
                          <XAxis
                            dataKey="t"
                            tick={{
                              fill: "var(--color-muted-foreground)",
                              fontSize: 11,
                            }}
                            tickLine={false}
                            axisLine={false}
                          />
                          <YAxis
                            domain={["auto", "auto"]}
                            tick={{
                              fill: "var(--color-muted-foreground)",
                              fontSize: 11,
                            }}
                            tickLine={false}
                            axisLine={false}
                            width={56}
                            tickFormatter={(v) =>
                              v >= 1000
                                ? `${(v / 1000).toFixed(1)}k`
                                : String(Math.round(v))
                            }
                          />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            labelFormatter={(t) => `Day ${t}`}
                            formatter={(value: number, name: string) => [
                              formatUsd(value),
                              name === "mean" ? "GBM mean" : "Path",
                            ]}
                          />
                          {chartPaths.map((_, idx) => (
                            <Line
                              key={idx}
                              type="monotone"
                              dataKey={`p${idx}`}
                              stroke="var(--color-chart-1)"
                              strokeOpacity={0.28}
                              strokeWidth={1}
                              dot={false}
                              isAnimationActive={false}
                              legendType="none"
                            />
                          ))}
                          <Line
                            type="monotone"
                            dataKey="mean"
                            stroke="var(--color-quantum)"
                            strokeWidth={2}
                            dot={false}
                            isAnimationActive={false}
                          />
                          <ReferenceLine
                            y={spot}
                            stroke="var(--color-muted-foreground)"
                            strokeDasharray="4 4"
                          />
                        </ComposedChart>
                      </ResponsiveContainer>
                    </CardContent>
                  </Card>
                </TabsContent>

                <TabsContent value="density">
                  <Card>
                    <CardHeader>
                      <CardTitle>Terminal price density</CardTitle>
                      <CardDescription>
                        Classical vs pure |ΣA|² vs decohered channel
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="h-[340px] sm:h-[400px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart data={densityData}>
                          <CartesianGrid
                            stroke="var(--color-border)"
                            strokeDasharray="3 3"
                            vertical={false}
                          />
                          <XAxis
                            dataKey="price"
                            tick={{
                              fill: "var(--color-muted-foreground)",
                              fontSize: 11,
                            }}
                            tickLine={false}
                            axisLine={false}
                            tickFormatter={(v) =>
                              v >= 1000
                                ? `${(v / 1000).toFixed(1)}k`
                                : String(Math.round(v))
                            }
                          />
                          <YAxis
                            tick={{
                              fill: "var(--color-muted-foreground)",
                              fontSize: 11,
                            }}
                            tickLine={false}
                            axisLine={false}
                            width={40}
                            tickFormatter={(v) => `${Number(v).toFixed(1)}%`}
                          />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            formatter={(value: number, name: string) => [
                              `${Number(value).toFixed(2)}%`,
                              name,
                            ]}
                            labelFormatter={(p) =>
                              `Price ${formatUsd(Number(p))}`
                            }
                          />
                          <Legend />
                          <Bar
                            dataKey="Classical"
                            fill="var(--color-classical)"
                            opacity={0.45}
                            isAnimationActive={false}
                          />
                          <Line
                            type="monotone"
                            dataKey="Pure quantum"
                            stroke="var(--color-chart-3)"
                            strokeWidth={1.5}
                            strokeDasharray="4 3"
                            dot={false}
                            isAnimationActive={false}
                          />
                          <Line
                            type="monotone"
                            dataKey="Decohered quantum"
                            stroke="var(--color-quantum)"
                            strokeWidth={2.5}
                            dot={false}
                            isAnimationActive={false}
                          />
                        </ComposedChart>
                      </ResponsiveContainer>
                    </CardContent>
                  </Card>
                </TabsContent>

                <TabsContent value="decoherence">
                  <div className="grid gap-4">
                    <Card>
                      <CardHeader>
                        <CardTitle>Decoherence dynamics</CardTitle>
                        <CardDescription>
                          Mode: {decoherenceMode.replaceAll("_", " ")}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="h-[300px] sm:h-[340px]">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChartLike data={decoTimeline} />
                        </ResponsiveContainer>
                      </CardContent>
                    </Card>
                    {forecast ? (
                      <div className="grid gap-3 sm:grid-cols-4">
                        <StatCard
                          title="Purity Tr(ρ²)"
                          value={forecast.decoherence.purity.toFixed(4)}
                        />
                        <StatCard
                          title="Entropy"
                          value={forecast.decoherence.entropy.toFixed(3)}
                        />
                        <StatCard
                          title="Mean |ρ_ij|"
                          value={forecast.decoherence.meanCoherence.toFixed(4)}
                        />
                        <StatCard
                          title="γ rate"
                          value={forecast.decoherence.gamma.toFixed(3)}
                          hint={`T2 ≈ ${forecast.decoherence.t2.toFixed(2)} y`}
                        />
                      </div>
                    ) : null}
                  </div>
                </TabsContent>

                <TabsContent value="qml">
                  {qml ? (
                    <div className="grid gap-4">
                      <Card>
                        <CardHeader>
                          <CardTitle className="flex items-center gap-2">
                            <BrainCircuit className="h-4 w-4 text-quantum" />
                            Quantum ML on live series
                          </CardTitle>
                          <CardDescription>
                            Kernel ridge + VQC trained on real lagged returns
                          </CardDescription>
                        </CardHeader>
                        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                          <Metric
                            label="Predicted return"
                            value={formatPct(qml.predictedReturn)}
                            tone={
                              qml.predictedReturn > 0.005
                                ? "up"
                                : qml.predictedReturn < -0.005
                                  ? "down"
                                  : "neutral"
                            }
                          />
                          <Metric
                            label="P(up) VQC"
                            value={`${(qml.probUp * 100).toFixed(1)}%`}
                          />
                          <Metric
                            label="Holdout R²"
                            value={qml.r2.toFixed(3)}
                          />
                          <Metric
                            label="Holdout accuracy"
                            value={`${(qml.accuracy * 100).toFixed(1)}%`}
                            hint={`n_train=${qml.trainSize} · n_test=${qml.testSize}`}
                          />
                        </CardContent>
                      </Card>
                      <div className="grid gap-4 lg:grid-cols-2">
                        <Card>
                          <CardHeader>
                            <CardTitle>Feature weights</CardTitle>
                          </CardHeader>
                          <CardContent className="h-[260px]">
                            <ResponsiveContainer width="100%" height="100%">
                              <ComposedChart
                                data={featureChart}
                                layout="vertical"
                              >
                                <CartesianGrid
                                  stroke="var(--color-border)"
                                  strokeDasharray="3 3"
                                  horizontal={false}
                                />
                                <XAxis
                                  type="number"
                                  tick={{
                                    fill: "var(--color-muted-foreground)",
                                    fontSize: 11,
                                  }}
                                  tickLine={false}
                                  axisLine={false}
                                />
                                <YAxis
                                  type="category"
                                  dataKey="name"
                                  width={64}
                                  tick={{
                                    fill: "var(--color-muted-foreground)",
                                    fontSize: 11,
                                  }}
                                  tickLine={false}
                                  axisLine={false}
                                />
                                <Tooltip contentStyle={tooltipStyle} />
                                <Bar
                                  dataKey="weight"
                                  fill="var(--color-quantum)"
                                  opacity={0.75}
                                  name="Weight %"
                                  isAnimationActive={false}
                                />
                              </ComposedChart>
                            </ResponsiveContainer>
                          </CardContent>
                        </Card>
                        <Card>
                          <CardHeader>
                            <CardTitle>Encoded expectations</CardTitle>
                          </CardHeader>
                          <CardContent className="h-[260px]">
                            <ResponsiveContainer width="100%" height="100%">
                              <ComposedChart data={featureChart}>
                                <CartesianGrid
                                  stroke="var(--color-border)"
                                  strokeDasharray="3 3"
                                  vertical={false}
                                />
                                <XAxis
                                  dataKey="name"
                                  tick={{
                                    fill: "var(--color-muted-foreground)",
                                    fontSize: 11,
                                  }}
                                  tickLine={false}
                                  axisLine={false}
                                />
                                <YAxis
                                  domain={[-1.1, 1.1]}
                                  tick={{
                                    fill: "var(--color-muted-foreground)",
                                    fontSize: 11,
                                  }}
                                  tickLine={false}
                                  axisLine={false}
                                  width={36}
                                />
                                <Tooltip contentStyle={tooltipStyle} />
                                <ReferenceLine
                                  y={0}
                                  stroke="var(--color-border)"
                                />
                                <Bar
                                  dataKey="bloch"
                                  fill="var(--color-chart-3)"
                                  name="⟨encoded⟩"
                                  isAnimationActive={false}
                                />
                              </ComposedChart>
                            </ResponsiveContainer>
                          </CardContent>
                        </Card>
                      </div>
                      <Card>
                        <CardContent className="flex gap-2 p-4 text-sm text-muted-foreground">
                          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                          <p className="leading-relaxed">
                            Kernel alignment{" "}
                            <span className="tabular text-foreground">
                              {qml.kernelAlignment.toFixed(3)}
                            </span>
                            . Reliability capped at{" "}
                            {(qml.reliability * 100).toFixed(0)}%. Live data
                            does not make QML predictive of future returns.
                          </p>
                        </CardContent>
                      </Card>
                    </div>
                  ) : (
                    <Card>
                      <CardContent className="p-6 text-sm text-muted-foreground">
                        Need more live history for QML.
                      </CardContent>
                    </Card>
                  )}
                </TabsContent>

                <TabsContent value="wave">
                  <Card>
                    <CardHeader>
                      <CardTitle>Schrödinger wave packet</CardTitle>
                      <CardDescription>
                        Free evolution of |ψ| from live spot
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="h-[340px] sm:h-[400px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={waveData}>
                          <defs>
                            <linearGradient
                              id="waveFill"
                              x1="0"
                              y1="0"
                              x2="0"
                              y2="1"
                            >
                              <stop
                                offset="0%"
                                stopColor="var(--color-quantum)"
                                stopOpacity={0.35}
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
                            dataKey="price"
                            tick={{
                              fill: "var(--color-muted-foreground)",
                              fontSize: 11,
                            }}
                            tickLine={false}
                            axisLine={false}
                          />
                          <YAxis hide />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            formatter={(value: number) => [
                              value.toFixed(4),
                              "|ψ|",
                            ]}
                            labelFormatter={(p) => formatUsd(Number(p))}
                          />
                          <Area
                            type="monotone"
                            dataKey="amplitude"
                            stroke="var(--color-quantum)"
                            fill="url(#waveFill)"
                            strokeWidth={2}
                            isAnimationActive={false}
                          />
                          <ReferenceLine
                            x={spot}
                            stroke="var(--color-muted-foreground)"
                            strokeDasharray="4 4"
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </CardContent>
                  </Card>
                </TabsContent>

                <TabsContent value="method">
                  <Card>
                    <CardHeader>
                      <CardTitle>Data & model stack</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm leading-relaxed text-muted-foreground">
                      <p>
                        <span className="font-medium text-foreground">
                          Live data:
                        </span>{" "}
                        Yahoo Finance public chart API (server-side), 1y daily
                        bars, auto-refresh every 60s, short TTL cache.
                      </p>
                      <p>
                        <span className="font-medium text-foreground">
                          Quantum layer:
                        </span>{" "}
                        GBM path integral amplitudes, Lindblad-style
                        decoherence channels, ZZ kernel ridge + VQC on real
                        returns.
                      </p>
                      <div className="flex gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-foreground">
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                        <p className="text-xs leading-relaxed">
                          Not investment advice. Live prices can be delayed or
                          wrong. Models do not predict markets reliably.
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                </TabsContent>
              </Tabs>
            )}

            {forecast && consensus ? (
              <div className="grid gap-3 sm:grid-cols-3">
                <StatCard
                  title="Quantum median"
                  value={formatUsd(forecast.quantumMedian)}
                />
                <StatCard
                  title="Classical median"
                  value={formatUsd(forecast.classicalMedian)}
                />
                <StatCard
                  title="Consensus"
                  value={consensus.signal}
                  hint={consensus.label}
                />
              </div>
            ) : null}
          </div>
        </div>

        <footer className="space-y-2 border-t border-border pb-8 pt-4 text-center text-xs text-muted-foreground">
          <p>
            Quantum Forecast · Live equities · Path-integral · Decoherence ·
            QML · Educational use only
          </p>
          <p className="mx-auto max-w-3xl text-[11px] leading-relaxed">
            DISCLAIMER: Not financial advice. Market data is for information
            only and may be delayed. Simulated outputs are not recommendations
            to buy, sell, or hold any security.
          </p>
        </footer>
      </main>
    </AppShell>
  );
}

const tooltipStyle: React.CSSProperties = {
  background: "var(--color-surface-elevated)",
  border: "1px solid var(--color-border)",
  borderRadius: 8,
  fontSize: 12,
};

function LineChartLike({
  data,
}: {
  data: {
    t: number;
    Purity: number;
    Coherence: number;
    "Classical weight": number;
  }[];
}) {
  return (
    <ComposedChart data={data}>
      <CartesianGrid
        stroke="var(--color-border)"
        strokeDasharray="3 3"
        vertical={false}
      />
      <XAxis
        dataKey="t"
        tick={{ fill: "var(--color-muted-foreground)", fontSize: 11 }}
        tickLine={false}
        axisLine={false}
        tickFormatter={(v) => `${v}%`}
      />
      <YAxis
        domain={[0, 1.05]}
        tick={{ fill: "var(--color-muted-foreground)", fontSize: 11 }}
        tickLine={false}
        axisLine={false}
        width={36}
      />
      <Tooltip contentStyle={tooltipStyle} />
      <Legend />
      <Line
        type="monotone"
        dataKey="Purity"
        stroke="var(--color-quantum)"
        strokeWidth={2}
        dot={false}
        isAnimationActive={false}
      />
      <Line
        type="monotone"
        dataKey="Coherence"
        stroke="var(--color-chart-3)"
        strokeWidth={2}
        dot={false}
        isAnimationActive={false}
      />
      <Line
        type="monotone"
        dataKey="Classical weight"
        stroke="var(--color-classical)"
        strokeWidth={1.5}
        strokeDasharray="4 3"
        dot={false}
        isAnimationActive={false}
      />
    </ComposedChart>
  );
}

function Control({
  label,
  value,
  min,
  max,
  step,
  values,
  onChange,
}: {
  label: string;
  value: string;
  min: number;
  max: number;
  step: number;
  values: number[];
  onChange: (v: number[]) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label>{label}</Label>
        <span className="text-xs tabular text-muted-foreground">{value}</span>
      </div>
      <Slider
        min={min}
        max={max}
        step={step}
        value={values}
        onValueChange={onChange}
      />
    </div>
  );
}

function StatCard({
  title,
  value,
  hint,
}: {
  title: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <p className="text-xs font-medium text-muted-foreground">{title}</p>
      <p className="mt-1 text-lg font-semibold capitalize tabular">{value}</p>
      {hint ? (
        <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}
