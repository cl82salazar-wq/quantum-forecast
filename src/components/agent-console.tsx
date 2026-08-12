"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
import { Slider } from "@/components/ui/slider";
import { getLiveHistory } from "@/lib/market/api";
import {
  runAgentTick,
  type MarketBundle,
} from "@/lib/trading/agent";
import { useTradingStore } from "@/lib/trading/store";
import { equity } from "@/lib/trading/paper";
import { explainTradeDecision } from "@/lib/trading/grok-api";
import { cn, formatUsd } from "@/lib/utils";
import { Bot, Pause, Play, RefreshCw, ShieldAlert } from "lucide-react";

export function AgentConsole() {
  const account = useTradingStore((s) => s.account);
  const agent = useTradingStore((s) => s.agent);
  const setAgent = useTradingStore((s) => s.setAgent);
  const setAccount = useTradingStore((s) => s.setAccount);
  const decisions = useTradingStore((s) => s.decisions);
  const pushDecision = useTradingStore((s) => s.pushDecision);
  const setLastExec = useTradingStore((s) => s.setLastExec);

  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Idle — start the paper agent");
  const [markets, setMarkets] = useState<MarketBundle[]>([]);
  const seedRef = useRef(1000);
  const lastGrokRef = useRef(0);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => { setHydrated(true); }, []);

  const refreshMarkets = useCallback(async () => {
    setStatus("Fetching live bars for universe…");
    const bundles: MarketBundle[] = [];
    for (const sym of agent.universe) {
      try {
        const data = await getLiveHistory({
          data: { symbol: sym, range: "6mo" },
        });
        bundles.push({
          symbol: data.symbol,
          last: data.quote.price,
          history: data.history,
        });
      } catch {
        /* skip */
      }
    }
    setMarkets(bundles);
    setStatus(
      bundles.length
        ? `Universe ready (${bundles.length} names) · equity ${formatUsd(equity(useTradingStore.getState().account))}`
        : "Failed to load markets",
    );
    return bundles;
  }, [agent.universe]);

  useEffect(() => {
    void refreshMarkets();
  }, [refreshMarkets]);

  const tick = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      let m = markets;
      if (!m.length) m = await refreshMarkets();
      seedRef.current += 1;
      const { account: next, decision } = runAgentTick({
        account: useTradingStore.getState().account,
        config: { ...agent, enabled: true },
        markets: m,
        seed: seedRef.current,
      });
      setAccount(next);
      if (decision.exec) setLastExec(decision.exec);

      // Optional Grok commentary — max once / 3 min, only on real trades
      if (
        agent.grokCommentary &&
        decision.action !== "hold" &&
        Date.now() - lastGrokRef.current > 180_000
      ) {
        lastGrokRef.current = Date.now();
        try {
          const g = await explainTradeDecision({
            data: {
              symbol: decision.symbol,
              action: decision.action,
              reason: decision.reason,
              pathSignal: decision.pathSignal,
              qmlSignal: decision.qmlSignal,
            },
          });
          decision.grokNote = g.text;
        } catch {
          /* ignore */
        }
      }

      pushDecision(decision);
      setStatus(
        `${new Date().toLocaleTimeString()} · ${decision.action.toUpperCase()} ${decision.symbol}${decision.qty ? ` x${decision.qty}` : ""} · ${decision.skipped ?? "filled/held"}`,
      );
    } finally {
      setBusy(false);
    }
  }, [
    busy,
    markets,
    refreshMarkets,
    agent,
    setAccount,
    setLastExec,
    pushDecision,
  ]);

  // Continuous loop when running
  useEffect(() => {
    if (!running) return;
    void tick();
    const id = window.setInterval(() => {
      void tick();
    }, Math.max(15, agent.intervalSec) * 1000);
    return () => window.clearInterval(id);
  }, [running, agent.intervalSec]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <AppShell
      right={
        <Button
          size="sm"
          variant={running ? "destructive" : "default"}
          onClick={() => setRunning((r) => !r)}
        >
          {running ? (
            <>
              <Pause className="h-4 w-4" /> Stop
            </>
          ) : (
            <>
              <Play className="h-4 w-4" /> Start agent
            </>
          )}
        </Button>
      }
    >
      <main className="mx-auto max-w-7xl space-y-4 px-3 py-4 sm:px-6 sm:py-6">
        <div className="flex gap-2 rounded-lg border border-quantum/30 bg-quantum/5 p-3 text-xs sm:text-sm">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-quantum" />
          <p className="text-muted-foreground leading-relaxed">
            <span className="font-medium text-foreground">
              Older optional robot (advanced).
            </span>{" "}
            New users should stay on <span className="text-foreground">Home</span> —
            the main Super Heavy robot already runs automatically with explanations.
            This page is a second practice bot you start/stop yourself. Still pretend
            money only.
          </p>
        </div>

        <section className="grid gap-3 sm:grid-cols-3">
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Paper equity</p>
              <p className="mt-1 text-2xl font-semibold tabular">
                {formatUsd(equity(account))}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Agent status</p>
              <p className="mt-1 flex items-center gap-2 text-sm font-medium">
                <Bot
                  className={cn(
                    "h-4 w-4",
                    running ? "text-success" : "text-muted-foreground",
                  )}
                />
                {running ? "Running" : "Stopped"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{status}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Decisions logged</p>
              <p className="mt-1 text-2xl font-semibold tabular">
                {decisions.length}
              </p>
            </CardContent>
          </Card>
        </section>

        <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
          <Card>
            <CardHeader>
              <CardTitle>Controls</CardTitle>
              <CardDescription>Local quantum+QML policy</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="space-y-2">
                <div className="flex justify-between text-sm">
                  <Label>Interval</Label>
                  <span className="tabular text-muted-foreground">
                    {agent.intervalSec}s
                  </span>
                </div>
                <Slider
                  min={20}
                  max={120}
                  step={5}
                  value={[agent.intervalSec]}
                  onValueChange={(v) => setAgent({ intervalSec: v[0]! })}
                  disabled={running}
                />
              </div>
              <div className="space-y-2">
                <div className="flex justify-between text-sm">
                  <Label>Risk / trade</Label>
                  <span className="tabular text-muted-foreground">
                    {(agent.riskPerTrade * 100).toFixed(0)}%
                  </span>
                </div>
                <Slider
                  min={0.02}
                  max={0.2}
                  step={0.01}
                  value={[agent.riskPerTrade]}
                  onValueChange={(v) => setAgent({ riskPerTrade: v[0]! })}
                  disabled={running}
                />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={agent.grokCommentary}
                  onChange={(e) =>
                    setAgent({ grokCommentary: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-border"
                />
                Grok commentary (throttled)
              </label>
              <Button
                variant="outline"
                className="w-full"
                onClick={() => void refreshMarkets()}
                disabled={busy}
              >
                <RefreshCw
                  className={cn("h-4 w-4", busy && "animate-spin")}
                />
                Refresh universe
              </Button>
              <Button
                className="w-full"
                variant="secondary"
                onClick={() => void tick()}
                disabled={busy || running}
              >
                Run single tick
              </Button>
              <div className="rounded-lg border border-border bg-bg/50 p-3 text-xs text-muted-foreground">
                <p className="font-medium text-foreground mb-1">Universe</p>
                <div className="flex flex-wrap gap-1">
                  {agent.universe.map((s) => (
                    <Badge key={s} variant="muted">
                      {s}
                    </Badge>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Decision log</CardTitle>
              <CardDescription>
                Each tick scores live names with path-integral + QML consensus
              </CardDescription>
            </CardHeader>
            <CardContent className="max-h-[520px] space-y-3 overflow-y-auto">
              {decisions.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No decisions yet. Start the agent or run a single tick.
                </p>
              ) : (
                decisions.map((d, i) => (
                  <div
                    key={`${d.at}-${i}`}
                    className="rounded-lg border border-border p-3 text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={
                            d.action === "buy"
                              ? "success"
                              : d.action === "sell"
                                ? "danger"
                                : "muted"
                          }
                        >
                          {d.action}
                        </Badge>
                        <span className="font-medium">{d.symbol}</span>
                        {d.qty ? (
                          <span className="text-xs text-muted-foreground">
                            ×{d.qty}
                          </span>
                        ) : null}
                      </div>
                      <span className="text-xs text-muted-foreground" suppressHydrationWarning>
                        {hydrated ? new Date(d.at).toLocaleTimeString() : "—"}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                      {d.reason}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      <Badge variant="outline">path {d.pathSignal}</Badge>
                      <Badge variant="outline">qml {d.qmlSignal}</Badge>
                      {d.exec ? (
                        <Badge variant="secondary">
                          {d.exec.route.venue}
                          {d.exec.route.wholesalerName
                            ? ` · ${d.exec.route.wholesalerName}`
                            : ""}
                        </Badge>
                      ) : null}
                    </div>
                    {d.grokNote ? (
                      <p className="mt-2 rounded-md border border-border bg-surface-elevated/50 p-2 text-xs leading-relaxed">
                        <span className="font-medium text-foreground">
                          Grok:{" "}
                        </span>
                        {d.grokNote}
                      </p>
                    ) : null}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </main>
    </AppShell>
  );
}
