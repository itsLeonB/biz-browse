import { auth } from "@clerk/tanstack-react-start/server";
import { createFileRoute } from "@tanstack/react-router";
import { profile } from "../server/profiles.server";

export const Route = createFileRoute("/api/profile")({
  server: {
    handlers: {
      GET: async () => {
        const { isAuthenticated, userId } = await auth();
        if (!isAuthenticated || !userId) return new Response("Unauthorized", { status: 401 });
        return Response.json(await profile(userId), { headers: { "Cache-Control": "no-store" } });
      },
      POST: async ({ request }) => {
        const { isAuthenticated, userId } = await auth();
        if (!isAuthenticated || !userId) return new Response("Unauthorized", { status: 401 });
        if (
          request.headers.get("origin") !== new URL(request.url).origin ||
          !request.headers.get("content-type")?.startsWith("application/json")
        )
          return new Response("Forbidden", { status: 403 });
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return new Response("Invalid JSON", { status: 400 });
        }
        if (
          !body ||
          typeof body !== "object" ||
          !("active" in body) ||
          (body.active !== "buyer" && body.active !== "seller")
        )
          return new Response("Invalid profile", { status: 400 });
        return Response.json(await profile(userId, body.active), {
          headers: { "Cache-Control": "no-store" },
        });
      },
    },
  },
});
