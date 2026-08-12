import { createFileRoute } from "@tanstack/react-router";
import { ChallengeConsole } from "@/components/challenge-console";

export const Route = createFileRoute("/challenge")({
  loader: async () => {
    const { ensureAutopilot, getAutopilotSnapshot } = await import(
      "@/lib/trading/autonomous.server"
    );
    ensureAutopilot();
    const s = getAutopilotSnapshot();
    return {
      autopilot: {
        statusLine: s.statusLine,
        tickCount: s.tickCount,
        running: s.running,
      },
    };
  },
  component: ChallengeConsole,
});
