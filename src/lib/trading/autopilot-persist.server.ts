/**
 * Persist Super Heavy paper autopilot book across process restarts.
 *
 * MVP: atomic JSON write under data/autopilot-state.json (gitignored).
 * Educational paper trading only — never touches a real brokerage.
 */

import fs from "node:fs";
import path from "node:path";
import type { AgentDecision } from "./agent";
import type { BoardRow } from "./autopilot-types";
import type { ChallengeMeta } from "./challenge";
import type { PaperAccount, Position, LedgerEntry } from "./paper";

export const AUTOPILOT_STATE_VERSION = 1 as const;

export type PersistedAutopilotState = {
  version: typeof AUTOPILOT_STATE_VERSION;
  savedAt: number;
  account: PaperAccount;
  meta: ChallengeMeta;
  decisions: AgentDecision[];
  board: BoardRow[];
  tickCount: number;
  lastTickAt: number | null;
  lastError: string | null;
  statusLine: string;
  seed: number;
};

const STATE_FILENAME = "autopilot-state.json";
const MAX_LEDGER = 200;
const MAX_DECISIONS = 150;
const DEBOUNCE_MS = 400;

function statePath(): string {
  return path.join(process.cwd(), "data", STATE_FILENAME);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function parsePosition(v: unknown): Position | null {
  if (!isRecord(v)) return null;
  if (typeof v.symbol !== "string") return null;
  if (!isFiniteNumber(v.qty) || !isFiniteNumber(v.avgCost) || !isFiniteNumber(v.last)) {
    return null;
  }
  return {
    symbol: v.symbol,
    qty: v.qty,
    avgCost: v.avgCost,
    last: v.last,
  };
}

function parseLedgerEntry(v: unknown): LedgerEntry | null {
  if (!isRecord(v)) return null;
  if (typeof v.id !== "string" || typeof v.type !== "string") return null;
  if (!isFiniteNumber(v.cashDelta) || !isFiniteNumber(v.at) || typeof v.note !== "string") {
    return null;
  }
  if (!["fill", "deposit", "reset", "agent"].includes(v.type)) return null;
  const entry: LedgerEntry = {
    id: v.id,
    type: v.type as LedgerEntry["type"],
    cashDelta: v.cashDelta,
    note: v.note,
    at: v.at,
  };
  if (typeof v.symbol === "string") entry.symbol = v.symbol;
  if (v.side === "buy" || v.side === "sell") entry.side = v.side;
  if (isFiniteNumber(v.qty)) entry.qty = v.qty;
  if (isFiniteNumber(v.price)) entry.price = v.price;
  // exec is optional display detail — drop on restore if present (large / typed)
  return entry;
}

function parseAccount(v: unknown): PaperAccount | null {
  if (!isRecord(v)) return null;
  if (
    !isFiniteNumber(v.cash) ||
    !isFiniteNumber(v.buyingPower) ||
    !isFiniteNumber(v.realizedPnl) ||
    !isFiniteNumber(v.brokerPfofTotal) ||
    !isFiniteNumber(v.createdAt)
  ) {
    return null;
  }
  if (!isRecord(v.positions) || !Array.isArray(v.ledger)) return null;

  const positions: Record<string, Position> = {};
  for (const [sym, pos] of Object.entries(v.positions)) {
    const parsed = parsePosition(pos);
    if (!parsed) continue;
    positions[sym] = { ...parsed, symbol: sym };
  }

  const ledger: LedgerEntry[] = [];
  for (const row of v.ledger) {
    const parsed = parseLedgerEntry(row);
    if (parsed) ledger.push(parsed);
  }

  return {
    cash: v.cash,
    buyingPower: v.buyingPower,
    positions,
    ledger: ledger.slice(-MAX_LEDGER),
    realizedPnl: v.realizedPnl,
    brokerPfofTotal: v.brokerPfofTotal,
    createdAt: v.createdAt,
  };
}

const META_STATUSES = new Set(["idle", "running", "won", "lost", "expired"]);

function parseMeta(v: unknown): ChallengeMeta | null {
  if (!isRecord(v)) return null;
  if (typeof v.active !== "boolean") return null;
  if (v.startedAt !== null && !isFiniteNumber(v.startedAt)) return null;
  if (v.deadlineAt !== null && !isFiniteNumber(v.deadlineAt)) return null;
  if (
    !isFiniteNumber(v.targetEquity) ||
    !isFiniteNumber(v.startCash) ||
    !isFiniteNumber(v.peakEquity) ||
    !isFiniteNumber(v.wins) ||
    !isFiniteNumber(v.losses)
  ) {
    return null;
  }
  if (typeof v.status !== "string" || !META_STATUSES.has(v.status)) return null;
  return {
    active: v.active,
    startedAt: v.startedAt as number | null,
    deadlineAt: v.deadlineAt as number | null,
    targetEquity: v.targetEquity,
    startCash: v.startCash,
    peakEquity: v.peakEquity,
    wins: v.wins,
    losses: v.losses,
    status: v.status as ChallengeMeta["status"],
  };
}

function parseBoardRow(v: unknown): BoardRow | null {
  if (!isRecord(v) || typeof v.symbol !== "string") return null;
  if (
    !isFiniteNumber(v.last) ||
    !isFiniteNumber(v.edge) ||
    !isFiniteNumber(v.dayRet) ||
    !isFiniteNumber(v.pathRet) ||
    !isFiniteNumber(v.qmlRet)
  ) {
    return null;
  }
  if (
    typeof v.label !== "string" ||
    typeof v.pathSignal !== "string" ||
    typeof v.qmlSignal !== "string"
  ) {
    return null;
  }
  return {
    symbol: v.symbol,
    last: v.last,
    edge: v.edge,
    dayRet: v.dayRet,
    pathRet: v.pathRet,
    qmlRet: v.qmlRet,
    label: v.label,
    pathSignal: v.pathSignal,
    qmlSignal: v.qmlSignal,
  };
}

/** Lightweight decision restore — keep trade history without requiring full exec shapes. */
function parseDecision(v: unknown): AgentDecision | null {
  if (!isRecord(v)) return null;
  if (!isFiniteNumber(v.at) || typeof v.symbol !== "string") return null;
  if (v.action !== "buy" && v.action !== "sell" && v.action !== "hold") return null;
  if (
    typeof v.reason !== "string" ||
    typeof v.pathSignal !== "string" ||
    typeof v.qmlSignal !== "string" ||
    typeof v.consensus !== "string"
  ) {
    return null;
  }
  const d: AgentDecision = {
    at: v.at,
    symbol: v.symbol,
    action: v.action,
    reason: v.reason,
    pathSignal: v.pathSignal as AgentDecision["pathSignal"],
    qmlSignal: v.qmlSignal as AgentDecision["qmlSignal"],
    consensus: v.consensus,
  };
  if (isFiniteNumber(v.qty)) d.qty = v.qty;
  if (typeof v.skipped === "string") d.skipped = v.skipped;
  if (typeof v.grokNote === "string") d.grokNote = v.grokNote;
  return d;
}

export function loadPersistedAutopilot(): PersistedAutopilotState | null {
  const file = statePath();
  try {
    if (!fs.existsSync(file)) return null;
    const raw = fs.readFileSync(file, "utf8");
    const data: unknown = JSON.parse(raw);
    if (!isRecord(data) || data.version !== AUTOPILOT_STATE_VERSION) return null;

    const account = parseAccount(data.account);
    const meta = parseMeta(data.meta);
    if (!account || !meta) return null;
    if (!isFiniteNumber(data.tickCount) || !isFiniteNumber(data.seed)) return null;
    if (data.lastTickAt !== null && !isFiniteNumber(data.lastTickAt)) return null;
    if (data.lastError !== null && typeof data.lastError !== "string") return null;
    if (typeof data.statusLine !== "string") return null;

    const decisions: AgentDecision[] = [];
    if (Array.isArray(data.decisions)) {
      for (const row of data.decisions) {
        const d = parseDecision(row);
        if (d) decisions.push(d);
      }
    }

    const board: BoardRow[] = [];
    if (Array.isArray(data.board)) {
      for (const row of data.board) {
        const b = parseBoardRow(row);
        if (b) board.push(b);
      }
    }

    return {
      version: AUTOPILOT_STATE_VERSION,
      savedAt: isFiniteNumber(data.savedAt) ? data.savedAt : Date.now(),
      account,
      meta,
      decisions: decisions.slice(0, MAX_DECISIONS),
      board: board.slice(0, 12),
      tickCount: data.tickCount,
      lastTickAt: data.lastTickAt as number | null,
      lastError: data.lastError as string | null,
      statusLine: data.statusLine,
      seed: data.seed,
    };
  } catch (err) {
    console.warn(
      "[autopilot-persist] failed to load state:",
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}

function slimForDisk(state: Omit<PersistedAutopilotState, "version" | "savedAt">): PersistedAutopilotState {
  const account: PaperAccount = {
    ...state.account,
    ledger: state.account.ledger.slice(-MAX_LEDGER),
  };
  return {
    version: AUTOPILOT_STATE_VERSION,
    savedAt: Date.now(),
    account,
    meta: state.meta,
    decisions: state.decisions.slice(0, MAX_DECISIONS),
    board: state.board.slice(0, 12),
    tickCount: state.tickCount,
    lastTickAt: state.lastTickAt,
    lastError: state.lastError,
    statusLine: state.statusLine,
    seed: state.seed,
  };
}

function writeStateSync(state: PersistedAutopilotState): void {
  const dir = path.join(process.cwd(), "data");
  fs.mkdirSync(dir, { recursive: true });
  const file = statePath();
  const tmp = `${file}.${process.pid}.tmp`;
  const payload = JSON.stringify(state, null, 2);
  fs.writeFileSync(tmp, payload, "utf8");
  try {
    fs.renameSync(tmp, file);
  } catch {
    // Windows cannot always rename over an existing file
    fs.copyFileSync(tmp, file);
    fs.unlinkSync(tmp);
  }
}

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let pending: PersistedAutopilotState | null = null;

/** Debounced persist — coalesces rapid tick writes. */
export function schedulePersistAutopilot(
  state: Omit<PersistedAutopilotState, "version" | "savedAt">,
): void {
  pending = slimForDisk(state);
  if (debounceTimer) return;
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    const next = pending;
    pending = null;
    if (!next) return;
    try {
      writeStateSync(next);
    } catch (err) {
      console.warn(
        "[autopilot-persist] failed to save state:",
        err instanceof Error ? err.message : err,
      );
    }
  }, DEBOUNCE_MS);
  if (
    debounceTimer &&
    typeof debounceTimer === "object" &&
    "unref" in debounceTimer
  ) {
    try {
      (debounceTimer as NodeJS.Timeout).unref?.();
    } catch {
      /* ignore */
    }
  }
}

/** Immediate flush (hard reset / process-critical mutations). */
export function persistAutopilotNow(
  state: Omit<PersistedAutopilotState, "version" | "savedAt">,
): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  pending = null;
  try {
    writeStateSync(slimForDisk(state));
  } catch (err) {
    console.warn(
      "[autopilot-persist] failed to save state:",
      err instanceof Error ? err.message : err,
    );
  }
}
