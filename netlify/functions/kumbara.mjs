import { createHash, timingSafeEqual } from "node:crypto";
import {
  STORE_KEY,
  openStore,
  getVapidConfig,
  hashEndpoint,
  getSubscriptionsMap,
  saveSubscriptionsMap,
  getIstanbulTodayISO,
  diffDaysISO,
  formatCelebrationDateTR,
  filterStateForViewer,
  sendSinglePush,
  sendPushExcludingMember
} from "./_lib/push-utils.mjs";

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

function getViewerMemberId(req, url) {
  return String(
    req.headers.get("x-member-id") || url.searchParams.get("memberId") || ""
  ).trim();
}

function findMemberInFamilies(families, memberId) {
  for (const fam of families || []) {
    for (const m of fam.members || []) {
      if (m.id === memberId) {
        return { member: m, family: fam };
      }
    }
  }
  return null;
}

export default async (req, context) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");
  const viewerMemberId = getViewerMemberId(req, url);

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

  // GET /api/kumbara/push/config — public VAPID key for browser push subscription
  if (path === "/api/kumbara/push/config") {
    if (req.method !== "GET") {
      return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
    }
    const vapid = getVapidConfig();
    return jsonResponse({
      ok: true,
      configured: vapid.configured,
      publicKey: vapid.publicKey || ""
    });
  }

  // GET /api/kumbara/push/status — how many members have notifications active
  if (path === "/api/kumbara/push/status") {
    if (req.method !== "GET") {
      return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
    }
    try {
      const store = openStore(context);
      const subsMap = await getSubscriptionsMap(store);
      const records = Object.values(subsMap).filter((r) => r && r.subscription?.endpoint && r.memberId);
      const uniqueMemberIds = Array.from(new Set(records.map((r) => r.memberId)));
      const endpoint = url.searchParams.get("endpoint") || "";
      const existing = endpoint ? subsMap[hashEndpoint(endpoint)] : null;
      return jsonResponse({
        ok: true,
        subscribed: Boolean(existing),
        memberId: existing?.memberId || "",
        activeDevicesCount: records.length,
        subscribedMemberIds: uniqueMemberIds
      });
    } catch (err) {
      console.error("Push status error:", err);
      return jsonResponse({ ok: false, error: "Bildirim durumu okunamadı." }, 500);
    }
  }

  // POST / DELETE /api/kumbara/push/subscribe — register/update/remove a device push subscription
  if (path === "/api/kumbara/push/subscribe") {
    if (req.method !== "POST" && req.method !== "DELETE") {
      return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
    }
    let body = null;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ ok: false, error: "Geçersiz istek." }, 400);
    }

    try {
      const store = openStore(context);
      const subsMap = await getSubscriptionsMap(store);

      if (req.method === "DELETE") {
        const endpoint = String(body?.endpoint || "").trim();
        if (!endpoint) {
          return jsonResponse({ ok: false, error: "Abonelik adresi eksik." }, 400);
        }
        const key = hashEndpoint(endpoint);
        if (subsMap[key]) {
          delete subsMap[key];
          await saveSubscriptionsMap(store, subsMap);
        }
        const uniqueMemberIds = Array.from(
          new Set(Object.values(subsMap).filter((r) => r && r.memberId).map((r) => r.memberId))
        );
        return jsonResponse({ ok: true, subscribedMemberIds: uniqueMemberIds });
      }

      const memberId = String(body?.memberId || "").trim();
      const memberName = String(body?.memberName || "").trim().slice(0, 80);
      const familyId = String(body?.familyId || "").trim().slice(0, 80);
      const subscription = body?.subscription;

      if (
        !memberId ||
        !subscription ||
        typeof subscription.endpoint !== "string" ||
        !subscription.endpoint.startsWith("https://") ||
        !subscription.keys?.p256dh ||
        !subscription.keys?.auth
      ) {
        return jsonResponse({ ok: false, error: "Geçersiz kişi veya bildirim aboneliği." }, 400);
      }

      const key = hashEndpoint(subscription.endpoint);
      const prevRecord = subsMap[key] || null;
      const shouldSendCatchup = !prevRecord || prevRecord.memberId !== memberId;

      const cleanSub = {
        endpoint: subscription.endpoint,
        expirationTime: subscription.expirationTime ?? null,
        keys: {
          p256dh: String(subscription.keys.p256dh),
          auth: String(subscription.keys.auth)
        }
      };

      subsMap[key] = {
        id: key,
        memberId,
        memberName,
        familyId,
        subscription: cleanSub,
        updatedAt: new Date().toISOString()
      };

      await saveSubscriptionsMap(store, subsMap);

      // Catch-up: if this is a newly enabled device (or switched to a new person),
      // immediately send upcoming planned celebration reminders (strictly excluding their own birthday!).
      let catchupSent = 0;
      if (shouldSendCatchup) {
        try {
          const current = await store.get(STORE_KEY, { type: "json" });
          const allCelebrations = Array.isArray(current?.celebrations) ? current.celebrations : [];
          if (allCelebrations.length > 0) {
            const now = new Date();
            const todayIso = getIstanbulTodayISO(now);
            const istanbulParts = new Intl.DateTimeFormat("en-GB", {
              timeZone: "Europe/Istanbul",
              hour: "2-digit",
              minute: "2-digit",
              hour12: false
            }).format(now).split(":").map(Number);
            const nowMinutesTR = (istanbulParts[0] || 0) * 60 + (istanbulParts[1] || 0);

            const eligible = allCelebrations
              .filter((cel) => {
                if (!cel || !cel.date) return false;
                // Strict surprise protection: never notify the birthday person
                if (cel.memberId && cel.memberId === memberId) return false;
                const d = diffDaysISO(todayIso, cel.date);
                if (d === null || d < 0) return false;
                // If today and a specific time passed more than 2 hours ago, skip
                if (d === 0 && cel.time && /^\d{2}:\d{2}$/.test(cel.time)) {
                  const [hh, mm] = cel.time.split(":").map(Number);
                  if (nowMinutesTR > hh * 60 + mm + 120) return false;
                }
                return true;
              })
              .map((cel) => ({ cel, daysUntil: diffDaysISO(todayIso, cel.date) }))
              .sort((a, b) => a.daysUntil - b.daysUntil)
              .slice(0, 3);

            for (const { cel, daysUntil } of eligible) {
              const name = cel.memberName || "Doğum Günü";
              const dateLabel = formatCelebrationDateTR(cel.date);
              const timePart = cel.time ? ` · Saat ${cel.time}` : "";
              const notePart = cel.note ? ` — ${cel.note}` : "";
              const surpriseIcon = cel.memberId ? " 🤫" : "";

              let title = `🎂 Yaklaşan Kutlama: ${name}`;
              let bodyText = `${dateLabel}${timePart}${notePart} (${daysUntil} gün kaldı)${surpriseIcon}`;
              if (daysUntil === 0) {
                title = `🎉 Bugün ${name} Kutlama Günü!`;
                bodyText = `${cel.time ? `Saat ${cel.time}` : "Kutlama günü bugün"}${notePart} 🎂${surpriseIcon}`;
              } else if (daysUntil === 1) {
                title = `⏰ Yarın ${name} için Kutlama Var!`;
                bodyText = `${dateLabel}${timePart}${notePart}${surpriseIcon}`;
              }

              await sendSinglePush(cleanSub, {
                title,
                body: bodyText,
                url: "/#celebrations",
                tag: `celebration-${cel.id}-catchup`,
                icon: "/icon-192.png",
                badge: "/badge-ghost-96.png"
              });
              catchupSent += 1;
            }
          }
        } catch (catchupErr) {
          console.error("Push catch-up notification warning:", catchupErr?.message || catchupErr);
        }
      }

      const uniqueMemberIds = Array.from(
        new Set(Object.values(subsMap).filter((r) => r && r.memberId).map((r) => r.memberId))
      );
      return jsonResponse({
        ok: true,
        subscribedMemberIds: uniqueMemberIds,
        activeDevicesCount: Object.keys(subsMap).length,
        catchupSent
      });
    } catch (err) {
      console.error("Push subscribe error:", err);
      return jsonResponse({ ok: false, error: "Bildirim aboneliği kaydedilemedi." }, 500);
    }
  }

  // POST /api/kumbara/push/test — send a test notification ONLY to the caller's own device
  if (path === "/api/kumbara/push/test") {
    if (req.method !== "POST") {
      return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
    }
    let body = null;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ ok: false, error: "Geçersiz istek." }, 400);
    }

    const endpoint = String(body?.endpoint || "").trim();
    if (!endpoint) {
      return jsonResponse({ ok: false, error: "Bu cihazın bildirim aboneliği bulunamadı." }, 400);
    }

    try {
      const store = openStore(context);
      const subsMap = await getSubscriptionsMap(store);
      const key = hashEndpoint(endpoint);
      const record = subsMap[key];
      if (!record || !record.subscription) {
        return jsonResponse({ ok: false, error: "Önce bu cihazda bildirimleri açmalısınız." }, 404);
      }

      const who = record.memberName ? `${record.memberName}, ` : "";
      await sendSinglePush(record.subscription, {
        title: "👻 Öcüler Kumbara — Bildirimler Aktif!",
        body: `${who}doğum günü kutlama hatırlatmaları artık bu telefona düşecek. (Kendi doğum günün sürpriz kalır 🤫)`,
        url: "/",
        tag: "oculer-push-test",
        icon: "/icon-192.png",
        badge: "/badge-ghost-96.png"
      });
      return jsonResponse({ ok: true });
    } catch (err) {
      console.error("Push test error:", err?.statusCode, err?.message || err);
      if (err?.statusCode === 404 || err?.statusCode === 410) {
        try {
          const store = openStore(context);
          const subsMap = await getSubscriptionsMap(store);
          delete subsMap[hashEndpoint(endpoint)];
          await saveSubscriptionsMap(store, subsMap);
        } catch (_) {}
        return jsonResponse(
          { ok: false, error: "Bildirim aboneliğinin süresi dolmuş, lütfen tekrar açın." },
          410
        );
      }
      return jsonResponse({ ok: false, error: "Test bildirimi gönderilemedi." }, 500);
    }
  }

  // POST / DELETE /api/kumbara/celebration — create, update or delete a birthday celebration plan (open to all group members)
  if (path === "/api/kumbara/celebration") {
    if (req.method !== "POST" && req.method !== "DELETE") {
      return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
    }

    let body = null;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ ok: false, error: "Geçersiz istek." }, 400);
    }

    try {
      const store = openStore(context);
      const current = await store.get(STORE_KEY, { type: "json" });
      if (!current || !Array.isArray(current.events)) {
        return jsonResponse({ ok: false, error: "Henüz kayıtlı kumbara verisi yok." }, 404);
      }

      current.celebrations = Array.isArray(current.celebrations) ? current.celebrations : [];

      if (req.method === "DELETE") {
        const celId = String(body?.celebrationId || "").trim();
        if (!celId) {
          return jsonResponse({ ok: false, error: "Silinecek kutlama ID eksik." }, 400);
        }
        const beforeLen = current.celebrations.length;
        current.celebrations = current.celebrations.filter((c) => c.id !== celId);
        if (current.celebrations.length === beforeLen) {
          return jsonResponse({ ok: false, error: "Kutlama kaydı bulunamadı." }, 404);
        }
        current.updatedAt = new Date().toISOString();
        await store.setJSON(STORE_KEY, current);
        return jsonResponse({
          ok: true,
          updatedAt: current.updatedAt,
          data: filterStateForViewer(current, viewerMemberId)
        });
      }

      const celId = String(body?.id || "").trim();
      const memberId = String(body?.memberId || "").trim();
      const date = String(body?.date || "").trim();
      const time = String(body?.time || "").trim().slice(0, 5);
      const note = String(body?.note || "").trim().slice(0, 140);
      const createdByMemberId = String(body?.createdByMemberId || viewerMemberId || "").trim();
      const createdByName = String(body?.createdByName || "").trim().slice(0, 60);

      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return jsonResponse({ ok: false, error: "Geçerli bir kutlama tarihi seçin." }, 400);
      }
      if (time && !/^\d{2}:\d{2}$/.test(time)) {
        return jsonResponse({ ok: false, error: "Geçerli bir saat formatı girin (SS:DD)." }, 400);
      }

      let memberName = String(body?.memberName || "").trim().slice(0, 80);
      let familyId = String(body?.familyId || "").trim();

      if (memberId) {
        const found = findMemberInFamilies(current.families, memberId);
        if (found) {
          memberName = found.member.name;
          familyId = found.family.id;
        }
      }

      if (!memberName) {
        return jsonResponse({ ok: false, error: "Kimin doğum günü kutlanacağını seçin." }, 400);
      }

      const nowIso = new Date().toISOString();
      const existingIdx = celId
        ? current.celebrations.findIndex((c) => c.id === celId)
        : -1;
      const isUpdate = existingIdx >= 0;
      const prev = isUpdate ? current.celebrations[existingIdx] : null;
      const dateChanged = !prev || prev.date !== date;

      const record = {
        id: isUpdate
          ? prev.id
          : `cel-${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`,
        memberId,
        memberName,
        familyId,
        date,
        time,
        note,
        createdByMemberId: prev?.createdByMemberId || createdByMemberId,
        createdByName: prev?.createdByName || createdByName,
        updatedByName: createdByName || prev?.updatedByName || "",
        sentReminders: dateChanged
          ? { created: nowIso }
          : { ...(prev.sentReminders || {}), created: nowIso },
        createdAt: prev?.createdAt || Date.now(),
        updatedAt: nowIso
      };

      if (isUpdate) {
        current.celebrations[existingIdx] = record;
      } else {
        current.celebrations.unshift(record);
      }

      current.celebrations.sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
      current.updatedAt = nowIso;
      await store.setJSON(STORE_KEY, current);

      const dateLabel = formatCelebrationDateTR(record.date);
      const timePart = record.time ? ` · Saat ${record.time}` : "";
      const notePart = record.note ? ` — ${record.note}` : "";
      const surprisePart = record.memberId ? ` 🤫` : "";

      const pushStats = await sendPushExcludingMember(store, {
        excludeMemberId: record.memberId || "",
        title: isUpdate
          ? `🎉 ${record.memberName} Kutlama Planı Güncellendi!`
          : `🎂 ${record.memberName} için Kutlama Günü Belirlendi!`,
        body: `${dateLabel}${timePart}${notePart}${surprisePart}`,
        url: "/#celebrations",
        tag: `celebration-${record.id}-plan`
      });

      return jsonResponse({
        ok: true,
        celebration: record,
        pushStats,
        updatedAt: current.updatedAt,
        data: filterStateForViewer(current, viewerMemberId)
      });
    } catch (err) {
      console.error("Celebration save error:", err);
      return jsonResponse({ ok: false, error: "Kutlama günü kaydedilemedi." }, 500);
    }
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
      return jsonResponse({
        ok: true,
        updatedAt: current.updatedAt,
        data: filterStateForViewer(current, viewerMemberId)
      });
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
        return jsonResponse({
          ok: true,
          entry,
          updatedAt: current.updatedAt,
          data: filterStateForViewer(current, viewerMemberId)
        });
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
      return jsonResponse({
        ok: true,
        updatedAt: current.updatedAt,
        data: filterStateForViewer(current, viewerMemberId)
      });
    } catch (err) {
      console.error("Blobs settlement payment error:", err);
      return jsonResponse({ ok: false, error: "Ödeme işlemi kaydedilemedi." }, 500);
    }
  }

  // GET /api/kumbara — public read-only live state (with viewer-aware surprise filtering)
  if (req.method === "GET") {
    try {
      const store = openStore(context);
      const data = await store.get(STORE_KEY, { type: "json" });
      return jsonResponse({
        ok: true,
        initialized: Boolean(data),
        data: data ? filterStateForViewer(data, viewerMemberId) : null
      });
    } catch (err) {
      console.error("Blobs read error:", err);
      return jsonResponse({ ok: false, error: "Veriler okunamadı." }, 500);
    }
  }

  // PUT /api/kumbara — admin-authenticated live save (always preserves server-side celebrations!)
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

    try {
      const store = openStore(context);
      // Preserve server-stored celebrations so even if the admin IS a surprise celebrant
      // (whose celebration was filtered out from their GET response), saving admin edits
      // will NEVER erase any planned surprise celebration!
      const existing = await store.get(STORE_KEY, { type: "json" }).catch(() => null);
      const preservedCelebrations = Array.isArray(existing?.celebrations)
        ? existing.celebrations
        : Array.isArray(body.celebrations)
        ? body.celebrations
        : [];

      const payload = {
        families: body.families,
        events: body.events,
        activeEventId: body.activeEventId || body.events[0].id,
        settlementPayments: Array.isArray(body.settlementPayments) ? body.settlementPayments : [],
        lockOverviewPayments: Boolean(body.lockOverviewPayments),
        celebrations: preservedCelebrations,
        updatedAt: new Date().toISOString()
      };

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
  path: [
    "/api/kumbara",
    "/api/kumbara/auth",
    "/api/kumbara/pay",
    "/api/kumbara/settlement",
    "/api/kumbara/celebration",
    "/api/kumbara/push/config",
    "/api/kumbara/push/subscribe",
    "/api/kumbara/push/status",
    "/api/kumbara/push/test"
  ]
};
