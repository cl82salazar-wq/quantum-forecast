import { createFileRoute } from "@tanstack/react-router";
import { ForecastDashboard } from "@/components/forecast-dashboard";

export const Route = createFileRoute("/forecast")({
  component: ForecastDashboard,
});
