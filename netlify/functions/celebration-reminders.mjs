import {
  STORE_KEY,
  openStore,
  getIstanbulTodayISO,
  diffDaysISO,
  formatCelebrationDateTR,
  sendPushExcludingMember
} from "./_lib/push-utils.mjs";

export default async (req, context) => {
  const store = openStore(context);
  const current = await store.get(STORE_KEY, { type: "json" });
  if (!current || !Array.isArray(current.celebrations) || current.celebrations.length === 0) {
    console.log("Celebration reminders: no celebrations configured.");
    return;
  }

  const todayIso = getIstanbulTodayISO(new Date());
  let dirty = false;
  let sent1d = 0;
  let sent0d = 0;

  for (const cel of current.celebrations) {
    if (!cel || !cel.date) continue;
    const daysUntil = diffDaysISO(todayIso, cel.date);
    if (daysUntil === null) continue;

    cel.sentReminders = cel.sentReminders && typeof cel.sentReminders === "object" ? cel.sentReminders : {};

    const name = cel.memberName || "Doğum Günü";
    const dateLabel = formatCelebrationDateTR(cel.date);
    const timePart = cel.time ? ` · Saat ${cel.time}` : "";
    const notePart = cel.note ? ` — ${cel.note}` : "";

    if (daysUntil === 1 && !cel.sentReminders["1d"]) {
      const stats = await sendPushExcludingMember(store, {
        excludeMemberId: cel.memberId || "",
        title: `⏰ Yarın ${name} için Kutlama Var!`,
        body: `${dateLabel}${timePart}${notePart} 🤫`,
        url: "/#celebrations",
        tag: `celebration-${cel.id}-1d`
      });
      cel.sentReminders["1d"] = new Date().toISOString();
      dirty = true;
      sent1d += stats.sent;
      console.log(`1d reminder for ${name}:`, stats);
    } else if (daysUntil === 0 && !cel.sentReminders["0d"]) {
      const stats = await sendPushExcludingMember(store, {
        excludeMemberId: cel.memberId || "",
        title: `🎉 Bugün ${name} Kutlama Günü!`,
        body: `${cel.time ? `Saat ${cel.time}` : "Kutlama günü geldi"}${notePart} 🎂🤫`,
        url: "/#celebrations",
        tag: `celebration-${cel.id}-0d`
      });
      cel.sentReminders["0d"] = new Date().toISOString();
      dirty = true;
      sent0d += stats.sent;
      console.log(`0d reminder for ${name}:`, stats);
    }
  }

  if (dirty) {
    current.updatedAt = new Date().toISOString();
    await store.setJSON(STORE_KEY, current);
  }

  console.log(`Celebration reminders done (${todayIso}): sent1d=${sent1d}, sent0d=${sent0d}`);
};

// Runs daily at 06:00 UTC = 09:00 Europe/Istanbul (permanent UTC+3, no DST)
export const config = {
  schedule: "0 6 * * *"
};
