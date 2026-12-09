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

  // PATCH /api/kumbara/pay — group members can toggle ONLY payment status (no amounts/settings)
  if (path === "/api/kumbara/pay") {
    if (req.method !== "PATCH" && req.method !== "POST") {
      return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
    }

    let body = null;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ ok: false, error: "Geçersiz istek." }, 400);
    }

    const { eventId, kind, targetKey, paid } = body || {};
    if (!eventId || !targetKey || (kind !== "family" && kind !== "transfer")) {
      return jsonResponse({ ok: false, error: "Eksik ödeme bilgisi." }, 400);
    }

    try {
      const store = openStore(context);
      const current = await store.get(STORE_KEY, { type: "json" });
      if (!current || !Array.isArray(current.events)) {
        return jsonResponse({ ok: false, error: "Henüz kayıtlı kumbara verisi yok." }, 404);
      }

      const evt = current.events.find((e) => e.id === eventId);
      if (!evt) {
        return jsonResponse({ ok: false, error: "Etkinlik bulunamadı." }, 404);
      }
      if (evt.lockMemberPayments) {
        return jsonResponse(
          { ok: false, error: "Bu etkinlikte ödeme işaretleme yönetici tarafından kilitlenmiş." },
          403
        );
      }

      const nextVal = Boolean(paid);
      if (kind === "family") {
        evt.paidMap = evt.paidMap || {};
        evt.paidMap[targetKey] = nextVal;
      } else {
        evt.transferPaidMap = evt.transferPaidMap || {};
        evt.transferPaidMap[targetKey] = nextVal;
      }

      current.updatedAt = new Date().toISOString();
      await store.setJSON(STORE_KEY, current);
      return jsonResponse({ ok: true, updatedAt: current.updatedAt, data: current });
    } catch (err) {
      console.error("Blobs payment toggle error:", err);
      return jsonResponse({ ok: false, error: "Ödeme durumu kaydedilemedi." }, 500);
    }
  }

  // POST / DELETE /api/kumbara/settlement — record or undo a partial/full settlement payment on Overview
  if (path === "/api/kumbara/settlement") {
    if (req.method !== "POST" && req.method !== "DELETE") {
      return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
    }

    let body = null;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ ok: false, error: "Geçersiz istek." }, 400);
    }

    const providedPin = req.headers.get("x-admin-pin") || "";
    const pinCheck = providedPin ? verifyPin(providedPin) : { valid: false };
    const isAdmin = Boolean(pinCheck.valid);

    try {
      const store = openStore(context);
      const current = await store.get(STORE_KEY, { type: "json" });
      if (!current || !Array.isArray(current.events)) {
        return jsonResponse({ ok: false, error: "Henüz kayıtlı kumbara verisi yok." }, 404);
      }

      current.settlementPayments = Array.isArray(current.settlementPayments)
        ? current.settlementPayments
        : [];

      if (req.method === "POST") {
        if (current.lockOverviewPayments && !isAdmin) {
          return jsonResponse(
            { ok: false, error: "Ödeme girişi yönetici tarafından kilitlenmiş." },
            403
          );
        }

        const fromId = String(body?.fromId || "").trim();
        const toId = String(body?.toId || "").trim();
        const amount = Math.round((Number(body?.amount) + Number.EPSILON) * 100) / 100;
        const note = String(body?.note || "").trim().slice(0, 120);
        const date = String(body?.date || new Date().toISOString().slice(0, 10)).slice(0, 10);

        if (!fromId || !toId || fromId === toId || !Number.isFinite(amount) || amount <= 0) {
          return jsonResponse({ ok: false, error: "Geçerli bir ödeme tutarı ve aile seçin." }, 400);
        }

        const entry = {
          id:
            String(body?.id || "").trim() ||
            `sp-${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`,
          fromId,
          toId,
          amount,
          date,
          note,
          createdAt: Date.now()
        };

        current.settlementPayments.unshift(entry);
        current.updatedAt = new Date().toISOString();
        await store.setJSON(STORE_KEY, current);
        return jsonResponse({ ok: true, entry, updatedAt: current.updatedAt, data: current });
      }

      // DELETE — undo a payment by id (ADMIN ONLY for all current & future users)
      if (!isAdmin) {
        return jsonResponse(
          { ok: false, error: "Ödeme geri alma işlemini yalnızca yönetici yapabilir." },
          401
        );
      }

      const paymentId = String(body?.paymentId || "").trim();
      if (!paymentId) {
        return jsonResponse({ ok: false, error: "Silinecek ödeme ID eksik." }, 400);
      }
      const beforeLen = current.settlementPayments.length;
      current.settlementPayments = current.settlementPayments.filter((p) => p.id !== paymentId);
      if (current.settlementPayments.length === beforeLen) {
        return jsonResponse({ ok: false, error: "Ödeme kaydı bulunamadı." }, 404);
      }

      current.updatedAt = new Date().toISOString();
      await store.setJSON(STORE_KEY, current);
      return jsonResponse({ ok: true, updatedAt: current.updatedAt, data: current });
    } catch (err) {
      console.error("Blobs settlement payment error:", err);
      return jsonResponse({ ok: false, error: "Ödeme işlemi kaydedilemedi." }, 500);
    }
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
      settlementPayments: Array.isArray(body.settlementPayments) ? body.settlementPayments : [],
      lockOverviewPayments: Boolean(body.lockOverviewPayments),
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
  path: ["/api/kumbara", "/api/kumbara/auth", "/api/kumbara/pay", "/api/kumbara/settlement"]
};
