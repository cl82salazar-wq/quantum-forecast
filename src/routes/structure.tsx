import { createFileRoute } from "@tanstack/react-router";
import { StructureLab } from "@/components/structure-lab";

export const Route = createFileRoute("/structure")({
  component: StructureLab,
});
