import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  createAccount,
  placeMarketOrder,
  type PaperAccount,
  DEFAULT_CASH,
} from "./paper";
import {
  DEFAULT_AGENT_CONFIG,
  type AgentConfig,
  type AgentDecision,
} from "./agent";
import type { ExecutionReport } from "./microstructure";

type TradingState = {
  account: PaperAccount;
  agent: AgentConfig;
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
  setAgent: (p: Partial<AgentConfig>) => void;
  pushDecision: (d: AgentDecision) => void;
  setLastExec: (e: ExecutionReport | null) => void;
};

export const useTradingStore = create<TradingState>()(
  persist(
    (set, get) => ({
      account: createAccount(DEFAULT_CASH),
      agent: DEFAULT_AGENT_CONFIG,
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
        }),
      setAgent: (p) => set({ agent: { ...get().agent, ...p } }),
      pushDecision: (d) =>
        set({ decisions: [d, ...get().decisions].slice(0, 100) }),
      setLastExec: (lastExec) => set({ lastExec }),
    }),
    {
      name: "quantum-forecast-paper-v1",
      partialize: (s) => ({
        account: s.account,
        agent: s.agent,
        decisions: s.decisions.slice(0, 40),
      }),
    },
  ),
);
