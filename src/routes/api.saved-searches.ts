import { auth } from "@clerk/tanstack-react-start/server";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { directorySearchSchema } from "../lib/directory-search";
import { removeSavedSearch, saveSearch, savedSearches } from "../server/saved-searches.server";
import { validDirectoryReferences } from "../server/directory.server";

const createInput = z.strictObject({
  name: z.string().trim().min(1).max(80),
  criteria: directorySearchSchema,
});
const deleteInput = z.strictObject({ id: z.uuid() });
function validMutation(request: Request) {
  return (
    request.headers.get("origin") === new URL(request.url).origin &&
    request.headers.get("content-type")?.startsWith("application/json")
  );
}
export const Route = createFileRoute("/api/saved-searches")({
  server: {
    handlers: {
      GET: async () => {
        const { isAuthenticated, userId } = await auth();
        if (!isAuthenticated || !userId) return new Response("Unauthorized", { status: 401 });
        return Response.json(await savedSearches(userId), {
          headers: { "Cache-Control": "no-store" },
        });
      },
      POST: async ({ request }) => {
        const { isAuthenticated, userId } = await auth();
        if (!isAuthenticated || !userId) return new Response("Unauthorized", { status: 401 });
        if (!validMutation(request)) return new Response("Forbidden", { status: 403 });
        const parsed = createInput.safeParse(await request.json().catch(() => null));
        if (!parsed.success || !(await validDirectoryReferences(parsed.data.criteria)))
          return new Response("Invalid search", { status: 400 });
        const row = await saveSearch(userId, parsed.data.name, parsed.data.criteria);
        if (!row) return new Response("Invalid search", { status: 400 });
        return Response.json(row, { headers: { "Cache-Control": "no-store" } });
      },
      DELETE: async ({ request }) => {
        const { isAuthenticated, userId } = await auth();
        if (!isAuthenticated || !userId) return new Response("Unauthorized", { status: 401 });
        if (!validMutation(request)) return new Response("Forbidden", { status: 403 });
        const parsed = deleteInput.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return new Response("Invalid search", { status: 400 });
        if (!(await removeSavedSearch(userId, parsed.data.id)))
          return new Response("Not found", { status: 404 });
        return Response.json({ removed: true }, { headers: { "Cache-Control": "no-store" } });
      },
    },
  },
});
