import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { auth } from "@clerk/tanstack-react-start/server";
import { isAdmin } from "../server/auth.server";
import { unpublish } from "../server/publication.server";

export const Route = createFileRoute("/api/drafts/$listingId/unpublish")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const admin = await isAdmin();
        const { isAuthenticated, userId } = await auth();
        if (!admin && (!isAuthenticated || !userId))
          return new Response("Forbidden", { status: 403 });
        if (request.headers.get("origin") !== new URL(request.url).origin)
          return new Response("Forbidden", { status: 403 });
        if (!z.uuid().safeParse(params.listingId).success)
          return new Response("Not found", { status: 404 });
        return (await unpublish(params.listingId, admin ? undefined : userId!))
          ? new Response("Unpublished", { headers: { "Cache-Control": "no-store" } })
          : new Response("Not found or already unpublished", { status: 409 });
      },
    },
  },
});
