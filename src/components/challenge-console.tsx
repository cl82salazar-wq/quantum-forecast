"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Flame,
  HandCoins,
  Info,
  PiggyBank,
  Radio,
  RefreshCw,
  Sparkles,
  Target,
  Wallet,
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
import { HelpTip } from "@/components/ui/help-tip";
import {
  progressToTarget,
  multipleOfStart,
} from "@/lib/trading/challenge";
import { resetAutopilot } from "@/lib/trading/autopilot-api";
import type { AutopilotSnapshot, BoardRow } from "@/lib/trading/autopilot-types";
import { useTradingStore } from "@/lib/trading/store";
import { equity, unrealizedPnl } from "@/lib/trading/paper";
import {
  GLOSSARY,
  accountStory,
  explainActionLabel,
  explainDecision,
  explainEdge,
  ledgerPlain,
  plainName,
  shortCompany,
  statusPlain,
} from "@/lib/trading/explain";
import { cn, formatPct, formatUsd } from "@/lib/utils";

function formatCountdown(ms: number): string {
  if (ms <= 0) return "0h 0m";
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h >= 24) {
    const d = Math.floor(h / 24);
    return `${d}d ${h % 24}h left`;
  }
  return `${h}h ${m}m left`;
}

export function ChallengeConsole() {
  const account = useTradingStore((s) => s.account);
  const challenge = useTradingStore((s) => s.challenge);
  const meta = useTradingStore((s) => s.challengeMeta);
  const decisions = useTradingStore((s) => s.decisions);

  const [now, setNow] = useState(Date.now());
  const [hydrated, setHydrated] = useState(false);
  const [board, setBoard] = useState<BoardRow[]>([]);
  const [status, setStatus] = useState("Connecting…");
  const [tickCount, setTickCount] = useState(0);
  const [running, setRunning] = useState(true);
  const [resetting, setResetting] = useState(false);
  const [showGuide, setShowGuide] = useState(true);
  const [showGlossary, setShowGlossary] = useState(false);

  useEffect(() => {
    setHydrated(true);
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    try {
      const v = localStorage.getItem("superheavy-hide-guide");
      if (v === "1") setShowGuide(false);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    function onSnap(ev: Event) {
      const snap = (ev as CustomEvent<AutopilotSnapshot>).detail;
      if (!snap) return;
      setBoard(snap.board ?? []);
      setStatus(snap.statusLine);
      setTickCount(snap.tickCount);
      setRunning(snap.running);
    }
    window.addEventListener("superheavy-autopilot", onSnap);
    const existing = (
      window as unknown as { __superHeavyAutopilot?: AutopilotSnapshot }
    ).__superHeavyAutopilot;
    if (existing)
      onSnap(new CustomEvent("superheavy-autopilot", { detail: existing }));
    return () => window.removeEventListener("superheavy-autopilot", onSnap);
  }, []);

  const eq = equity(account);
  const uPnl = unrealizedPnl(account);
  const startCash = meta.startCash || challenge.startCash || 100;
  const target = meta.targetEquity || challenge.targetEquity || 1000;
  const mult = multipleOfStart(eq, startCash);
  const progress = progressToTarget(eq, target, startCash);
  const remaining =
    meta.deadlineAt != null ? Math.max(0, meta.deadlineAt - now) : null;

  const story = useMemo(
    () =>
      accountStory({
        equity: eq,
        cash: account.cash,
        startCash,
        target,
        positions: account.positions,
        status: meta.status || "running",
        tickCount,
      }),
    [eq, account.cash, account.positions, startCash, target, meta.status, tickCount],
  );

  const latestDecision = decisions[0];
  const latestStory = latestDecision
    ? explainDecision(latestDecision)
    : null;

  async function onHardReset() {
    setResetting(true);
    try {
      const snap = await resetAutopilot();
      setBoard(snap.board);
      setStatus(snap.statusLine);
      setTickCount(snap.tickCount);
      setRunning(snap.running);
      useTradingStore.getState().setAccount(snap.account);
      useTradingStore.getState().setChallengeMeta(snap.meta);
      useTradingStore.setState({ decisions: snap.decisions });
    } finally {
      setResetting(false);
    }
  }

  function dismissGuide() {
    setShowGuide(false);
    try {
      localStorage.setItem("superheavy-hide-guide", "1");
    } catch {
      /* ignore */
    }
  }

  return (
    <AppShell
      right={
        <div className="flex items-center gap-1.5">
          <Badge className="hidden sm:inline-flex bg-success/15 text-success border-success/30">
            <Radio className="mr-1 h-3 w-3 animate-pulse" />
            Auto-running
          </Badge>
          <Button
            size="sm"
            variant="outline"
            disabled={resetting}
            onClick={() => void onHardReset()}
          >
            <RefreshCw className={cn("h-4 w-4", resetting && "animate-spin")} />
            <span className="hidden sm:inline">Start over ($100)</span>
          </Button>
        </div>
      }
    >
      <main className="mx-auto max-w-3xl space-y-4 px-3 py-4 sm:max-w-5xl sm:px-6 sm:py-6 lg:max-w-6xl">
        {/* —— New here? —— */}
        {showGuide ? (
          <section className="rounded-xl border border-quantum/25 bg-quantum/5 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-quantum/30 bg-bg">
                  <Sparkles className="h-5 w-5 text-quantum" />
                </div>
                <div className="space-y-2">
                  <h2 className="text-base font-semibold sm:text-lg">
                    New to stocks? Start here
                  </h2>
                  <ol className="list-decimal space-y-2 pl-4 text-sm text-muted-foreground leading-relaxed">
                    <li>
                      <span className="text-foreground font-medium">This is practice.</span>{" "}
                      You get pretend $100. Real prices, zero real money at risk.
                    </li>
                    <li>
                      <span className="text-foreground font-medium">A robot trades for you.</span>{" "}
                      Every ~15 seconds it may buy, sell, or wait. You don’t need to click.
                    </li>
                    <li>
                      <span className="text-foreground font-medium">Watch “Your total.”</span>{" "}
                      That’s cash + investments. Goal: grow practice money toward{" "}
                      <span className="text-foreground">$1,000</span> (very hard — for demo).
                    </li>
                    <li>
                      <span className="text-foreground font-medium">Green ≈ up, red ≈ down.</span>{" "}
                      You can open “Word guide” anytime if a term is confusing.
                    </li>
                  </ol>
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={dismissGuide}>
                Got it
              </Button>
            </div>
          </section>
        ) : (
          <button
            type="button"
            onClick={() => setShowGuide(true)}
            className="flex w-full items-center justify-between rounded-lg border border-border bg-surface px-3 py-2.5 text-left text-sm text-muted-foreground hover:bg-surface-elevated"
          >
            <span className="inline-flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-quantum" />
              Show “New to stocks?” guide again
            </span>
            <ChevronDown className="h-4 w-4" />
          </button>
        )}

        {/* —— What’s happening now —— */}
        <section
          className={cn(
            "rounded-xl border p-4 sm:p-5",
            story.mood === "up" && "border-success/30 bg-success/5",
            story.mood === "down" && "border-danger/30 bg-danger/5",
            story.mood === "win" && "border-success/40 bg-success/10",
            (story.mood === "wait" || story.mood === "info") &&
              "border-border bg-surface",
          )}
        >
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <Badge className="bg-quantum/15 text-quantum border-quantum/30">
              <Flame className="mr-1 h-3 w-3" />
              Super Heavy
            </Badge>
            <Badge variant="muted">
              {meta.status === "running"
                ? "Robot is working"
                : meta.status === "won"
                  ? "Goal hit"
                  : meta.status === "idle"
                    ? "Starting…"
                    : String(meta.status ?? "…")}
            </Badge>
            {running ? (
              <Badge className="bg-success/15 text-success border-success/30">
                <Radio className="mr-1 h-3 w-3 animate-pulse" />
                No clicks needed
              </Badge>
            ) : null}
            {remaining != null && meta.status === "running" ? (
              <span className="text-xs text-muted-foreground">
                Practice timer: {formatCountdown(remaining)}
              </span>
            ) : null}
          </div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl text-balance">
            {story.headline}
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground leading-relaxed text-balance">
            {story.detail}
          </p>
          <p className="mt-3 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Right now: </span>
            {statusPlain(status)}
            {tickCount > 0 ? (
              <span className="text-muted-foreground"> · check #{tickCount}</span>
            ) : null}
          </p>
          {latestStory ? (
            <div className="mt-3 rounded-lg border border-border/80 bg-bg/60 px-3 py-2.5">
              <p className="text-xs font-medium text-muted-foreground">
                Last robot move
              </p>
              <p className="text-sm font-medium text-foreground">
                {latestStory.headline}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">
                {latestStory.detail}
              </p>
            </div>
          ) : null}
        </section>

        {/* —— Scoreboard in plain English —— */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            icon={<Wallet className="h-4 w-4" />}
            label={
              <HelpTip label="Your total">
                Cash plus the current value of everything you own. This is the main
                number. Goal is to grow it toward $1,000 with practice money.
              </HelpTip>
            }
            value={hydrated ? formatUsd(eq) : "—"}
            sub={
              hydrated
                ? pnlSub(eq, startCash, mult, uPnl)
                : "Loading…"
            }
            accent={eq >= target}
          />
          <StatCard
            icon={<PiggyBank className="h-4 w-4" />}
            label={
              <HelpTip label="Cash on hand">
                Money not invested yet. When the robot buys, cash goes down and you
                own shares instead.
              </HelpTip>
            }
            value={hydrated ? formatUsd(account.cash) : "—"}
            sub="Ready to invest"
          />
          <StatCard
            icon={<Target className="h-4 w-4" />}
            label={
              <HelpTip label="Practice goal">
                A stretch demo goal. Growing $100 to $1,000 in about two days is
                extremely unlikely in real life — we show the attempt safely.
              </HelpTip>
            }
            value={formatUsd(target)}
            sub={`${Math.round(progress * 100)}% of the way`}
          />
          <StatCard
            icon={<HandCoins className="h-4 w-4" />}
            label={
              <HelpTip label="Wins / losses">
                Count of times the robot sold for a gain (win) or a loss (loss). Not
                the same as “your total.”
              </HelpTip>
            }
            value={hydrated ? `${meta.wins ?? 0} / ${meta.losses ?? 0}` : "—"}
            sub={`Best total so far: ${hydrated ? formatUsd(meta.peakEquity ?? startCash) : "—"}`}
          />
        </div>

        <div>
          <div className="mb-1.5 flex justify-between text-xs text-muted-foreground">
            <span>Start $100</span>
            <span>Goal $1,000</span>
          </div>
          <div className="h-3 overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                "h-full rounded-full transition-all duration-500",
                progress >= 1 ? "bg-success" : "bg-quantum",
              )}
              style={{ width: `${Math.max(3, progress * 100)}%` }}
            />
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            Progress bar = how close practice total is to $1,000 (not a promise).
          </p>
        </div>

        <div className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
          {/* What you own */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">What you own right now</CardTitle>
              <CardDescription>
                Each row is a company (or fund) the robot bought with practice money
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!hydrated ? (
                <p className="text-sm text-muted-foreground">Loading…</p>
              ) : Object.keys(account.positions).length === 0 ? (
                <EmptyOwn />
              ) : (
                <div className="space-y-3">
                  {Object.values(account.positions).map((p) => {
                    const pnl = (p.last - p.avgCost) * p.qty;
                    const ret = p.avgCost > 0 ? p.last / p.avgCost - 1 : 0;
                    return (
                      <div
                        key={p.symbol}
                        className="rounded-lg border border-border px-3 py-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold">
                              {shortCompany(p.symbol)}{" "}
                              <span className="font-normal text-muted-foreground">
                                ({p.symbol})
                              </span>
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground leading-relaxed max-w-md">
                              {plainName(p.symbol)}
                            </p>
                            <p className="mt-2 text-xs text-muted-foreground tabular">
                              You own {p.qty.toFixed(4)} shares · paid about{" "}
                              {formatUsd(p.avgCost)} each
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-sm font-medium tabular">
                              {formatUsd(p.last * p.qty)}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              worth now
                            </p>
                            <p
                              className={cn(
                                "mt-1 text-xs tabular font-medium",
                                pnl >= 0 ? "text-success" : "text-danger",
                              )}
                            >
                              {pnl >= 0 ? "Up " : "Down "}
                              {formatUsd(Math.abs(pnl))} ({formatPct(ret)})
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* How the robot ranks ideas */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">
                <HelpTip label="Robot’s shortlist">
                  The robot ranks companies by recent price moves and its models.
                  Higher interest score = more tempting to buy. This is not advice —
                  just how this demo chooses.
                </HelpTip>
              </CardTitle>
              <CardDescription>
                Updated automatically · top ideas first
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!board.length ? (
                <p className="text-sm text-muted-foreground">
                  Waiting for the first market check…
                </p>
              ) : (
                <div className="space-y-2">
                  {board.slice(0, 6).map((row, i) => (
                    <div
                      key={row.symbol}
                      className="rounded-lg border border-border/70 px-2.5 py-2.5"
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-5 text-xs text-muted-foreground tabular">
                          {i + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium truncate">
                            {shortCompany(row.symbol)}{" "}
                            <span className="text-muted-foreground font-normal">
                              {row.symbol}
                            </span>
                          </p>
                          <p className="text-[11px] text-muted-foreground tabular">
                            Price {formatUsd(row.last)} · today{" "}
                            <span
                              className={
                                row.dayRet >= 0 ? "text-success" : "text-danger"
                              }
                            >
                              {formatPct(row.dayRet)}
                            </span>
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p
                            className={cn(
                              "text-xs font-medium",
                              row.edge >= 0 ? "text-success" : "text-danger",
                            )}
                          >
                            {row.edge >= 0.15
                              ? "More interested"
                              : row.edge <= -0.15
                                ? "Less interested"
                                : "Unclear"}
                          </p>
                        </div>
                      </div>
                      <p className="mt-1.5 pl-7 text-[11px] text-muted-foreground leading-relaxed">
                        {explainEdge(row)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Story log */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">What the robot did (story log)</CardTitle>
            <CardDescription>
              Newest first · each line is in plain English
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {!hydrated ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : decisions.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No moves yet — the first automatic check is coming…
              </p>
            ) : (
              decisions.slice(0, 16).map((d, i) => {
                const s = explainDecision(d);
                return (
                  <div
                    key={`${d.at}-${d.symbol}-${i}`}
                    className="flex gap-3 border-b border-border/50 pb-3 last:border-0 last:pb-0"
                  >
                    <Badge
                      className={cn(
                        "shrink-0 h-fit",
                        d.action === "buy" &&
                          "bg-success/15 text-success border-success/30",
                        d.action === "sell" &&
                          "bg-danger/15 text-danger border-danger/30",
                        d.action === "hold" &&
                          "bg-muted text-muted-foreground",
                      )}
                    >
                      {explainActionLabel(d.action)}
                    </Badge>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{s.headline}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">
                        {s.detail}
                      </p>
                    </div>
                    <p
                      className="shrink-0 text-[11px] text-muted-foreground tabular"
                      suppressHydrationWarning
                    >
                      {new Date(d.at).toLocaleTimeString()}
                    </p>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Money in / out */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Money movements</CardTitle>
            <CardDescription>
              When practice cash left your pocket or came back
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {hydrated && account.ledger.length === 0 ? (
              <p className="text-sm text-muted-foreground">No activity yet.</p>
            ) : null}
            {hydrated &&
              account.ledger.slice(0, 12).map((e) => (
                <div
                  key={e.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 py-2 text-sm last:border-0"
                >
                  <div>
                    <p className="font-medium">
                      {ledgerPlain(e.note, e.cashDelta)}
                    </p>
                    <p
                      className="text-xs text-muted-foreground"
                      suppressHydrationWarning
                    >
                      {new Date(e.at).toLocaleString()}
                    </p>
                  </div>
                  <p
                    className={cn(
                      "tabular text-sm font-medium",
                      e.cashDelta >= 0 ? "text-success" : "text-danger",
                    )}
                  >
                    {e.cashDelta >= 0 ? "+" : "−"}
                    {formatUsd(Math.abs(e.cashDelta))}
                  </p>
                </div>
              ))}
          </CardContent>
        </Card>

        {/* Glossary */}
        <Card>
          <button
            type="button"
            className="flex w-full items-center justify-between px-6 py-4 text-left"
            onClick={() => setShowGlossary((v) => !v)}
          >
            <span className="flex items-center gap-2 text-base font-semibold">
              <Info className="h-4 w-4 text-quantum" />
              Word guide (tap a term if you’re lost)
            </span>
            {showGlossary ? (
              <ChevronUp className="h-4 w-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            )}
          </button>
          {showGlossary ? (
            <CardContent className="space-y-3 border-t border-border pt-4">
              {GLOSSARY.map((g) => (
                <div key={g.term}>
                  <p className="text-sm font-medium text-foreground">{g.term}</p>
                  <p className="text-xs text-muted-foreground leading-relaxed mt-0.5">
                    {g.meaning}
                  </p>
                </div>
              ))}
              <p className="text-xs text-warning pt-1">
                This app is educational practice only — not financial advice, and
                not a real brokerage.
              </p>
            </CardContent>
          ) : null}
        </Card>
      </main>
    </AppShell>
  );
}

function pnlSub(eq: number, start: number, mult: number, uPnl: number) {
  const d = eq - start;
  if (Math.abs(d) < 0.005) return `Same as start · ${mult.toFixed(2)}×`;
  return `${d >= 0 ? "Up" : "Down"} ${formatUsd(Math.abs(d))} vs start · open P/L ${formatUsd(uPnl)}`;
}

function EmptyOwn() {
  return (
    <div className="rounded-lg border border-dashed border-border px-4 py-6 text-center">
      <p className="text-sm font-medium">Nothing invested yet</p>
      <p className="mt-1 text-xs text-muted-foreground max-w-sm mx-auto leading-relaxed">
        All practice money is still cash. When the robot finds something it likes,
        a company name will appear here.
      </p>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  sub,
  accent,
}: {
  icon: React.ReactNode;
  label: React.ReactNode;
  value: string;
  sub: string;
  accent?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border px-3.5 py-3.5",
        accent
          ? "border-success/40 bg-success/10"
          : "border-border bg-surface",
      )}
    >
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className="text-muted-foreground">{icon}</span>
        <span className="font-medium">{label}</span>
      </div>
      <p
        className="mt-1.5 text-2xl font-semibold tabular tracking-tight"
        suppressHydrationWarning
      >
        {value}
      </p>
      <p
        className="mt-1 text-xs text-muted-foreground leading-snug"
        suppressHydrationWarning
      >
        {sub}
      </p>
    </div>
  );
}
