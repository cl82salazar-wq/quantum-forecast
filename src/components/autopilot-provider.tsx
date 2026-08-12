"use client";

/**
 * Global Super Heavy autopilot sync.
 * Mount once in the app root. Boots server-side autonomous trading on first
 * poll and mirrors state into the zustand store. No user action required.
 */

import { useEffect, useRef } from "react";
import { getAutopilotState } from "@/lib/trading/autopilot-api";
import { useTradingStore } from "@/lib/trading/store";

const POLL_MS = 4_000;

export function AutopilotProvider({ children }: { children: React.ReactNode }) {
  const setAccount = useTradingStore((s) => s.setAccount);
  const setChallengeMeta = useTradingStore((s) => s.setChallengeMeta);
  const setChallenge = useTradingStore((s) => s.setChallenge);
  const setLastExec = useTradingStore((s) => s.setLastExec);
  const hydrated = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    async function poll() {
      try {
        const snap = await getAutopilotState();
        if (cancelled) return;

        setAccount(snap.account);
        setChallengeMeta(snap.meta);
        setChallenge(snap.config);

        // Mirror decisions (server is source of truth)
        useTradingStore.setState({
          decisions: snap.decisions,
        });

        const lastFill = snap.decisions.find((d) => d.exec)?.exec ?? null;
        if (lastFill) setLastExec(lastFill);

        // Stash board + status for UI consumers
        if (typeof window !== "undefined") {
          (
            window as unknown as {
              __superHeavyAutopilot?: typeof snap;
            }
          ).__superHeavyAutopilot = snap;
          window.dispatchEvent(
            new CustomEvent("superheavy-autopilot", { detail: snap }),
          );
        }

        hydrated.current = true;
      } catch {
        /* keep polling */
      }
    }

    void poll();
    timer = setInterval(() => {
      void poll();
    }, POLL_MS);

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [setAccount, setChallengeMeta, setChallenge, setLastExec]);

  return <>{children}</>;
}
