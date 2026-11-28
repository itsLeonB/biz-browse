import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { isAdmin } from "../server/auth.server";
import { reviewDraft } from "../server/drafts.server";

const reviewSchema = z
  .object({
    action: z.enum(["approve", "return"]),
    reason: z.string().max(2000).default(""),
    submissionToken: z.string().min(1).max(100),
  })
  .refine((value) => value.action !== "return" || Boolean(value.reason.trim()));

export const Route = createFileRoute("/api/drafts/$listingId/review")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        if (!(await isAdmin())) return new Response("Forbidden", { status: 403 });
        if (
          request.headers.get("origin") !== new URL(request.url).origin ||
          !request.headers.get("content-type")?.startsWith("application/json")
        )
          return new Response("Forbidden", { status: 403 });
        if (!z.uuid().safeParse(params.listingId).success)
          return new Response("Not found", { status: 404 });
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return new Response("Invalid JSON", { status: 400 });
        }
        const input = reviewSchema.safeParse(body);
        if (!input.success)
          return new Response("Review action or reason is invalid", { status: 400 });
        const status = await reviewDraft(
          params.listingId,
          input.data.action,
          input.data.reason,
          input.data.submissionToken,
        );
        return new Response(status === 200 ? "Reviewed" : "Not found, incomplete, or stale", {
          status,
          headers: { "Cache-Control": "no-store" },
        });
      },
    },
  },
});
