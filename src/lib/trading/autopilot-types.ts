import type { AgentDecision } from "./agent";
import type { PaperAccount } from "./paper";
import type { ChallengeConfig, ChallengeMeta } from "./challenge";

export type BoardRow = {
  symbol: string;
  last: number;
  edge: number;
  dayRet: number;
  pathRet: number;
  qmlRet: number;
  label: string;
  pathSignal: string;
  qmlSignal: string;
};

export type AutopilotSnapshot = {
  autonomous: true;
  running: boolean;
  tickCount: number;
  lastTickAt: number | null;
  lastError: string | null;
  statusLine: string;
  account: PaperAccount;
  meta: ChallengeMeta;
  config: ChallengeConfig;
  decisions: AgentDecision[];
  board: BoardRow[];
  equity: number;
};
