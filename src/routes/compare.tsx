import { createFileRoute } from "@tanstack/react-router";
import { ComparisonView } from "@/components/comparison";

export const Route = createFileRoute("/compare")({ component: ComparisonView });
