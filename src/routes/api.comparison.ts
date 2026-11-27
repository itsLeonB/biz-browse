import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { getPublicComparisonListings } from "../server/publication.server";

const uuid = z.uuid();
export const Route = createFileRoute("/api/comparison")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const raw = new URL(request.url).searchParams.get("ids");
        const ids = raw?.split(",") ?? [];
        if (
          ids.length < 1 ||
          ids.length > 3 ||
          new Set(ids).size !== ids.length ||
          ids.some((id) => !uuid.safeParse(id).success)
        )
          return new Response("Invalid comparison", { status: 400 });
        const listings = await getPublicComparisonListings(ids);
        return Response.json({ listings }, { headers: { "Cache-Control": "no-store" } });
      },
    },
  },
});
