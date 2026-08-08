"use client";

import { AppShell } from "@/components/app-shell";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { WHOLESALERS } from "@/lib/trading/microstructure";
import {
  Building2,
  EyeOff,
  Layers,
  Banknote,
  GitBranch,
  ShieldAlert,
} from "lucide-react";

const HIDDEN = [
  {
    icon: Banknote,
    title: "Payment for Order Flow (PFOF)",
    whyHide:
      "Commission-free is a marketing front. Brokers are paid by wholesalers for your order stream. Showing the rebate makes “free” look conflicted.",
    whatItIs:
      "Wholesalers pay brokers ~fractions of a penny per share to internalize retail marketable orders instead of sending them to lit exchanges.",
    research:
      "SEC cases and academic work (e.g. Fed FEDS 2024-080) document routing competition among wholesalers and E/Q (execution quality) tradeoffs. Robinhood’s 606 reports historically concentrate flow at Citadel + Virtu.",
  },
  {
    icon: Building2,
    title: "Wholesaler internalization",
    whyHide:
      "Users think “the market” is the exchange. Most retail marketables never touch the public limit order book.",
    whatItIs:
      "Principal trading firms fill you from their own book, often at or better than NBBO, while capturing residual half-spread.",
    research:
      "Industry estimates put large shares of retail volume through a handful of wholesalers; concentration (HHI) has risen over time.",
  },
  {
    icon: EyeOff,
    title: "Dark pools / ATS & non-displayed liquidity",
    whyHide:
      "NBBO looks complete in the app quote strip. Odd lots, hidden orders, and ATS midpoint interest are invisible — so “price improvement vs NBBO” can overstate quality.",
    whatItIs:
      "Unlit venues match buyers and sellers without pre-trade display. Midpoint crosses can be better than exchange touch, but access and size are uneven.",
    research:
      "Former SEC Chair Gensler noted large shares of trading interest off lit markets; NBBO excludes dark and much wholesale activity.",
  },
  {
    icon: Layers,
    title: "Effective spread vs quoted spread",
    whyHide:
      "Apps celebrate “price improvement.” They rarely show mid-point slippage, effective half-spread, or opportunity cost vs dark mid.",
    whatItIs:
      "Quoted spread = ask−bid. Effective spread uses your actual fill vs mid at arrival. That is the real transaction cost.",
    research:
      "Rule 605 reports are designed for this transparency; retail UIs almost never render them trade-by-trade.",
  },
  {
    icon: GitBranch,
    title: "Order routing algorithms",
    whyHide:
      "Routing is a competitive secret and a negotiation lever with wholesalers. Per-trade venue disclosure would expose economics.",
    whatItIs:
      "Brokers score venues on historical fill quality, speed, size guarantees — and PFOF — then route predictively, not purely “best price this millisecond.”",
    research:
      "Disclosure-gap literature (e.g. UChicago Business Law Review) notes brokers lack full peer E/Q and have little incentive to publish wholesaler-level stats.",
  },
  {
    icon: ShieldAlert,
    title: "Adverse selection / toxic flow",
    whyHide:
      "Wholesalers segment flow quality. Retail is often less informed; that is why PFOF exists. Showing toxicity models would scare casual traders.",
    whatItIs:
      "If your order correlates with short-horizon moves against the liquidity provider, you pay more (worse PI). Size and urgency raise toxicity.",
    research:
      "Market-maker inventory and adverse-selection models are standard microstructure; retail apps never expose the score.",
  },
];

export function StructureLab() {
  return (
    <AppShell>
      <main className="mx-auto max-w-7xl space-y-6 px-3 py-4 sm:px-6 sm:py-6">
        <section className="space-y-2">
          <Badge variant="outline">Market structure research</Badge>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            What Robinhood-style apps are not showing you
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
            Retail brokers optimized for zero friction and zero commissions.
            That product shape is rational: PFOF and wholesaler relationships
            fund the app, while a simple Buy/Sell ticket maximizes conversion.
            Below are the entities that live outside the public square of the
            consumer UI — implemented as simulations in the Trade tab after
            every fill.
          </p>
        </section>

        <Card>
          <CardHeader>
            <CardTitle>Why the product looks the way it does</CardTitle>
            <CardDescription>
              Design goals of commission-free mobile brokers
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 text-sm text-muted-foreground">
            <div className="rounded-lg border border-border p-3">
              <p className="font-medium text-foreground">Frictionless order ticket</p>
              <p className="mt-1">
                Market buy/sell with share count. No venue, no limit
                instructions by default — because routing is already sold
                wholesale.
              </p>
            </div>
            <div className="rounded-lg border border-border p-3">
              <p className="font-medium text-foreground">Equity hero number</p>
              <p className="mt-1">
                One big portfolio total. Trains attention on PnL emotion, not
                execution quality or half-spread costs.
              </p>
            </div>
            <div className="rounded-lg border border-border p-3">
              <p className="font-medium text-foreground">“$0 commission”</p>
              <p className="mt-1">
                True as a line item. Incomplete as an economic statement —
                spreads, PFOF, and mid slippage remain.
              </p>
            </div>
            <div className="rounded-lg border border-border p-3">
              <p className="font-medium text-foreground">Price improvement badge</p>
              <p className="mt-1">
                Compared to NBBO touch. Omits unlit liquidity and residual
                value retained by wholesaler + broker.
              </p>
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-4 md:grid-cols-2">
          {HIDDEN.map((h) => (
            <Card key={h.title}>
              <CardHeader>
                <CardTitle className="flex items-start gap-2 text-base">
                  <h.icon className="mt-0.5 h-4 w-4 shrink-0 text-quantum" />
                  {h.title}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm text-muted-foreground leading-relaxed">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-foreground/80">
                    What it is
                  </p>
                  <p className="mt-1">{h.whatItIs}</p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-foreground/80">
                    Why apps hide it
                  </p>
                  <p className="mt-1">{h.whyHide}</p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-foreground/80">
                    Research note
                  </p>
                  <p className="mt-1">{h.research}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Wholesaler landscape (illustrative shares)</CardTitle>
            <CardDescription>
              Relative weights used in this app’s router — not live market
              share
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {WHOLESALERS.map((w) => (
              <div key={w.id} className="flex items-center gap-3">
                <p className="w-40 shrink-0 text-sm font-medium sm:w-48">
                  {w.name}
                </p>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-quantum/80"
                    style={{ width: `${w.shareHint * 100}%` }}
                  />
                </div>
                <span className="w-12 text-right text-xs tabular text-muted-foreground">
                  {(w.shareHint * 100).toFixed(0)}%
                </span>
              </div>
            ))}
          </CardContent>
        </Card>

        <p className="pb-8 text-center text-xs text-muted-foreground">
          Educational reconstruction only. Not a live SIP/605/606 data feed.
          Not investment advice.
        </p>
      </main>
    </AppShell>
  );
}
