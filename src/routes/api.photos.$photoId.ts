import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { auth } from "@clerk/tanstack-react-start/server";
import { isAdmin } from "../server/auth.server";
import { deletePhoto, readPhoto } from "../server/photos.server";

export const Route = createFileRoute("/api/photos/$photoId")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const admin = await isAdmin();
        const { userId } = await auth();
        if (!z.uuid().safeParse(params.photoId).success)
          return new Response("Not found", { status: 404 });
        const photo = await readPhoto(params.photoId, admin, userId ?? undefined);
        return photo
          ? new Response(photo.body, {
              headers: {
                "Content-Type": photo.contentType,
                "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff",
              },
            })
          : new Response(admin ? "Not found" : "Forbidden", { status: admin ? 404 : 403 });
      },
      DELETE: async ({ request, params }) => {
        const admin = await isAdmin();
        const { isAuthenticated, userId } = await auth();
        if (!admin && (!isAuthenticated || !userId))
          return new Response("Forbidden", { status: 403 });
        if (request.headers.get("origin") !== new URL(request.url).origin)
          return new Response("Forbidden", { status: 403 });
        if (!z.uuid().safeParse(params.photoId).success)
          return new Response("Not found", { status: 404 });
        const result = await deletePhoto(params.photoId, userId ?? undefined, admin);
        if (result === "last-published-photo")
          return Response.json({ code: "LAST_PUBLISHED_PHOTO" }, { status: 409 });
        return result === "deleted" || result === "revision-photo-removed"
          ? new Response(null, { status: 204 })
          : new Response("Not found", { status: 404 });
      },
    },
  },
});
