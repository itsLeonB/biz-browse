import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { auth } from "@clerk/tanstack-react-start/server";
import { isAdmin } from "../server/auth.server";
import { completePhoto, listPhotos, preparePhoto } from "../server/photos.server";

const uuid = z.uuid();
const body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("prepare"),
    listingId: uuid,
    contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    size: z
      .number()
      .int()
      .min(32)
      .max(5 * 1024 * 1024),
  }),
  z.object({ action: z.literal("complete"), listingId: uuid, uploadId: z.string().max(4096) }),
]);

export const Route = createFileRoute("/api/photos")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const admin = await isAdmin();
        const { isAuthenticated, userId } = await auth();
        if (!admin && (!isAuthenticated || !userId))
          return new Response("Forbidden", { status: 403 });
        const listing = uuid.safeParse(new URL(request.url).searchParams.get("listing"));
        if (!listing.success) return new Response("Invalid listing", { status: 400 });
        const photos = await listPhotos(
          listing.data,
          userId ?? undefined,
          admin,
          new URL(request.url).searchParams.get("version") ?? undefined,
        );
        return photos
          ? Response.json(photos, { headers: { "Cache-Control": "no-store" } })
          : new Response("Not found", { status: 404 });
      },
      POST: async ({ request }) => {
        const admin = await isAdmin();
        const { isAuthenticated, userId } = await auth();
        if (!isAuthenticated || !userId) return new Response("Forbidden", { status: 403 });
        if (request.headers.get("origin") !== new URL(request.url).origin)
          return new Response("Forbidden", { status: 403 });
        if (
          request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
            "application/json" ||
          !request.body
        )
          return new Response("Invalid request", { status: 400 });
        const reader = request.body.getReader();
        const decoder = new TextDecoder();
        let text = "";
        let length = 0;
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          length += value.length;
          if (length > 8192) {
            await reader.cancel();
            return new Response("Invalid request", { status: 400 });
          }
          text += decoder.decode(value, { stream: true });
        }
        let data: unknown;
        try {
          data = JSON.parse(text + decoder.decode());
        } catch {
          return new Response("Invalid request", { status: 400 });
        }
        const parsed = body.safeParse(data);
        if (!parsed.success) return new Response("Invalid request", { status: 400 });
        const input = parsed.data;
        const result =
          input.action === "prepare"
            ? await preparePhoto(
                input.listingId,
                input.contentType,
                input.size,
                userId,
                admin,
                request.url,
              )
            : await completePhoto(input.listingId, input.uploadId, userId, admin, request.url);
        if (!result) return new Response("Invalid photo", { status: 400 });
        return Response.json(typeof result === "string" ? { id: result } : result, {
          headers: { "Cache-Control": "no-store" },
        });
      },
    },
  },
});
