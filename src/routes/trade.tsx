import { createFileRoute } from "@tanstack/react-router";
import { TradeDesk } from "@/components/trade-desk";

export const Route = createFileRoute("/trade")({
  component: TradeDesk,
});
