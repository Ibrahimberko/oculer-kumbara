import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";
import webpush from "web-push";

export const STORE_KEY = "kumbara-state-v1";
export const SUBS_KEY = "kumbara-push-subs-v1";

const TR_DAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
const TR_MONTHS = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"
];

export function openStore(context) {
  const isProd = !context?.deploy?.context || context.deploy.context === "production";
  const storeName = isProd ? "oculer-kumbara" : "oculer-kumbara-preview";
  return getStore({ name: storeName, consistency: "strong" });
}

export function getVapidConfig() {
  const publicKey = (Netlify.env.get("VAPID_PUBLIC_KEY") || "").trim();
  const privateKey = (Netlify.env.get("VAPID_PRIVATE_KEY") || "").trim();
  const subject = (Netlify.env.get("VAPID_SUBJECT") || "mailto:admin@oculer-kumbara.netlify.app").trim();
  return {
    publicKey,
    privateKey,
    subject,
    configured: Boolean(publicKey && privateKey)
  };
}

export function hashEndpoint(endpoint) {
  return createHash("sha256").update(String(endpoint || "")).digest("hex").slice(0, 32);
}

export async function getSubscriptionsMap(store) {
  try {
    const data = await store.get(SUBS_KEY, { type: "json" });
    if (data && typeof data === "object" && !Array.isArray(data)) {
      return data;
    }
  } catch (err) {
    console.error("Failed to read push subscriptions:", err);
  }
  return {};
}

export async function saveSubscriptionsMap(store, map) {
  await store.setJSON(SUBS_KEY, map);
}

export function getIstanbulTodayISO(now = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  return formatter.format(now);
}

export function diffDaysISO(fromIso, toIso) {
  const a = String(fromIso || "").split("-").map(Number);
  const b = String(toIso || "").split("-").map(Number);
  if (a.length !== 3 || b.length !== 3) return null;
  const utcA = Date.UTC(a[0], a[1] - 1, a[2]);
  const utcB = Date.UTC(b[0], b[1] - 1, b[2]);
  return Math.round((utcB - utcA) / 86400000);
}

export function formatCelebrationDateTR(iso) {
  const parts = String(iso || "").split("-").map(Number);
  if (parts.length !== 3) return iso || "";
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayName = TR_DAYS[dt.getUTCDay()] || "";
  const monthName = TR_MONTHS[m - 1] || "";
  return `${d} ${monthName} ${y} ${dayName}`.trim();
}

export function filterStateForViewer(data, viewerMemberId) {
  if (!data || typeof data !== "object") return data;
  const viewer = String(viewerMemberId || "").trim();
  const rawCelebrations = Array.isArray(data.celebrations) ? data.celebrations : [];
  // Strict surprise protection:
  // - If viewer hasn't identified themselves yet, hide all surprise celebrations.
  // - If viewer IS the celebrant, hide their own celebration completely.
  const visibleCelebrations = viewer
    ? rawCelebrations.filter((c) => !c.memberId || c.memberId !== viewer)
    : [];
  return {
    ...data,
    celebrations: visibleCelebrations
  };
}

export async function sendSinglePush(subscription, payload) {
  const vapid = getVapidConfig();
  if (!vapid.configured) {
    throw new Error("VAPID keys are not configured.");
  }
  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  return webpush.sendNotification(subscription, JSON.stringify(payload), {
    TTL: 86400,
    urgency: "high"
  });
}

export async function sendPushExcludingMember(store, { excludeMemberId, title, body, url = "/", tag = "oculer-celebration" }) {
  const vapid = getVapidConfig();
  if (!vapid.configured) {
    return { configured: false, sent: 0, failed: 0, skippedExcluded: 0, cleaned: 0, totalEligible: 0 };
  }

  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

  const subsMap = await getSubscriptionsMap(store);
  const entries = Object.entries(subsMap);
  const excluded = String(excludeMemberId || "").trim();

  let skippedExcluded = 0;
  const targets = [];

  for (const [key, record] of entries) {
    if (!record || !record.subscription || !record.subscription.endpoint) continue;
    const recMemberId = String(record.memberId || "").trim();
    // Never send a surprise notification to an unidentified device OR to the birthday person
    if (!recMemberId) {
      skippedExcluded += 1;
      continue;
    }
    if (excluded && recMemberId === excluded) {
      skippedExcluded += 1;
      continue;
    }
    targets.push({ key, record });
  }

  const payloadStr = JSON.stringify({
    title,
    body,
    url,
    tag,
    icon: "/icon-192.png",
    badge: "/badge-ghost-96.png"
  });

  let sent = 0;
  let failed = 0;
  let cleaned = 0;
  let subsDirty = false;

  const results = await Promise.allSettled(
    targets.map(({ key, record }) =>
      webpush
        .sendNotification(record.subscription, payloadStr, {
          TTL: 86400,
          urgency: "high"
        })
        .then(() => ({ ok: true, key }))
        .catch((err) => ({ ok: false, key, statusCode: err?.statusCode, message: err?.message }))
    )
  );

  for (const r of results) {
    if (r.status === "fulfilled" && r.value.ok) {
      sent += 1;
    } else {
      failed += 1;
      const val = r.status === "fulfilled" ? r.value : null;
      if (val && (val.statusCode === 404 || val.statusCode === 410)) {
        delete subsMap[val.key];
        cleaned += 1;
        subsDirty = true;
      } else {
        console.error("Push delivery error:", val?.statusCode, val?.message || r.reason);
      }
    }
  }

  if (subsDirty) {
    try {
      await saveSubscriptionsMap(store, subsMap);
    } catch (err) {
      console.error("Failed to save cleaned subscriptions:", err);
    }
  }

  return {
    configured: true,
    sent,
    failed,
    skippedExcluded,
    cleaned,
    totalEligible: targets.length
  };
}
