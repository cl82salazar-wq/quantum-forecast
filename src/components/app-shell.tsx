"use client";

import { Link, useRouterState } from "@tanstack/react-router";
import { Atom, CandlestickChart, EyeOff, Bot, Radio, Flame } from "lucide-react";
import { cn } from "@/lib/utils";
import { UserButton } from "@/lib/auth/gates";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { Button } from "@/components/ui/button";

const NAV = [
  { to: "/", label: "Challenge", icon: Flame },
  { to: "/forecast", label: "Charts", icon: Atom },
  { to: "/trade", label: "Manual", icon: CandlestickChart },
  { to: "/structure", label: "Behind scenes", icon: EyeOff },
  { to: "/agent", label: "Old robot", icon: Bot },
] as const;

function AuthSlot() {
  const { user, isPending } = useCurrentUserState();
  if (isPending) {
    return (
      <div className="h-9 w-20 animate-pulse rounded-md bg-muted" aria-hidden />
    );
  }
  return user ? (
    <UserButton />
  ) : (
    <Button asChild variant="outline" size="sm">
      <Link to="/login">Sign in</Link>
    </Button>
  );
}

export function AppShell({
  children,
  right,
}: {
  children: React.ReactNode;
  right?: React.ReactNode;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  return (
    <div className="min-h-dvh bg-bg text-foreground">
      <header className="sticky top-0 z-40 border-b border-border/80 bg-bg/90 backdrop-blur-md pt-[var(--grok-banner-h,0px)]">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-3 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-elevated">
              <Atom className="h-4 w-4 text-quantum" />
            </div>
            <div className="min-w-0 hidden sm:block">
              <p className="text-sm font-semibold tracking-tight">
                Super Heavy
              </p>
              <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <Radio className="h-3 w-3 text-success" />
                Practice money · robot trades for you
              </p>
            </div>
          </div>

          <nav className="flex items-center gap-0.5 rounded-lg border border-border bg-muted/50 p-0.5">
            {NAV.map(({ to, label, icon: Icon }) => {
              const active =
                to === "/"
                  ? pathname === "/" || pathname.startsWith("/challenge")
                  : pathname.startsWith(to);
              return (
                <Link
                  key={to}
                  to={to}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors sm:px-3 sm:text-sm",
                    active
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden xs:inline sm:inline">{label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            {right}
            <AuthSlot />
          </div>
        </div>
      </header>
      {children}
    </div>
  );
}
