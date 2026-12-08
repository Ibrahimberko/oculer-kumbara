import { getStore } from "@netlify/blobs";
import { createHash, timingSafeEqual } from "node:crypto";

const STORE_KEY = "kumbara-state-v1";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0"
    }
  });
}

function getExpectedPin() {
  return (Netlify.env.get("KUMBARA_ADMIN_PIN") || "").trim();
}

function verifyPin(providedPin) {
  const expected = getExpectedPin();
  if (!expected) {
    return { configured: false, valid: false };
  }
  const supplied = String(providedPin || "").trim();
  if (!supplied) {
    return { configured: true, valid: false };
  }
  const a = createHash("sha256").update(supplied).digest();
  const b = createHash("sha256").update(expected).digest();
  return { configured: true, valid: timingSafeEqual(a, b) };
}

function openStore(context) {
  const isProd = !context?.deploy?.context || context.deploy.context === "production";
  const storeName = isProd ? "oculer-kumbara" : "oculer-kumbara-preview";
  return getStore({ name: storeName, consistency: "strong" });
}

export default async (req, context) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");

  // POST /api/kumbara/auth — verify admin PIN
  if (path === "/api/kumbara/auth") {
    if (req.method !== "POST") {
      return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
    }
    let body = {};
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ ok: false, error: "Geçersiz istek" }, 400);
    }

    const check = verifyPin(body?.pin);
    if (!check.configured) {
      return jsonResponse(
        { ok: false, error: "Sunucuda KUMBARA_ADMIN_PIN ortam değişkeni henüz ayarlanmamış." },
        503
      );
    }
    if (!check.valid) {
      return jsonResponse({ ok: false, error: "Yönetici PIN kodu hatalı." }, 401);
    }
    return jsonResponse({ ok: true });
  }

  // GET /api/kumbara — public read-only live state
  if (req.method === "GET") {
    try {
      const store = openStore(context);
      const data = await store.get(STORE_KEY, { type: "json" });
      return jsonResponse({
        ok: true,
        initialized: Boolean(data),
        data: data || null
      });
    } catch (err) {
      console.error("Blobs read error:", err);
      return jsonResponse({ ok: false, error: "Veriler okunamadı." }, 500);
    }
  }

  // PUT /api/kumbara — admin-authenticated live save
  if (req.method === "PUT") {
    const providedPin = req.headers.get("x-admin-pin") || "";
    const check = verifyPin(providedPin);
    if (!check.configured) {
      return jsonResponse(
        { ok: false, error: "Sunucuda KUMBARA_ADMIN_PIN ortam değişkeni henüz ayarlanmamış." },
        503
      );
    }
    if (!check.valid) {
      return jsonResponse({ ok: false, error: "Yetkisiz işlem: Yönetici PIN kodu geçersiz." }, 401);
    }

    let body = null;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ ok: false, error: "Geçersiz JSON verisi." }, 400);
    }

    if (
      !body ||
      !Array.isArray(body.families) ||
      !Array.isArray(body.events) ||
      body.events.length === 0
    ) {
      return jsonResponse({ ok: false, error: "Eksik veya hatalı kumbara verisi." }, 400);
    }

    const payload = {
      families: body.families,
      events: body.events,
      activeEventId: body.activeEventId || body.events[0].id,
      updatedAt: new Date().toISOString()
    };

    try {
      const store = openStore(context);
      await store.setJSON(STORE_KEY, payload);
      return jsonResponse({ ok: true, updatedAt: payload.updatedAt });
    } catch (err) {
      console.error("Blobs write error:", err);
      return jsonResponse({ ok: false, error: "Buluta kaydedilemedi." }, 500);
    }
  }

  return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
};

export const config = {
  path: ["/api/kumbara", "/api/kumbara/auth"]
};
