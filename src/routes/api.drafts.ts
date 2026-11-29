import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@clerk/tanstack-react-start/server";
import { isAdmin } from "../server/auth.server";
import { draftSchema, getDrafts, saveDraft } from "../server/drafts.server";

export const Route = createFileRoute("/api/drafts")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const admin = await isAdmin();
        const { isAuthenticated, userId } = await auth();
        const sellerScope = new URL(request.url).searchParams.get("scope") === "seller";
        if ((!admin || sellerScope) && (!isAuthenticated || !userId))
          return new Response("Forbidden", { status: 403 });
        return Response.json(await getDrafts(admin && !sellerScope ? undefined : userId!), {
          headers: { "Cache-Control": "no-store" },
        });
      },
      POST: async ({ request }) => {
        const admin = await isAdmin();
        const { isAuthenticated, userId } = await auth();
        if (!admin && (!isAuthenticated || !userId))
          return new Response("Forbidden", { status: 403 });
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
        const result = draftSchema.safeParse(body);
        if (!result.success) return new Response("Invalid draft", { status: 400 });
        const sellerOwned =
          typeof body === "object" &&
          body !== null &&
          "sellerOwned" in body &&
          body.sellerOwned === true;
        const saved = await saveDraft(result.data, admin && !sellerOwned ? undefined : userId!);
        return saved.status === 200
          ? Response.json({ id: saved.id }, { headers: { "Cache-Control": "no-store" } })
          : new Response(saved.status === 400 ? "Incomplete listing" : "Not found", {
              status: saved.status,
            });
      },
    },
  },
});
