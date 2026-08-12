import { createServerFn } from "@tanstack/react-start";
import type { AutopilotSnapshot } from "./autopilot-types";

/**
 * Poll autonomous paper desk. First call boots the server-side loop.
 * Dynamic import keeps Yahoo + quantum engine off the client bundle.
 */
export const getAutopilotState = createServerFn({ method: "GET" }).handler(
  async (): Promise<AutopilotSnapshot> => {
    const { ensureAutopilot, getAutopilotSnapshot } = await import(
      "./autonomous.server"
    );
    ensureAutopilot();
    return getAutopilotSnapshot();
  },
);

/** Restart $100 book — autopilot keeps running without further input. */
export const resetAutopilot = createServerFn({ method: "POST" }).handler(
  async (): Promise<AutopilotSnapshot> => {
    const { hardResetAutopilot } = await import("./autonomous.server");
    return hardResetAutopilot();
  },
);
