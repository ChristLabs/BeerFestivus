import { getStore } from "@netlify/blobs";

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

export default async (request) => {
  try {
    if (request.method !== "GET") {
      return json(405, { ok: false, error: "Method Not Allowed" });
    }

    const url = new URL(request.url);
    const key = (url.searchParams.get("key") || "").trim();
    if (!key) return json(400, { ok: false, error: "Missing key" });

    const store = getStore("beerfest");
    const blobKey = `profiles/${key.toLowerCase()}.json`;

    const data = await store.getJSON(blobKey).catch(() => null);

    if (!data) {
      return json(200, {
        ok: true,
        key,
        profile: { v: 1, favorites: {}, drank: {}, updatedAt: null },
        found: false,
      });
    }

    return json(200, {
      ok: true,
      key,
      profile: {
        v: 1,
        favorites: data.favorites ?? {},
        drank: data.drank ?? {},
        updatedAt: data.updatedAt ?? null,
      },
      found: true,
    });
  } catch (e) {
    return json(500, { ok: false, error: "Server error" });
  }
};
