import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@clerk/tanstack-react-start/server";
import { z } from "zod";
import { submitDraft } from "../server/drafts.server";

export const Route = createFileRoute("/api/drafts/$listingId/submit")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { isAuthenticated, userId } = await auth();
        if (!isAuthenticated || !userId) return new Response("Forbidden", { status: 403 });
        if (request.headers.get("origin") !== new URL(request.url).origin)
          return new Response("Forbidden", { status: 403 });
        if (!z.uuid().safeParse(params.listingId).success)
          return new Response("Not found", { status: 404 });
        const result = await submitDraft(params.listingId, userId);
        return new Response(
          result.status === 200
            ? "Submitted"
            : result.status === 400
              ? "Incomplete listing"
              : "Not found or stale",
          { status: result.status, headers: { "Cache-Control": "no-store" } },
        );
      },
    },
  },
});
