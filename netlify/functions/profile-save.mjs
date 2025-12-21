import { getStore } from "@netlify/blobs";

function json(statusCode, body) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
    body: JSON.stringify(body),
  };
}

export default async (request) => {
  try {
    if (request.method !== "POST") {
      return json(405, { ok: false, error: "Method Not Allowed" });
    }

    const url = new URL(request.url);
    const key = (url.searchParams.get("key") || "").trim();
    if (!key) return json(400, { ok: false, error: "Missing key" });

    const data = await request.json().catch(() => null);
    if (!data || typeof data !== "object") {
      return json(400, { ok: false, error: "Invalid JSON body" });
    }

    const payload = {
      v: 1,
      favorites: data.favorites && typeof data.favorites === "object" ? data.favorites : {},
      drank: data.drank && typeof data.drank === "object" ? data.drank : {},
      updatedAt: new Date().toISOString(),
    };

    const store = getStore("beerfest");
    const blobKey = `profiles/${key.toLowerCase()}.json`;

    await store.setJSON(blobKey, payload);

    return json(200, { ok: true, key, updatedAt: payload.updatedAt });
  } catch (e) {
    return json(500, { ok: false, error: "Server error" });
  }
};
