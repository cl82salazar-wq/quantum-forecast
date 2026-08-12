import { createFileRoute } from "@tanstack/react-router";

/**
 * GET /api/autopilot — live autonomous paper desk snapshot (JSON).
 * Boots the server loop on first hit.
 */
export const Route = createFileRoute("/api/autopilot")({
  server: {
    handlers: {
      GET: async () => {
        const { ensureAutopilot, getAutopilotSnapshot } = await import(
          "@/lib/trading/autonomous.server"
        );
        ensureAutopilot();
        // Give the in-flight first tick a moment if book is still empty
        const snap = getAutopilotSnapshot();
        return Response.json(snap, {
          headers: {
            "Cache-Control": "no-store",
          },
        });
      },
    },
  },
});
