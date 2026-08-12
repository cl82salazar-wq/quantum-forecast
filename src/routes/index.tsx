import { createFileRoute } from "@tanstack/react-router";
import { ChallengeConsole } from "@/components/challenge-console";

export const Route = createFileRoute("/")({
  // Server loader boots the autonomous desk on first visit (no click, no client wait)
  loader: async () => {
    const { ensureAutopilot, getAutopilotSnapshot } = await import(
      "@/lib/trading/autonomous.server"
    );
    ensureAutopilot();
    // Don't block HTML forever on a full market tick — loop already fires async
    return {
      autopilot: {
        statusLine: getAutopilotSnapshot().statusLine,
        tickCount: getAutopilotSnapshot().tickCount,
        running: getAutopilotSnapshot().running,
      },
    };
  },
  component: Home,
});

/** Super Heavy autonomous desk — server-driven paper trading */
function Home() {
  return <ChallengeConsole />;
}
