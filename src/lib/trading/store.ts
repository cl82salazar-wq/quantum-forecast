import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  createAccount,
  placeMarketOrder,
  type PaperAccount,
  DEFAULT_CASH,
  CHALLENGE_CASH,
} from "./paper";
import {
  DEFAULT_AGENT_CONFIG,
  type AgentConfig,
  type AgentDecision,
} from "./agent";
import type { ExecutionReport } from "./microstructure";
import {
  DEFAULT_CHALLENGE_CONFIG,
  createChallengeMeta,
  startChallengeMeta,
  type ChallengeConfig,
  type ChallengeMeta,
} from "./challenge";

type TradingState = {
  account: PaperAccount;
  agent: AgentConfig;
  challenge: ChallengeConfig;
  challengeMeta: ChallengeMeta;
  decisions: AgentDecision[];
  lastExec: ExecutionReport | null;
  place: (input: {
    symbol: string;
    side: "buy" | "sell";
    qty: number;
    last: number;
    sigmaAnn: number;
  }) => { ok: true } | { ok: false; error: string };
  setAccount: (a: PaperAccount) => void;
  resetAccount: () => void;
  /** Start Super Heavy: $100 book, 2-day clock, wipe prior book */
  startChallenge: () => void;
  setChallengeMeta: (m: ChallengeMeta) => void;
  setChallenge: (p: Partial<ChallengeConfig>) => void;
  setAgent: (p: Partial<AgentConfig>) => void;
  pushDecision: (d: AgentDecision) => void;
  pushDecisions: (ds: AgentDecision[]) => void;
  setLastExec: (e: ExecutionReport | null) => void;
};

export const useTradingStore = create<TradingState>()(
  persist(
    (set, get) => ({
      account: createAccount(DEFAULT_CASH),
      agent: {
        ...DEFAULT_AGENT_CONFIG,
        universe: DEFAULT_CHALLENGE_CONFIG.universe,
        riskPerTrade: 0.15,
      },
      challenge: DEFAULT_CHALLENGE_CONFIG,
      challengeMeta: createChallengeMeta(),
      decisions: [],
      lastExec: null,
      place: (input) => {
        const res = placeMarketOrder({
          account: get().account,
          ...input,
        });
        if (!res.ok) return { ok: false, error: res.error };
        set({ account: res.account, lastExec: res.exec });
        return { ok: true };
      },
      setAccount: (account) => set({ account }),
      resetAccount: () =>
        set({
          account: createAccount(DEFAULT_CASH),
          decisions: [],
          lastExec: null,
          challengeMeta: createChallengeMeta(),
        }),
      startChallenge: () => {
        const cfg = get().challenge;
        set({
          account: createAccount(cfg.startCash || CHALLENGE_CASH),
          decisions: [],
          lastExec: null,
          challengeMeta: startChallengeMeta(cfg),
          agent: {
            ...get().agent,
            enabled: true,
            universe: cfg.universe,
            riskPerTrade: cfg.riskPerTrade,
            intervalSec: cfg.intervalSec,
          },
        });
      },
      setChallengeMeta: (challengeMeta) => set({ challengeMeta }),
      setChallenge: (p) =>
        set({ challenge: { ...get().challenge, ...p } }),
      setAgent: (p) => set({ agent: { ...get().agent, ...p } }),
      pushDecision: (d) =>
        set({ decisions: [d, ...get().decisions].slice(0, 120) }),
      pushDecisions: (ds) =>
        set({
          decisions: [...ds, ...get().decisions].slice(0, 120),
        }),
      setLastExec: (lastExec) => set({ lastExec }),
    }),
    {
      // v3: account/decisions/meta come from server autopilot — do not persist
      // a local paper book that would fight the autonomous desk.
      name: "quantum-forecast-paper-v3-autonomous",
      partialize: (s) => ({
        agent: {
          intervalSec: s.agent.intervalSec,
          grokCommentary: s.agent.grokCommentary,
          universe: s.agent.universe,
          riskPerTrade: s.agent.riskPerTrade,
          enabled: true,
        },
      }),
    },
  ),
);
