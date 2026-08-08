import { createFileRoute } from "@tanstack/react-router";
import { AgentConsole } from "@/components/agent-console";

export const Route = createFileRoute("/agent")({
  component: AgentConsole,
});
