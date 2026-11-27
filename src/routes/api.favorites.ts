import { auth } from "@clerk/tanstack-react-start/server";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { favorites, setFavorite } from "../server/favorites.server";

const input = z.strictObject({ id: z.uuid(), saved: z.boolean() });
export const Route = createFileRoute("/api/favorites")({
  server: {
    handlers: {
      GET: async () => {
        const { isAuthenticated, userId } = await auth();
        if (!isAuthenticated || !userId) return new Response("Unauthorized", { status: 401 });
        return Response.json(await favorites(userId), { headers: { "Cache-Control": "no-store" } });
      },
      POST: async ({ request }) => {
        const { isAuthenticated, userId } = await auth();
        if (!isAuthenticated || !userId) return new Response("Unauthorized", { status: 401 });
        if (
          request.headers.get("origin") !== new URL(request.url).origin ||
          !request.headers.get("content-type")?.startsWith("application/json")
        )
          return new Response("Forbidden", { status: 403 });
        const body = await request.json().catch(() => null);
        const parsed = input.safeParse(body);
        if (!parsed.success) return new Response("Invalid request", { status: 400 });
        if (!(await setFavorite(userId, parsed.data.id, parsed.data.saved)))
          return new Response("Not found", { status: 404 });
        return Response.json(
          { saved: parsed.data.saved },
          { headers: { "Cache-Control": "no-store" } },
        );
      },
    },
  },
});
