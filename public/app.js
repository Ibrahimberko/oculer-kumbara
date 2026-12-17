(function () {
  'use strict';

  const STORAGE_KEY = 'oculer_kumbara_state_v1';

  const DEFAULT_FAMILIES = [
    {
      id: 'fam-delicay',
      name: 'Deliçaylar',
      isCore: true,
      color: '#E05A47',
      members: [
        { id: 'm-ibrahim', name: 'İbrahim', weight: 1 },
        { id: 'm-ceren', name: 'Ceren', weight: 0.5 }
      ]
    },
    {
      id: 'fam-balci',
      name: 'Balcılar',
      isCore: true,
      color: '#E5982B',
      members: [
        { id: 'm-merve', name: 'Merve', weight: 1 },
        { id: 'm-sumeyye', name: 'Sümeyye', weight: 1 },
        { id: 'm-umit', name: 'Ümit', weight: 0.5 }
      ]
    },
    {
      id: 'fam-gokmen',
      name: 'Gökmenler',
      isCore: true,
      color: '#1B9966',
      members: [
        { id: 'm-zeynep', name: 'Zeynep', weight: 1 },
        { id: 'm-elif', name: 'Elif', weight: 0.75 }
      ]
    },
    {
      id: 'fam-talan',
      name: 'Talanlar',
      isCore: true,
      color: '#4F6BED',
      members: [
        { id: 'm-oguzhan', name: 'Oğuzhan', weight: 0.5 },
        { id: 'm-hakan', name: 'Hakan', weight: 0.5 }
      ]
    }
  ];

  const PIN_STORAGE_KEY = 'oculer_kumbara_admin_pin_v1';
  const GHOSTS_STORAGE_KEY = 'oculer_kumbara_ghosts_v1';
  const MY_FAMILY_STORAGE_KEY = 'oculer_kumbara_my_family_v1';
  const MY_MEMBER_STORAGE_KEY = 'oculer_kumbara_my_member_v1';
  const TR_DAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  const TR_MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const TR_MONTHS_SHORT = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

  // Runtime state
  let state = null;
  let currentView = 'overview'; // 'overview' | 'event'
  let currentCardModalMode = 'event'; // 'overview' | 'event'
  let pendingPaymentDraft = null;
  let lastOverviewComplete = null;
  let myMemberId = '';
  let myFamilyId = '';
  let pushSupported = false;
  let pushIsIosBrowser = false;
  let pushConfigured = false;
  let pushVapidPublicKey = '';
  let pushSwRegistration = null;
  let pushSubscription = null;
  let pushSubscribedMemberIds = [];
  let pushBusy = false;
  let hasShownInitialMemberPrompt = false;
  let archiveStatusFilter = 'all'; // 'all' | 'active' | 'archived'
  let archiveYearFilter = 'all'; // 'all' | 'YYYY'
  let lastAutoRefreshAt = 0;
  let isAutoRefreshing = false;
  let isSharedLinkMode = false;
  let isPreviewReadonly = false;
  let isCloudMode = false;
  let isAdminAuthenticated = false;
  let adminPin = '';
  let cloudUpdatedAt = null;
  let cloudSyncState = 'idle'; // 'idle' | 'saved' | 'saving' | 'dirty' | 'error'
  let cloudSaveTimer = null;
  let editingFamilyId = null;
  let autoCheckNewFamilyForCurrentEvent = false;
  let toastTimer = null;
  let lastFlashKey = null;
  const animatedMoneyState = {};
  const animatedMoneyRafs = {};
  const lastCompleteByEvent = {};

  // ---------- Utilities ----------
  function uid(prefix) {
    return prefix + '-' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function todayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatDateTR(iso) {
    if (!iso) return '';
    const parts = iso.split('-');
    if (parts.length !== 3) return iso;
    return `${parts[2]}.${parts[1]}.${parts[0]}`;
  }

  function parseBirthdayInput(raw) {
    const cleaned = String(raw || '').trim();
    if (!cleaned) return '';
    const m = cleaned.match(/^(\d{1,2})[./-](\d{1,2})$/);
    if (!m) return null;
    const day = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const maxDays = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
    if (day > maxDays) return null;
    return `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  function formatBirthdayInput(mmdd) {
    if (!mmdd) return '';
    const parts = String(mmdd).split('-');
    if (parts.length !== 2) return '';
    return `${parts[1]}.${parts[0]}`;
  }

  function formatBirthdayLabel(mmdd, short = false) {
    if (!mmdd) return '';
    const parts = String(mmdd).split('-');
    if (parts.length !== 2) return '';
    const mIdx = parseInt(parts[0], 10) - 1;
    const day = parseInt(parts[1], 10);
    if (mIdx < 0 || mIdx > 11 || isNaN(day)) return '';
    return `${day} ${(short ? TR_MONTHS_SHORT : TR_MONTHS)[mIdx]}`;
  }

  function getUpcomingBirthdays(families) {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const results = [];
    (families || []).forEach((fam) => {
      (fam.members || []).forEach((member) => {
        if (!member.birthday) return;
        const parts = String(member.birthday).split('-');
        if (parts.length !== 2) return;
        const month = parseInt(parts[0], 10);
        const day = parseInt(parts[1], 10);
        if (isNaN(month) || isNaN(day) || month < 1 || month > 12 || day < 1 || day > 31) return;

        let targetYear = todayStart.getFullYear();
        let targetDay = day;
        const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
        if (month === 2 && day === 29 && !isLeap(targetYear)) targetDay = 28;
        let nextDate = new Date(targetYear, month - 1, targetDay);
        if (nextDate < todayStart) {
          targetYear += 1;
          targetDay = month === 2 && day === 29 && !isLeap(targetYear) ? 28 : day;
          nextDate = new Date(targetYear, month - 1, targetDay);
        }
        const daysUntil = Math.round((nextDate.getTime() - todayStart.getTime()) / 86400000);
        const nextIso = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}-${String(nextDate.getDate()).padStart(2, '0')}`;
        results.push({
          member,
          family: fam,
          mmdd: member.birthday,
          daysUntil,
          nextIso,
          label: formatBirthdayLabel(member.birthday, false)
        });
      });
    });
    results.sort((a, b) => a.daysUntil - b.daysUntil || a.member.name.localeCompare(b.member.name, 'tr'));
    return results;
  }

  function getEventYear(evt) {
    if (!evt || !evt.date) return '';
    const m = String(evt.date).match(/^(\d{4})/);
    return m ? m[1] : '';
  }

  function getEventGiftSummary(evt, calc) {
    if (!evt) return '';
    if (calc && calc.isDetailed && calc.expenseSummaries && calc.expenseSummaries.length > 0) {
      const titles = calc.expenseSummaries
        .map((x) => String(x.title || '').trim())
        .filter(Boolean);
      if (titles.length > 0) {
        return titles.slice(0, 3).join(' + ') + (titles.length > 3 ? ` (+${titles.length - 3})` : '');
      }
    }
    return String(evt.giftName || '').trim();
  }

  function initMyMemberPreference() {
    try {
      myMemberId = localStorage.getItem(MY_MEMBER_STORAGE_KEY) || '';
    } catch (_) {
      myMemberId = '';
    }
  }

  function syncDerivedFamilyFromMember() {
    if (!state || !Array.isArray(state.families)) return;
    if (myMemberId) {
      const found = findMemberById(myMemberId);
      if (found) {
        myFamilyId = found.family.id;
        return;
      }
      myMemberId = '';
      try { localStorage.removeItem(MY_MEMBER_STORAGE_KEY); } catch (_) {}
    }
    myFamilyId = '';
  }

  function setMyMemberPreference(memberId, opts = {}) {
    myMemberId = memberId || '';
    try {
      if (myMemberId) localStorage.setItem(MY_MEMBER_STORAGE_KEY, myMemberId);
      else localStorage.removeItem(MY_MEMBER_STORAGE_KEY);
      localStorage.removeItem(MY_FAMILY_STORAGE_KEY);
    } catch (_) {}
    syncDerivedFamilyFromMember();
    renderAll();
    updatePushUI();
    if (pushSubscription && myMemberId && isCloudMode) {
      syncPushSubscriptionWithServer(pushSubscription).catch(() => {});
    }
    if (isCloudMode && opts.refreshCloud !== false) {
      refreshFromCloud(false, { forceReload: true });
    }
  }

  function formatCelebrationDateFullTR(iso) {
    const parts = String(iso || '').split('-').map(Number);
    if (parts.length !== 3) return iso || '';
    const [y, m, d] = parts;
    const dt = new Date(y, m - 1, d);
    const dayName = TR_DAYS[dt.getDay()] || '';
    const monthName = TR_MONTHS[m - 1] || '';
    return `${d} ${monthName} ${y} ${dayName}`.trim();
  }

  function formatCelebrationDateShortTR(iso) {
    const parts = String(iso || '').split('-').map(Number);
    if (parts.length !== 3) return iso || '';
    const mIdx = parts[1] - 1;
    return `${parts[2]} ${TR_MONTHS_SHORT[mIdx] || ''}`.trim();
  }

  function getDaysUntilISO(iso) {
    const parts = String(iso || '').split('-').map(Number);
    if (parts.length !== 3) return null;
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const target = new Date(parts[0], parts[1] - 1, parts[2]);
    return Math.round((target.getTime() - todayStart.getTime()) / 86400000);
  }

  function detectIosDevice() {
    const ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function isStandalonePwa() {
    return (
      window.navigator.standalone === true ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
    );
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; i += 1) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  function formatTRY(amount, whole) {
    const n = Number(amount) || 0;
    const opts = whole
      ? { minimumFractionDigits: 0, maximumFractionDigits: 0 }
      : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
    return '₺' + n.toLocaleString('tr-TR', opts);
  }

  function formatTRYHtml(amount, whole) {
    const str = formatTRY(amount, whole);
    if (whole) return escapeHtml(str);
    const commaIdx = str.lastIndexOf(',');
    if (commaIdx === -1) return escapeHtml(str);
    return `${escapeHtml(str.slice(0, commaIdx))}<span class="money-cents">${escapeHtml(str.slice(commaIdx))}</span>`;
  }

  const SVG_ICONS = {
    ghost: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 10h.01"/><path d="M15 10h.01"/><path d="M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z"/></svg>',
    arrowRight: '<svg class="ico-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>',
    chevronRight: '<svg class="ico-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>',
    check: '<svg class="ico-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    creditCard: '<svg class="ico-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/></svg>',
    cake: '<svg class="ico-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8"/><path d="M4 16s.5-1 2-1 2.5 2 4 2 2.5-2 4-2 2.5 2 4 2 2-1 2-1"/><path d="M2 21h20"/><path d="M7 8v3"/><path d="M12 8v3"/><path d="M17 8v3"/></svg>',
    gift: '<svg class="ico-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/></svg>',
    landmark: '<svg class="ico-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><line x1="3" x2="21" y1="22" y2="22"/><line x1="6" x2="6" y1="18" y2="11"/><line x1="10" x2="10" y1="18" y2="11"/><line x1="14" x2="14" y1="18" y2="11"/><line x1="18" x2="18" y1="18" y2="11"/><polygon points="12 2 20 7 4 7"/></svg>',
    receipt: '<svg class="ico-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 17.5v-11"/></svg>',
    alert: '<svg class="ico-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" x2="12" y1="9" y2="13"/><line x1="12" x2="12.01" y1="17" y2="17"/></svg>'
  };

  function formatTRYPlain(amount, whole) {
    const n = Number(amount) || 0;
    const opts = whole
      ? { minimumFractionDigits: 0, maximumFractionDigits: 0 }
      : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
    return n.toLocaleString('tr-TR', opts) + ' ₺';
  }

  function formatWeight(w) {
    const n = Number(w) || 0;
    return n.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }

  function roundMoney(value, whole) {
    if (whole) return Math.round(value);
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  function slugify(str) {
    return (str || 'etkinlik')
      .toLowerCase()
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ş/g, 's')
      .replace(/ı/g, 'i')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'etkinlik';
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDateTimeTR(iso) {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleString('tr-TR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (_) {
      return '';
    }
  }

  function formatShortTimeTR(iso) {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      const now = new Date();
      const sameDay =
        d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth() &&
        d.getDate() === now.getDate();
      if (sameDay) {
        return d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
      }
      return d.toLocaleString('tr-TR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (_) {
      return '';
    }
  }

  function isReadonly() {
    if (isSharedLinkMode || isPreviewReadonly) return true;
    if (isCloudMode && !isAdminAuthenticated) return true;
    return false;
  }

  function canEnterOverviewPayments() {
    if (isSharedLinkMode) return false;
    if (!isReadonly()) return true;
    return !Boolean(state && state.lockOverviewPayments);
  }

  function canDeleteOverviewPayments() {
    if (isSharedLinkMode) return false;
    return !isReadonly();
  }

  // ---------- Floating Ghosts Toggle (Dark-Only Theme) ----------
  function applyGhostsVisibility(enabled) {
    const stage = document.getElementById('ghostStage');
    const btn = document.getElementById('ghostToggleBtn');
    const lbl = document.getElementById('ghostToggleLabel');
    if (stage) stage.classList.toggle('hidden', !enabled);
    if (btn) btn.classList.toggle('muted-off', !enabled);
    if (lbl) lbl.textContent = enabled ? 'Hayaletler: Açık' : 'Hayaletler: Kapalı';
    try { localStorage.setItem(GHOSTS_STORAGE_KEY, enabled ? 'on' : 'off'); } catch (_) {}
  }

  function initGhostsPreference() {
    let saved = 'on';
    try { saved = localStorage.getItem(GHOSTS_STORAGE_KEY) || 'on'; } catch (_) {}
    applyGhostsVisibility(saved !== 'off');
  }

  // ---------- Brand Micro-Animations: Interactive Cute Ghosts, Count-Up, Confetti ----------
  let ghostMouseBound = false;
  function initFloatingGhosts() {
    const stage = document.getElementById('ghostStage');
    if (!stage) return;
    const count = 11;
    const html = [];
    for (let i = 0; i < count; i++) {
      const left = Math.round(((i + 0.5) / count) * 94 + (Math.random() * 4 - 2));
      const size = Math.round(24 + (i % 4) * 7);
      const dur = (16 + (i % 5) * 3.4).toFixed(1);
      const sway = (3.6 + (i % 4) * 0.9).toFixed(1);
      const delay = (-1 * (i * 2.8)).toFixed(1);
      const drift = Math.round(16 + (i % 3) * 14);
      const op = (0.18 + (i % 3) * 0.05).toFixed(2);
      html.push(
        `<span class="floating-ghost-wrap" style="left:${left}%;font-size:${size}px;--dur:${dur}s;--sway:${sway}s;--delay:${delay}s;--drift:${drift}px;--op:${op}"><span class="floating-ghost">👻</span></span>`
      );
    }
    stage.innerHTML = html.join('');

    if (!ghostMouseBound) {
      ghostMouseBound = true;
      let rafPending = false;
      let lastX = -999;
      let lastY = -999;
      window.addEventListener(
        'mousemove',
        (e) => {
          lastX = e.clientX;
          lastY = e.clientY;
          if (rafPending) return;
          rafPending = true;
          requestAnimationFrame(() => {
            rafPending = false;
            const stageEl = document.getElementById('ghostStage');
            if (!stageEl || stageEl.classList.contains('hidden')) return;
            const ghosts = stageEl.querySelectorAll('.floating-ghost');
            const radius = 165;
            ghosts.forEach((g) => {
              const r = g.getBoundingClientRect();
              const cx = r.left + r.width / 2;
              const cy = r.top + r.height / 2;
              const dx = cx - lastX;
              const dy = cy - lastY;
              const dist = Math.hypot(dx, dy);
              if (dist < radius && dist > 0.1) {
                const force = (1 - dist / radius) * 36;
                const nx = Math.round((dx / dist) * force);
                const ny = Math.round((dy / dist) * force);
                const tilt = Math.round((dx / dist) * 16);
                g.style.setProperty('--mx', `${nx}px`);
                g.style.setProperty('--my', `${ny}px`);
                g.style.setProperty('--ms', '1.24');
                g.style.setProperty('--mr', `${tilt}deg`);
                g.classList.add('is-near');
              } else if (g.classList.contains('is-near')) {
                g.style.setProperty('--mx', '0px');
                g.style.setProperty('--my', '0px');
                g.style.setProperty('--ms', '1');
                g.style.setProperty('--mr', '0deg');
                g.classList.remove('is-near');
              }
            });
          });
        },
        { passive: true }
      );
    }
  }

  function spawnGhostBurst(x, y, count = 5) {
    for (let i = 0; i < count; i++) {
      const g = document.createElement('span');
      g.className = 'burst-ghost';
      g.textContent = '👻';
      g.style.left = `${x - 12}px`;
      g.style.top = `${y - 12}px`;
      const angle = (-Math.PI / 2) + (Math.random() - 0.5) * 1.8;
      const dist = 60 + Math.random() * 75;
      g.style.setProperty('--bx', `${Math.round(Math.cos(angle) * dist)}px`);
      g.style.setProperty('--by', `${Math.round(Math.sin(angle) * dist)}px`);
      document.body.appendChild(g);
      setTimeout(() => g.remove(), 1100);
    }
  }

  function animateCurrency(elId, target, whole) {
    const el = document.getElementById(elId);
    if (!el) return;
    const nextVal = Number(target) || 0;
    const prevVal = animatedMoneyState[elId];

    // On first paint, count up from 0 -> target for lively fintech feel!
    const startVal = prevVal === undefined ? 0 : prevVal;
    if (Math.abs(startVal - nextVal) < 0.005) {
      animatedMoneyState[elId] = nextVal;
      el.innerHTML = formatTRYHtml(nextVal, whole);
      return;
    }

    if (animatedMoneyRafs[elId]) {
      cancelAnimationFrame(animatedMoneyRafs[elId]);
    }

    const startTime = performance.now();
    const duration = prevVal === undefined ? 620 : 420;

    function tick(now) {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const cur = startVal + (nextVal - startVal) * eased;
      el.innerHTML = formatTRYHtml(cur, whole);
      if (t < 1) {
        animatedMoneyRafs[elId] = requestAnimationFrame(tick);
      } else {
        animatedMoneyState[elId] = nextVal;
        el.innerHTML = formatTRYHtml(nextVal, whole);
        delete animatedMoneyRafs[elId];
      }
    }

    animatedMoneyRafs[elId] = requestAnimationFrame(tick);
  }

  function animatePercent(elId, targetPct) {
    const el = document.getElementById(elId);
    if (!el) return;
    const nextVal = Math.max(0, Math.min(100, Math.round(Number(targetPct) || 0)));
    const key = `pct:${elId}`;
    const prevVal = animatedMoneyState[key];
    const startVal = prevVal === undefined ? 0 : prevVal;

    if (startVal === nextVal) {
      animatedMoneyState[key] = nextVal;
      el.textContent = `%${nextVal}`;
      return;
    }

    if (animatedMoneyRafs[key]) {
      cancelAnimationFrame(animatedMoneyRafs[key]);
    }

    const startTime = performance.now();
    const duration = prevVal === undefined ? 580 : 380;

    function tick(now) {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const cur = Math.round(startVal + (nextVal - startVal) * eased);
      el.textContent = `%${cur}`;
      if (t < 1) {
        animatedMoneyRafs[key] = requestAnimationFrame(tick);
      } else {
        animatedMoneyState[key] = nextVal;
        el.textContent = `%${nextVal}`;
        delete animatedMoneyRafs[key];
      }
    }

    animatedMoneyRafs[key] = requestAnimationFrame(tick);
  }

  function triggerCardEntrance() {
    const container = document.getElementById('mainContainer');
    if (!container) return;
    container.classList.remove('animate-enter');
    void container.offsetWidth;
    container.classList.add('animate-enter');
  }

  let confettiAnimId = null;
  function launchConfetti(grand = true) {
    const canvas = document.getElementById('confettiCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = window.innerWidth;
    const H = window.innerHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (confettiAnimId) cancelAnimationFrame(confettiAnimId);

    const colors = ['#A855F7', '#EC4899', '#FF5E62', '#FF8C42', '#FBBF24', '#34E89E', '#22D3EE'];
    const totalCount = grand ? 105 : 58;
    const particles = [];
    for (let i = 0; i < totalCount; i++) {
      const fromLeft = i % 2 === 0;
      const isGhost = grand && i < 8;
      particles.push({
        x: fromLeft ? W * 0.18 + Math.random() * W * 0.25 : W * 0.57 + Math.random() * W * 0.25,
        y: H * 0.26 + Math.random() * 70,
        vx: (Math.random() - 0.5) * (grand ? 15 : 12),
        vy: -7 - Math.random() * (grand ? 11 : 8),
        g: 0.34 + Math.random() * 0.12,
        drag: 0.985,
        size: isGhost ? 22 : 6 + Math.random() * 6,
        color: colors[i % colors.length],
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.28,
        isGhost,
        alpha: 1
      });
    }

    const start = performance.now();
    const fadeStart = grand ? 1900 : 1250;
    const maxDur = grand ? 3400 : 2300;
    function frame(now) {
      const elapsed = now - start;
      ctx.clearRect(0, 0, W, H);
      let alive = 0;
      for (const p of particles) {
        p.vx *= p.drag;
        p.vy = p.vy * p.drag + p.g;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        if (elapsed > fadeStart) {
          p.alpha = Math.max(0, p.alpha - 0.03);
        }
        if (p.alpha > 0.02 && p.y < H + 60) {
          alive++;
          ctx.save();
          ctx.globalAlpha = p.alpha;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          if (p.isGhost) {
            ctx.font = `${p.size}px sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('👻', 0, 0);
          } else {
            ctx.fillStyle = p.color;
            ctx.fillRect(-p.size / 2, -p.size * 0.3, p.size, p.size * 0.6);
          }
          ctx.restore();
        }
      }
      if (alive > 0 && elapsed < maxDur) {
        confettiAnimId = requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, W, H);
        confettiAnimId = null;
      }
    }
    confettiAnimId = requestAnimationFrame(frame);
  }

  function showToast(msg, duration = 2800) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.add('hidden');
    }, duration);
  }

  // ---------- Base64URL UTF-8 helpers for Shareable Read-Only Links ----------
  function encodeStateToHash(payload) {
    const json = JSON.stringify(payload);
    const bytes = new TextEncoder().encode(json);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeStateFromHash(encoded) {
    let b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json);
  }

  // ---------- Default State & Normalization ----------
  function normalizeEvent(evt) {
    if (!evt.expenseMode) evt.expenseMode = 'simple';
    if (!Array.isArray(evt.expenses)) evt.expenses = [];
    if (!evt.paidMap || typeof evt.paidMap !== 'object') evt.paidMap = {};
    if (!evt.transferPaidMap || typeof evt.transferPaidMap !== 'object') evt.transferPaidMap = {};
    evt.archived = Boolean(evt.archived);
    return evt;
  }

  function createExpenseItem(title = 'Yeni Harcama', amount = 0, payers = null) {
    return {
      id: uid('exp'),
      title,
      amount: Number(amount) || 0,
      payers: payers || [{ familyId: '', amount: Number(amount) || 0 }]
    };
  }

  function createDefaultEvent(families, lastIban = '') {
    const coreIds = families.filter((f) => f.isCore).map((f) => f.id);
    return normalizeEvent({
      id: uid('evt'),
      title: 'Yeni Doğum Günü',
      date: todayISO(),
      giftName: '',
      giftAmount: 0,
      iban: lastIban,
      celebrantType: 'group',
      celebrantMemberId: families[0]?.members[0]?.id || '',
      externalName: '',
      activeFamilyIds: coreIds,
      paidMap: {},
      expenseMode: 'simple',
      expenses: [],
      transferPaidMap: {},
      roundToWholeTL: false,
      createdAt: Date.now()
    });
  }

  function normalizeState(st) {
    if (!st) return st;
    if (Array.isArray(st.events)) {
      st.events.forEach(normalizeEvent);
    }
    if (!Array.isArray(st.settlementPayments)) {
      const migrated = [];
      (st.events || []).forEach((evt) => {
        const calc = calculateEvent(evt, st.families || []);
        if (calc.hasSettlement) {
          calc.transfers.forEach((t) => {
            if (t.isPaid && t.amount > 0.004) {
              migrated.push({
                id: uid('sp'),
                fromId: t.fromId,
                toId: t.toId,
                amount: t.amount,
                date: evt.date || todayISO(),
                note: `${evt.title || 'Doğum Günü'} (önceki kayıt)`,
                createdAt: Date.now()
              });
            }
          });
        } else {
          calc.rows.forEach((row) => {
            if (!row.isZero && row.isPaid && row.amount > 0.004) {
              migrated.push({
                id: uid('sp'),
                fromId: row.family.id,
                toId: '__kumbara__',
                amount: row.amount,
                date: evt.date || todayISO(),
                note: `${evt.title || 'Doğum Günü'} (önceki kayıt)`,
                createdAt: Date.now()
              });
            }
          });
        }
      });
      st.settlementPayments = migrated;
    }
    st.lockOverviewPayments = Boolean(st.lockOverviewPayments);
    if (!Array.isArray(st.celebrations)) st.celebrations = [];
    return st;
  }

  function createInitialState() {
    const families = clone(DEFAULT_FAMILIES);
    const sampleEvent = normalizeEvent({
      id: uid('evt'),
      title: "İbrahim'in Doğum Günü (Örnek)",
      date: todayISO(),
      giftName: 'Doğum Günü Hediyesi',
      giftAmount: 1250,
      iban: '',
      celebrantType: 'group',
      celebrantMemberId: 'm-ibrahim',
      externalName: '',
      activeFamilyIds: families.map((f) => f.id),
      paidMap: {},
      expenseMode: 'simple',
      expenses: [],
      transferPaidMap: {},
      roundToWholeTL: false,
      createdAt: Date.now()
    });
    return {
      families,
      events: [sampleEvent],
      activeEventId: sampleEvent.id,
      settlementPayments: [],
      lockOverviewPayments: false,
      celebrations: []
    };
  }

  function loadState() {
    const hash = window.location.hash || '';
    if (hash.startsWith('#v=')) {
      try {
        const decoded = decodeStateFromHash(hash.slice(3));
        if (decoded && Array.isArray(decoded.families) && Array.isArray(decoded.events) && decoded.events.length > 0) {
          isSharedLinkMode = true;
          currentView = 'event';
          state = normalizeState(decoded);
          if (!state.events.some((e) => e.id === state.activeEventId)) {
            state.activeEventId = state.events[0].id;
          }
          return;
        }
      } catch (err) {
        console.warn('Paylaşım linki okunamadı:', err);
      }
    }

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.families) && Array.isArray(parsed.events) && parsed.events.length > 0) {
          state = normalizeState(parsed);
          if (!state.events.some((e) => e.id === state.activeEventId)) {
            state.activeEventId = state.events[0].id;
          }
          return;
        }
      }
    } catch (err) {
      console.warn('Yerel veri okunamadı:', err);
    }

    state = createInitialState();
    saveState();
  }

  function saveState() {
    if (isSharedLinkMode) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.warn('Kaydedilemedi:', err);
    }

    if (isCloudMode && isAdminAuthenticated) {
      cloudSyncState = 'dirty';
      updateCloudSyncPill();
      clearTimeout(cloudSaveTimer);
      cloudSaveTimer = setTimeout(() => {
        saveCloudNow(false);
      }, 1100);
    }
  }

  // ---------- Live Cloud Sync & Admin PIN ----------
  function getStoredPin() {
    try {
      return sessionStorage.getItem(PIN_STORAGE_KEY) || localStorage.getItem(PIN_STORAGE_KEY) || '';
    } catch (_) {
      return '';
    }
  }

  function storePin(pin, remember) {
    try {
      sessionStorage.setItem(PIN_STORAGE_KEY, pin);
      if (remember) localStorage.setItem(PIN_STORAGE_KEY, pin);
      else localStorage.removeItem(PIN_STORAGE_KEY);
    } catch (_) {}
  }

  function clearStoredPin() {
    try {
      sessionStorage.removeItem(PIN_STORAGE_KEY);
      localStorage.removeItem(PIN_STORAGE_KEY);
    } catch (_) {}
  }

  function updateCloudSyncPill() {
    const pill = document.getElementById('cloudSyncPill');
    if (!pill) return;
    if (!isCloudMode || !isAdminAuthenticated || isPreviewReadonly) {
      pill.classList.add('hidden');
      return;
    }
    pill.classList.remove('hidden', 'saved', 'dirty', 'error');
    if (cloudSyncState === 'saving') {
      pill.textContent = 'Kaydediliyor...';
      pill.title = 'Buluta kaydediliyor...';
      pill.classList.add('dirty');
    } else if (cloudSyncState === 'dirty') {
      pill.textContent = 'Kaydedilmedi';
      pill.title = 'Kaydedilmemiş değişiklik var';
      pill.classList.add('dirty');
    } else if (cloudSyncState === 'error') {
      pill.textContent = 'Kayıt hatası';
      pill.title = 'Kayıt hatası — tekrar deneyin';
      pill.classList.add('error');
    } else {
      const ts = formatShortTimeTR(cloudUpdatedAt);
      const fullTs = formatDateTimeTR(cloudUpdatedAt);
      pill.textContent = ts ? `Güncel · ${ts}` : 'Güncel';
      pill.title = fullTs ? `Bulutta güncel (${fullTs})` : 'Bulutta güncel';
      pill.classList.add('saved');
    }
  }

  async function verifyAdminPinRemote(pin) {
    const res = await fetch('/api/kumbara/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin })
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && Boolean(data.ok), error: data.error || 'Giriş başarısız.' };
  }

  async function saveCloudNow(showFeedback = true) {
    if (!isCloudMode || !isAdminAuthenticated || !adminPin) return false;
    clearTimeout(cloudSaveTimer);
    cloudSyncState = 'saving';
    updateCloudSyncPill();

    try {
      const res = await fetch('/api/kumbara', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Pin': adminPin
        },
        body: JSON.stringify({
          families: state.families,
          events: state.events,
          activeEventId: state.activeEventId,
          settlementPayments: state.settlementPayments || [],
          lockOverviewPayments: Boolean(state.lockOverviewPayments)
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        cloudSyncState = 'error';
        updateCloudSyncPill();
        if (res.status === 401) {
          isAdminAuthenticated = false;
          adminPin = '';
          clearStoredPin();
          renderAll();
          showToast('Yönetici oturumu geçersiz, lütfen tekrar PIN girin.', 3600);
        } else if (showFeedback) {
          showToast(data.error || 'Buluta kaydedilemedi.', 3400);
        }
        return false;
      }
      cloudUpdatedAt = data.updatedAt || new Date().toISOString();
      cloudSyncState = 'saved';
      updateCloudSyncPill();
      if (showFeedback) {
        showToast('Kaydedildi ve herkese canlı yayınlandı.');
      }
      return true;
    } catch (_) {
      cloudSyncState = 'error';
      updateCloudSyncPill();
      if (showFeedback) {
        showToast('İnternet bağlantısı kurulamadı, buluta kaydedilemedi.', 3400);
      }
      return false;
    }
  }

  async function refreshFromCloud(showFeedback = false, opts = {}) {
    if (window.location.protocol === 'file:' || isSharedLinkMode) return false;
    const isSilentAuto = Boolean(opts && opts.silentAuto);
    const forceReload = Boolean(opts && opts.forceReload);
    if (isSilentAuto && (cloudSyncState === 'dirty' || cloudSyncState === 'saving')) return false;
    try {
      const reqHeaders = {};
      if (myMemberId) reqHeaders['X-Member-Id'] = myMemberId;
      const res = await fetch('/api/kumbara', { cache: 'no-store', headers: reqHeaders });
      const ct = res.headers.get('content-type') || '';
      if (!res.ok || !ct.includes('application/json')) return false;
      const json = await res.json();
      if (!json || !json.ok) return false;

      const prevUpdatedAt = cloudUpdatedAt;
      isCloudMode = true;
      if (json.initialized && json.data && Array.isArray(json.data.events) && json.data.events.length > 0) {
        const nextUpdatedAt = json.data.updatedAt || null;
        if (isSilentAuto && !forceReload && prevUpdatedAt && nextUpdatedAt && nextUpdatedAt === prevUpdatedAt) {
          return true;
        }
        const keepActiveId = state?.activeEventId;
        state = normalizeState(json.data);
        if (keepActiveId && state.events.some((e) => e.id === keepActiveId)) {
          state.activeEventId = keepActiveId;
        } else if (!state.events.some((e) => e.id === state.activeEventId)) {
          state.activeEventId = state.events[0].id;
        }
        cloudUpdatedAt = nextUpdatedAt;
        cloudSyncState = 'saved';
      } else {
        cloudSyncState = 'dirty';
      }

      syncDerivedFamilyFromMember();

      if (!isAdminAuthenticated) {
        const savedPin = getStoredPin();
        if (savedPin) {
          const check = await verifyAdminPinRemote(savedPin).catch(() => ({ ok: false }));
          if (check.ok) {
            adminPin = savedPin;
            isAdminAuthenticated = true;
          } else {
            clearStoredPin();
          }
        }
      }

      renderAll();
      if (!myMemberId && !isSharedLinkMode && !hasShownInitialMemberPrompt) {
        hasShownInitialMemberPrompt = true;
        openMemberLoginModal(false);
      }
      if (!pushSwRegistration && !pushConfigured) {
        initPushEngine();
      } else {
        refreshPushStatus();
      }
      if (window.location.hash === '#celebrations') {
        setTimeout(() => {
          const celCard = document.getElementById('celebrationsCard');
          if (celCard) celCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
      }
      if (showFeedback) {
        showToast('Güncel veriler buluttan yenilendi.');
      } else if (isSilentAuto && prevUpdatedAt && cloudUpdatedAt && cloudUpdatedAt !== prevUpdatedAt) {
        showToast('🔄 Güncel veriler otomatik yenilendi.', 2200);
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  async function maybeAutoRefreshCloud() {
    if (!isCloudMode || isSharedLinkMode || isPreviewReadonly || isAutoRefreshing) return;
    if (cloudSyncState === 'dirty' || cloudSyncState === 'saving') return;
    if (document.querySelector('.modal:not(.hidden)')) return;
    const now = Date.now();
    if (now - lastAutoRefreshAt < 15000) return;
    lastAutoRefreshAt = now;
    isAutoRefreshing = true;
    try {
      await refreshFromCloud(false, { silentAuto: true });
    } finally {
      isAutoRefreshing = false;
    }
  }

  function getActiveEvent() {
    const evt = state.events.find((e) => e.id === state.activeEventId) || state.events[0];
    return evt ? normalizeEvent(evt) : null;
  }

  function findMemberById(memberId) {
    for (const fam of state.families) {
      for (const m of fam.members) {
        if (m.id === memberId) return { member: m, family: fam };
      }
    }
    return null;
  }

  function findFamilyById(famId, families) {
    return (families || state.families).find((f) => f.id === famId) || null;
  }

  // ---------- Core Calculation & Splitwise Settlement Engine ----------
  function calculateEvent(event, families) {
    normalizeEvent(event);
    const whole = Boolean(event.roundToWholeTL);
    const isDetailed = event.expenseMode === 'detailed';

    // 1. Aggregate expense items & out-of-pocket payments per family
    const paidByFamily = {};
    let detailedTotal = 0;
    let totalAssignedPayers = 0;
    const expenseSummaries = [];

    if (isDetailed) {
      (event.expenses || []).forEach((item) => {
        const itemAmt = Math.max(0, Number(item.amount) || 0);
        detailedTotal += itemAmt;
        let itemAssigned = 0;
        const payerList = [];

        (item.payers || []).forEach((p) => {
          const pAmt = Math.max(0, Number(p.amount) || 0);
          if (p.familyId && pAmt > 0) {
            paidByFamily[p.familyId] = (paidByFamily[p.familyId] || 0) + pAmt;
            itemAssigned += pAmt;
            totalAssignedPayers += pAmt;
            const famObj = findFamilyById(p.familyId, families);
            payerList.push({
              familyId: p.familyId,
              familyName: famObj ? famObj.name : 'Aile',
              amount: pAmt
            });
          }
        });

        expenseSummaries.push({
          id: item.id,
          title: item.title || 'Harcama',
          amount: itemAmt,
          assigned: itemAssigned,
          diff: roundMoney(itemAmt - itemAssigned, false),
          payers: payerList
        });
      });
    }

    const giftAmount = isDetailed ? roundMoney(detailedTotal, whole) : Math.max(0, Number(event.giftAmount) || 0);
    const hasSettlement = isDetailed && totalAssignedPayers > 0.004;

    const activeSet = new Set(event.activeFamilyIds || []);
    const excludedMemberId = event.celebrantType === 'group' ? event.celebrantMemberId : null;

    let excludedMemberName = null;
    let totalWeight = 0;

    // Include participating families PLUS any family that paid out of pocket even if unchecked
    const includedFamilies = families.filter((f) => activeSet.has(f.id) || (paidByFamily[f.id] || 0) > 0.004);

    const preRows = includedFamilies.map((fam) => {
      const isParticipating = activeSet.has(fam.id);
      let famWeight = 0;
      const memberDetails = fam.members.map((m) => {
        const w = Math.max(0, Number(m.weight) || 0);
        const isExcluded = !isParticipating || (excludedMemberId && m.id === excludedMemberId);
        if (isParticipating && excludedMemberId && m.id === excludedMemberId) {
          excludedMemberName = m.name;
        }
        if (!isExcluded) {
          famWeight += w;
        }
        return {
          id: m.id,
          name: m.name,
          weight: w,
          effectiveWeight: isExcluded ? 0 : w,
          isCelebrant: Boolean(isParticipating && excludedMemberId && m.id === excludedMemberId),
          share: 0
        };
      });

      totalWeight += famWeight;
      return {
        family: fam,
        members: memberDetails,
        activeWeight: famWeight,
        rawAmount: 0,
        amount: 0,
        paidOutOfPocket: roundMoney(paidByFamily[fam.id] || 0, whole),
        netBalance: 0,
        isPaid: Boolean(event.paidMap && event.paidMap[fam.id]),
        isZero: famWeight <= 0 && (paidByFamily[fam.id] || 0) <= 0.004
      };
    });

    const unitCost = totalWeight > 0 ? giftAmount / totalWeight : 0;

    let sumAllocated = 0;
    let simplePaidTotal = 0;
    let simpleRemainingTotal = 0;
    let simplePayableFamilyCount = 0;
    let simplePaidFamilyCount = 0;

    const rows = preRows.map((row) => {
      const rawAmount = totalWeight > 0 ? (row.activeWeight / totalWeight) * giftAmount : 0;
      const amount = roundMoney(rawAmount, whole);

      row.members.forEach((m) => {
        const mRaw = totalWeight > 0 ? (m.effectiveWeight / totalWeight) * giftAmount : 0;
        m.share = roundMoney(mRaw, whole);
      });

      row.rawAmount = rawAmount;
      row.amount = amount;
      row.netBalance = roundMoney(row.paidOutOfPocket - amount, whole);
      sumAllocated += amount;

      if (row.activeWeight > 0) {
        simplePayableFamilyCount += 1;
        if (row.isPaid) {
          simplePaidTotal += amount;
          simplePaidFamilyCount += 1;
        } else {
          simpleRemainingTotal += amount;
        }
      }

      return row;
    });

    sumAllocated = roundMoney(sumAllocated, whole);
    simplePaidTotal = roundMoney(simplePaidTotal, whole);
    simpleRemainingTotal = roundMoney(simpleRemainingTotal, whole);

    // 2. Compute Minimum Settlement Transfers when hasSettlement is true
    const transfers = [];
    let transferTotal = 0;
    let transferPaidTotal = 0;
    let transferRemainingTotal = 0;
    let transferPaidCount = 0;

    if (hasSettlement) {
      const debtors = [];
      const creditors = [];
      let sumDebt = 0;
      let sumCredit = 0;

      rows.forEach((r) => {
        if (r.netBalance < -0.004) {
          const amt = roundMoney(-r.netBalance, whole);
          debtors.push({
            id: r.family.id,
            name: r.family.name,
            color: r.family.color || '#E05A47',
            remaining: amt
          });
          sumDebt += amt;
        } else if (r.netBalance > 0.004) {
          const amt = roundMoney(r.netBalance, whole);
          creditors.push({
            id: r.family.id,
            name: r.family.name,
            color: r.family.color || '#1B9966',
            remaining: amt
          });
          sumCredit += amt;
        }
      });

      // If part of expenses had no assigned payer ("Kumbara / Ortak Kasa"), add virtual creditor so all debts settle cleanly
      const unassignedDiff = roundMoney(sumDebt - sumCredit, whole);
      if (unassignedDiff > 0.004) {
        creditors.push({
          id: '__kumbara__',
          name: 'Kumbara (Ortak Kasa)',
          color: '#E05A47',
          remaining: unassignedDiff
        });
      }

      debtors.sort((a, b) => b.remaining - a.remaining);
      creditors.sort((a, b) => b.remaining - a.remaining);

      let i = 0;
      let j = 0;
      while (i < debtors.length && j < creditors.length) {
        const amt = Math.min(debtors[i].remaining, creditors[j].remaining);
        const roundedAmt = roundMoney(amt, whole);
        if (roundedAmt > 0.004) {
          const key = `${debtors[i].id}->${creditors[j].id}`;
          const isPaid = Boolean(event.transferPaidMap && event.transferPaidMap[key]);
          transfers.push({
            key,
            fromId: debtors[i].id,
            fromName: debtors[i].name,
            fromColor: debtors[i].color,
            toId: creditors[j].id,
            toName: creditors[j].name,
            toColor: creditors[j].color,
            amount: roundedAmt,
            isPaid
          });
          transferTotal += roundedAmt;
          if (isPaid) {
            transferPaidTotal += roundedAmt;
            transferPaidCount += 1;
          } else {
            transferRemainingTotal += roundedAmt;
          }
        }
        debtors[i].remaining = roundMoney(debtors[i].remaining - amt, whole);
        creditors[j].remaining = roundMoney(creditors[j].remaining - amt, whole);
        if (debtors[i].remaining <= 0.004) i++;
        if (creditors[j].remaining <= 0.004) j++;
      }

      transferTotal = roundMoney(transferTotal, whole);
      transferPaidTotal = roundMoney(transferPaidTotal, whole);
      transferRemainingTotal = roundMoney(transferRemainingTotal, whole);
    }

    // Unified progress & KPI totals
    const paidTotal = hasSettlement ? transferPaidTotal : simplePaidTotal;
    const remainingTotal = hasSettlement ? transferRemainingTotal : simpleRemainingTotal;
    const payableCount = hasSettlement ? transfers.length : simplePayableFamilyCount;
    const paidCount = hasSettlement ? transferPaidCount : simplePaidFamilyCount;
    const denominator = hasSettlement ? transferTotal : sumAllocated;

    const percent =
      denominator > 0
        ? Math.min(100, Math.round((paidTotal / denominator) * 100))
        : hasSettlement && giftAmount > 0 && transfers.length === 0
        ? 100
        : payableCount > 0 && paidCount === payableCount
        ? 100
        : 0;

    const isComplete =
      hasSettlement
        ? giftAmount > 0 && (transfers.length === 0 || transferPaidCount === transfers.length)
        : simplePayableFamilyCount > 0 && simplePaidFamilyCount === simplePayableFamilyCount;

    return {
      isDetailed,
      hasSettlement,
      giftAmount,
      totalAssignedPayers: roundMoney(totalAssignedPayers, whole),
      unassignedExpenses: roundMoney(Math.max(0, detailedTotal - totalAssignedPayers), whole),
      expenseSummaries,
      totalWeight,
      unitCost,
      excludedMemberName,
      rows,
      transfers,
      transferTotal,
      sumAllocated,
      paidTotal,
      remainingTotal,
      payableFamilyCount: payableCount,
      paidFamilyCount: paidCount,
      remainingFamilyCount: Math.max(0, payableCount - paidCount),
      percent,
      isComplete,
      whole
    };
  }

  // ---------- Combined Summary Across ALL Birthdays ----------
  function calculateAllEventsSummary(events, families, settlementPayments) {
    const sortedEvents = [...(events || [])].sort(
      (a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0)
    );
    const payments = Array.isArray(settlementPayments) ? settlementPayments : [];
    const hasDecimalPayment = payments.some((p) => {
      const n = Number(p.amount) || 0;
      return Math.abs(n - Math.round(n)) > 0.004;
    });
    const whole =
      sortedEvents.length > 0 &&
      sortedEvents.every((e) => Boolean(e.roundToWholeTL)) &&
      !hasDecimalPayment;

    let grandTotalSpent = 0;

    const famStatsMap = {};
    (families || []).forEach((f) => {
      famStatsMap[f.id] = {
        family: f,
        eventCount: 0,
        totalShare: 0,
        rawOutOfPocket: 0,
        sentPayments: 0,
        receivedPayments: 0,
        totalPaidOut: 0,
        remainingNet: 0
      };
    });

    let kumbaraNet = 0;
    const eventNamesByParty = {};
    const outOfPocketLogs = [];

    function notePartyEvent(partyId, evtTitle) {
      if (!eventNamesByParty[partyId]) eventNamesByParty[partyId] = new Set();
      eventNamesByParty[partyId].add(evtTitle || 'Doğum Günü');
    }

    // 1. Aggregate gross obligations from ALL birthdays (payments happen on Overview ledger)
    const eventItems = sortedEvents.map((evt) => {
      const calc = calculateEvent(evt, families);
      grandTotalSpent += calc.giftAmount;

      if (calc.isDetailed && calc.expenseSummaries.length > 0) {
        calc.expenseSummaries.forEach((item) => {
          if (item.amount > 0.004) {
            outOfPocketLogs.push({
              eventTitle: evt.title || 'Doğum Günü',
              eventDate: evt.date || '',
              itemTitle: item.title || 'Harcama',
              payersText:
                item.payers.length > 0
                  ? item.payers.map((p) => `${p.familyName} (${formatTRY(p.amount, calc.whole)})`).join(' + ')
                  : 'Ortak Kumbara',
              amount: item.amount
            });
          }
        });
      }

      calc.rows.forEach((row) => {
        const fId = row.family.id;
        if (!famStatsMap[fId]) {
          famStatsMap[fId] = {
            family: row.family,
            eventCount: 0,
            totalShare: 0,
            rawOutOfPocket: 0,
            sentPayments: 0,
            receivedPayments: 0,
            totalPaidOut: 0,
            remainingNet: 0
          };
        }
        const st = famStatsMap[fId];
        if (row.activeWeight > 0 || row.paidOutOfPocket > 0.004) {
          st.eventCount += 1;
        }
        st.totalShare += row.amount;
        if (calc.hasSettlement) {
          st.rawOutOfPocket += row.paidOutOfPocket;
          st.totalPaidOut += row.paidOutOfPocket;
        }
      });

      if (calc.hasSettlement) {
        calc.transfers.forEach((t) => {
          if (famStatsMap[t.fromId]) {
            famStatsMap[t.fromId].remainingNet -= t.amount;
            notePartyEvent(t.fromId, evt.title);
          }
          if (t.toId === '__kumbara__') {
            kumbaraNet += t.amount;
            notePartyEvent('__kumbara__', evt.title);
          } else if (famStatsMap[t.toId]) {
            famStatsMap[t.toId].remainingNet += t.amount;
            notePartyEvent(t.toId, evt.title);
          }
        });
      } else {
        calc.rows.forEach((row) => {
          if (!row.isZero && row.amount > 0.004) {
            if (famStatsMap[row.family.id]) {
              famStatsMap[row.family.id].remainingNet -= row.amount;
              notePartyEvent(row.family.id, evt.title);
            }
            kumbaraNet += row.amount;
            notePartyEvent('__kumbara__', evt.title);
          }
        });
      }

      return { evt, calc };
    });

    // 2. Apply recorded partial & full settlement payments from Overview ledger
    let grandPaidTotal = 0;
    const paidByPair = {};
    const paymentHistory = [];

    payments.forEach((p) => {
      const amt = Math.max(0, Number(p.amount) || 0);
      if (!p.fromId || !p.toId || amt <= 0.004) return;

      grandPaidTotal += amt;
      const pairKey = `${p.fromId}->${p.toId}`;
      paidByPair[pairKey] = (paidByPair[pairKey] || 0) + amt;

      if (famStatsMap[p.fromId]) {
        famStatsMap[p.fromId].remainingNet += amt;
        famStatsMap[p.fromId].sentPayments += amt;
        famStatsMap[p.fromId].totalPaidOut += amt;
      }
      if (p.toId === '__kumbara__') {
        kumbaraNet -= amt;
      } else if (famStatsMap[p.toId]) {
        famStatsMap[p.toId].remainingNet -= amt;
        famStatsMap[p.toId].receivedPayments += amt;
        famStatsMap[p.toId].totalPaidOut -= amt;
      }

      const fromFam = findFamilyById(p.fromId, families);
      const toFam = p.toId === '__kumbara__' ? null : findFamilyById(p.toId, families);
      paymentHistory.push({
        id: p.id,
        fromId: p.fromId,
        fromName: fromFam ? fromFam.name : 'Aile',
        fromColor: fromFam?.color || '#E05A47',
        toId: p.toId,
        toName: p.toId === '__kumbara__' ? 'Kumbara (Ortak Kasa)' : toFam ? toFam.name : 'Aile',
        toColor: p.toId === '__kumbara__' ? '#E05A47' : toFam?.color || '#1B9966',
        amount: roundMoney(amt, whole),
        date: p.date || '',
        note: p.note || '',
        createdAt: p.createdAt || 0
      });
    });

    paymentHistory.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    // 3. Compute minimal remaining net transfers
    const debtors = [];
    const creditors = [];

    const familyRows = Object.values(famStatsMap)
      .filter((st) => st.eventCount > 0 || Math.abs(st.remainingNet) > 0.004)
      .map((st) => {
        const net = roundMoney(st.remainingNet, whole);
        const totalShare = roundMoney(st.totalShare, whole);
        const totalPaidOut = roundMoney(st.totalPaidOut, whole);
        if (net < -0.004) {
          debtors.push({
            id: st.family.id,
            name: st.family.name,
            color: st.family.color || '#E05A47',
            remaining: roundMoney(-net, whole)
          });
        } else if (net > 0.004) {
          creditors.push({
            id: st.family.id,
            name: st.family.name,
            color: st.family.color || '#1B9966',
            remaining: net
          });
        }
        return {
          family: st.family,
          eventCount: st.eventCount,
          totalShare,
          rawOutOfPocket: roundMoney(st.rawOutOfPocket, whole),
          sentPayments: roundMoney(st.sentPayments, whole),
          receivedPayments: roundMoney(st.receivedPayments, whole),
          totalPaidOut,
          remainingNet: net
        };
      });

    const roundedKumbaraNet = roundMoney(kumbaraNet, whole);
    if (roundedKumbaraNet > 0.004) {
      creditors.push({
        id: '__kumbara__',
        name: 'Kumbara (Ortak Kasa)',
        color: '#E05A47',
        remaining: roundedKumbaraNet
      });
    } else if (roundedKumbaraNet < -0.004) {
      debtors.push({
        id: '__kumbara__',
        name: 'Kumbara (Ortak Kasa)',
        color: '#E05A47',
        remaining: roundMoney(-roundedKumbaraNet, whole)
      });
    }

    debtors.sort((a, b) => b.remaining - a.remaining);
    creditors.sort((a, b) => b.remaining - a.remaining);

    const transfers = [];
    let netRemainingTotal = 0;
    let i = 0;
    let j = 0;
    while (i < debtors.length && j < creditors.length) {
      const amt = Math.min(debtors[i].remaining, creditors[j].remaining);
      const roundedAmt = roundMoney(amt, whole);
      if (roundedAmt > 0.004) {
        const fromEvents = eventNamesByParty[debtors[i].id] || new Set();
        const toEvents = eventNamesByParty[creditors[j].id] || new Set();
        const sharedEvents = [...fromEvents].filter((name) => toEvents.has(name));
        const sourceNames = sharedEvents.length > 0 ? sharedEvents : [...fromEvents];
        const pairKey = `${debtors[i].id}->${creditors[j].id}`;
        transfers.push({
          key: pairKey,
          fromId: debtors[i].id,
          fromName: debtors[i].name,
          fromColor: debtors[i].color,
          toId: creditors[j].id,
          toName: creditors[j].name,
          toColor: creditors[j].color,
          amount: roundedAmt,
          paidOnPair: roundMoney(paidByPair[pairKey] || 0, whole),
          sourceNames
        });
        netRemainingTotal += roundedAmt;
      }
      debtors[i].remaining = roundMoney(debtors[i].remaining - amt, whole);
      creditors[j].remaining = roundMoney(creditors[j].remaining - amt, whole);
      if (debtors[i].remaining <= 0.004) i++;
      if (creditors[j].remaining <= 0.004) j++;
    }

    grandTotalSpent = roundMoney(grandTotalSpent, whole);
    grandPaidTotal = roundMoney(grandPaidTotal, whole);
    netRemainingTotal = roundMoney(netRemainingTotal, whole);

    const denom = roundMoney(grandPaidTotal + netRemainingTotal, whole);
    const percent =
      denom > 0
        ? Math.min(100, Math.round((grandPaidTotal / denom) * 100))
        : sortedEvents.length > 0 && grandTotalSpent > 0 && transfers.length === 0
        ? 100
        : 0;

    return {
      eventCount: sortedEvents.length,
      paymentCount: paymentHistory.length,
      grandTotalSpent,
      grandPaidTotal,
      netRemainingTotal,
      percent,
      whole,
      familyRows,
      transfers,
      paymentHistory,
      outOfPocketLogs,
      eventItems,
      isAllComplete: sortedEvents.length > 0 && transfers.length === 0 && grandTotalSpent > 0
    };
  }

  // ---------- Rendering ----------
  function renderAll(opts = {}) {
    applyReadonlyChrome();
    const summary = calculateAllEventsSummary(state.events, state.families, state.settlementPayments);
    renderSidebar(summary);

    const ovEl = document.getElementById('overviewView');
    const evEl = document.getElementById('eventView');
    if (currentView === 'overview') {
      if (ovEl) ovEl.classList.remove('hidden');
      if (evEl) evEl.classList.add('hidden');
      renderOverview(summary);
    } else {
      if (ovEl) ovEl.classList.add('hidden');
      if (evEl) evEl.classList.remove('hidden');
      renderMainEvent(opts);
    }
  }

  function syncMyMemberSelect() {
    syncDerivedFamilyFromMember();
    const sel = document.getElementById('myMemberSelect');
    if (!sel) return;
    const opts = ['<option value="">Ben Kimim? (Seç)</option>'];
    state.families.forEach((fam) => {
      if (!fam.members || fam.members.length === 0) return;
      opts.push(`<optgroup label="${escapeHtml(fam.name)}">`);
      fam.members.forEach((m) => {
        opts.push(`<option value="${escapeHtml(m.id)}">${escapeHtml(m.name)}</option>`);
      });
      opts.push('</optgroup>');
    });
    sel.innerHTML = opts.join('');
    sel.value = myMemberId || '';
  }

  function openMemberLoginModal(allowDismiss = false) {
    const grid = document.getElementById('memberLoginGrid');
    const closeBtn = document.getElementById('closeMemberLoginBtn');
    const backdrop = document.getElementById('memberLoginBackdrop');
    if (!grid) return;

    const canClose = Boolean(allowDismiss || myMemberId);
    if (closeBtn) closeBtn.classList.toggle('hidden', !canClose);
    if (backdrop) {
      if (canClose) backdrop.setAttribute('data-close-modal', 'memberLoginModal');
      else backdrop.removeAttribute('data-close-modal');
    }

    grid.innerHTML = state.families
      .filter((fam) => fam.members && fam.members.length > 0)
      .map((fam) => {
        const chips = fam.members
          .map((m) => {
            const selected = m.id === myMemberId ? 'is-selected' : '';
            return `
              <button class="member-pick-chip ${selected}" type="button" data-login-member="${escapeHtml(m.id)}">
                <span class="party-dot" style="background:${escapeHtml(fam.color || '#D96B4A')};width:8px;height:8px;border-radius:50%;flex-shrink:0;"></span>
                <span>${escapeHtml(m.name)}</span>
                ${selected ? '<span>✓</span>' : ''}
              </button>
            `;
          })
          .join('');
        return `
          <div class="member-login-family-block">
            <div class="member-login-family-head">
              <span class="party-dot" style="background:${escapeHtml(fam.color || '#D96B4A')};width:8px;height:8px;border-radius:50%;"></span>
              <span>${escapeHtml(fam.name)}</span>
            </div>
            <div class="member-login-chips">${chips}</div>
          </div>
        `;
      })
      .join('');

    openModal('memberLoginModal');
  }

  // ---------- Web Push Notifications Engine (Android + iPhone PWA) ----------
  async function syncPushSubscriptionWithServer(sub) {
    if (!sub || !myMemberId || !isCloudMode) return false;
    const found = findMemberById(myMemberId);
    const subJson = typeof sub.toJSON === 'function' ? sub.toJSON() : sub;
    const res = await fetch('/api/kumbara/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        memberId: myMemberId,
        memberName: found ? found.member.name : '',
        familyId: found ? found.family.id : '',
        subscription: subJson
      })
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok) {
      if (Array.isArray(json.subscribedMemberIds)) {
        pushSubscribedMemberIds = json.subscribedMemberIds;
      }
      return { ok: true, catchupSent: Number(json.catchupSent) || 0 };
    }
    return { ok: false, catchupSent: 0 };
  }

  async function refreshPushStatus() {
    if (!isCloudMode || window.location.protocol === 'file:') return;
    try {
      const endpoint = pushSubscription?.endpoint || '';
      const q = endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : '';
      const res = await fetch(`/api/kumbara/push/status${q}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok) {
        if (Array.isArray(json.subscribedMemberIds)) {
          pushSubscribedMemberIds = json.subscribedMemberIds;
        }
        // If browser has an active subscription not yet synced or linked to a different member, sync it now
        if (pushSubscription && myMemberId && (!json.subscribed || json.memberId !== myMemberId)) {
          await syncPushSubscriptionWithServer(pushSubscription).catch(() => {});
        }
        updatePushUI();
      }
    } catch (_) {}
  }

  async function initPushEngine() {
    if (window.location.protocol === 'file:' || isSharedLinkMode) return;
    pushIsIosBrowser = detectIosDevice() && !isStandalonePwa();
    pushSupported =
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window;

    try {
      const cfgRes = await fetch('/api/kumbara/push/config', { cache: 'no-store' });
      const cfgJson = await cfgRes.json().catch(() => ({}));
      if (cfgRes.ok && cfgJson.ok) {
        pushConfigured = Boolean(cfgJson.configured);
        pushVapidPublicKey = cfgJson.publicKey || '';
      }
    } catch (_) {}

    if (pushSupported) {
      try {
        pushSwRegistration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        pushSubscription = await pushSwRegistration.pushManager.getSubscription();
      } catch (err) {
        console.warn('Service worker registration warning:', err);
      }
    }

    await refreshPushStatus();
    updatePushUI();
  }

  function updatePushUI() {
    const isSubscribed = Boolean(pushSubscription && 'Notification' in window && Notification.permission === 'granted');
    const sbBtn = document.getElementById('sidebarPushBtn');
    const sbIcon = document.getElementById('sidebarPushIcon');
    const sbLabel = document.getElementById('sidebarPushLabel');
    if (sbBtn && sbLabel) {
      if (sbIcon) sbIcon.textContent = isSubscribed ? '🔔' : '🔕';
      sbLabel.textContent = isSubscribed ? 'Bildirimler: Açık' : 'Bildirimler: Kapalı';
    }

    const activeCountPill = document.getElementById('pushActiveCountPill');
    if (activeCountPill) {
      const cnt = pushSubscribedMemberIds.length;
      if (cnt > 0) {
        activeCountPill.classList.remove('hidden');
        activeCountPill.textContent = `🔔 ${cnt} kişi bildirimde`;
      } else {
        activeCountPill.classList.add('hidden');
      }
    }

    // Update top banner push button if rendered
    const bannerPushBtn = document.getElementById('bannerPushToggleBtn');
    if (bannerPushBtn) {
      bannerPushBtn.classList.toggle('is-active', isSubscribed);
      bannerPushBtn.classList.toggle('needs-attention', !isSubscribed && isCloudMode);
      bannerPushBtn.textContent = isSubscribed ? '🔔 Bildirim Açık' : '🔔 Bildirimleri Aç';
    }

    renderPushSettingsModalContent();
  }

  function renderPushSettingsModalContent() {
    const statusBox = document.getElementById('pushStatusBox');
    const iosBox = document.getElementById('pushIosGuideBox');
    const deniedBox = document.getElementById('pushDeniedGuideBox');
    const enableBtn = document.getElementById('pushEnableBtn');
    const testBtn = document.getElementById('pushTestBtn');
    const disableBtn = document.getElementById('pushDisableBtn');
    if (!statusBox) return;

    const found = myMemberId ? findMemberById(myMemberId) : null;
    const personLabel = found ? `${found.member.name} (${found.family.name})` : 'Seçilmedi';
    const perm = 'Notification' in window ? Notification.permission : 'unsupported';
    const isSubscribed = Boolean(pushSubscription && perm === 'granted');

    statusBox.classList.toggle('is-active', isSubscribed);
    iosBox.classList.add('hidden');
    deniedBox.classList.add('hidden');

    if (pushIsIosBrowser) {
      statusBox.innerHTML = `<strong>👤 Giriş yapan:</strong> ${escapeHtml(personLabel)}<br/>iPhone / iPad'de gerçek telefon bildirimi alabilmek için uygulamayı önce <strong>Ana Ekrana</strong> eklemen gerekiyor.`;
      iosBox.classList.remove('hidden');
      enableBtn.classList.add('hidden');
      testBtn.classList.add('hidden');
      disableBtn.classList.add('hidden');
      return;
    }

    if (!isCloudMode) {
      statusBox.innerHTML = 'Bildirimler canlı site (<strong>oculer-kumbara.netlify.app</strong>) üzerinden çalışır.';
      enableBtn.classList.add('hidden');
      testBtn.classList.add('hidden');
      disableBtn.classList.add('hidden');
      return;
    }

    if (!pushSupported) {
      statusBox.innerHTML = 'Bu tarayıcı Web Push bildirimlerini desteklemiyor. Android\'de <strong>Chrome</strong>, iPhone\'da ise <strong>Safari → Ana Ekrana Ekle</strong> ile açın.';
      enableBtn.classList.add('hidden');
      testBtn.classList.add('hidden');
      disableBtn.classList.add('hidden');
      return;
    }

    if (!pushConfigured || !pushVapidPublicKey) {
      statusBox.innerHTML = 'Sunucuda bildirim anahtarları henüz aktif görünmüyor. Birkaç saniye sonra tekrar deneyin.';
      enableBtn.classList.add('hidden');
      testBtn.classList.add('hidden');
      disableBtn.classList.add('hidden');
      return;
    }

    if (perm === 'denied') {
      statusBox.innerHTML = `<strong>👤 Giriş yapan:</strong> ${escapeHtml(personLabel)}<br/>Durum: <strong>İzin Engelli</strong>`;
      deniedBox.classList.remove('hidden');
      enableBtn.classList.add('hidden');
      testBtn.classList.add('hidden');
      disableBtn.classList.add('hidden');
      return;
    }

    if (isSubscribed) {
      statusBox.innerHTML = `<strong>✅ Bildirimler bu cihazda aktif!</strong><br/>Kişi: <strong>${escapeHtml(personLabel)}</strong><br/>Kutlama günü belirlendiğinde anında, 1 gün kala (09:00) ve kutlama günü sabahı (09:00) telefonuna bildirim düşecek. <em>(Kendi doğum günün sürpriz kalır 🤫)</em>`;
      enableBtn.classList.add('hidden');
      testBtn.classList.remove('hidden');
      disableBtn.classList.remove('hidden');
    } else {
      statusBox.innerHTML = `<strong>👤 Giriş yapan:</strong> ${escapeHtml(personLabel)}<br/>Durum: <strong>Kapalı</strong> — Açtığında doğum günü kutlama günleri telefonuna bildirim olarak düşer (kendi doğum günün hariç 🤫).`;
      enableBtn.classList.remove('hidden');
      enableBtn.disabled = pushBusy;
      enableBtn.textContent = pushBusy ? 'Açılıyor...' : '🔔 Bildirimleri Aç';
      testBtn.classList.add('hidden');
      disableBtn.classList.add('hidden');
    }
  }

  function openPushSettingsModal() {
    if (!myMemberId) {
      openMemberLoginModal(false);
      showToast('Önce kendi adını seç, ardından bildirimleri açabilirsin.');
      return;
    }
    renderPushSettingsModalContent();
    openModal('pushSettingsModal');
  }

  async function enablePushNotifications() {
    if (pushBusy) return;
    if (!myMemberId) {
      openMemberLoginModal(false);
      return;
    }
    if (pushIsIosBrowser) {
      openPushSettingsModal();
      return;
    }
    if (!pushSupported || !pushConfigured || !pushVapidPublicKey) {
      openPushSettingsModal();
      return;
    }

    pushBusy = true;
    renderPushSettingsModalContent();

    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        renderPushSettingsModalContent();
        showToast('Bildirim izni verilmedi.');
        return;
      }

      if (!pushSwRegistration) {
        pushSwRegistration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      }
      await navigator.serviceWorker.ready;

      let sub = await pushSwRegistration.pushManager.getSubscription();
      if (!sub) {
        sub = await pushSwRegistration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(pushVapidPublicKey)
        });
      }

      pushSubscription = sub;
      const result = await syncPushSubscriptionWithServer(sub);
      if (!result || !result.ok) {
        showToast('Bildirim aboneliği sunucuya kaydedilemedi, tekrar deneyin.', 3600);
        return;
      }

      updatePushUI();
      if (result.catchupSent > 0) {
        showToast(`🔔 Bildirimler açıldı ve planlı ${result.catchupSent} kutlama bildirimi telefonuna gönderildi!`, 4200);
      } else {
        showToast('🔔 Bildirimler açıldı! İstersen hemen test bildirimi gönderebilirsin.', 3600);
      }
    } catch (err) {
      console.error('Enable push error:', err);
      showToast('Bildirimler açılamadı: ' + (err?.message || 'Lütfen tekrar deneyin.'), 3800);
    } finally {
      pushBusy = false;
      updatePushUI();
    }
  }

  async function disablePushNotifications() {
    if (pushBusy || !pushSubscription) return;
    pushBusy = true;
    try {
      const endpoint = pushSubscription.endpoint;
      await fetch('/api/kumbara/push/subscribe', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint })
      }).catch(() => {});
      await pushSubscription.unsubscribe().catch(() => {});
      pushSubscription = null;
      await refreshPushStatus();
      updatePushUI();
      showToast('🔕 Bu cihazda bildirimler kapatıldı.');
    } finally {
      pushBusy = false;
      updatePushUI();
    }
  }

  async function sendTestPushNotification() {
    if (!pushSubscription?.endpoint) {
      showToast('Önce bildirimleri açmalısın.');
      return;
    }
    const testBtn = document.getElementById('pushTestBtn');
    if (testBtn) {
      testBtn.disabled = true;
      testBtn.textContent = 'Gönderiliyor...';
    }
    try {
      const res = await fetch('/api/kumbara/push/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: pushSubscription.endpoint, memberId: myMemberId })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        if (res.status === 410) {
          pushSubscription = null;
          updatePushUI();
        }
        showToast(json.error || 'Test bildirimi gönderilemedi.', 3600);
        return;
      }
      showToast('📲 Test bildirimi gönderildi — telefonunun bildirim çubuğunu kontrol et!', 3600);
    } catch (_) {
      showToast('Bağlantı hatası: test bildirimi gönderilemedi.');
    } finally {
      if (testBtn) {
        testBtn.disabled = false;
        testBtn.textContent = '📲 Test Bildirimi Gönder';
      }
    }
  }

  function renderMyFamilyBanner(summary, allowPay) {
    const banner = document.getElementById('myFamilyBanner');
    if (!banner) return;
    syncMyMemberSelect();
    banner.classList.remove('has-debt', 'is-creditor', 'is-settled');

    const found = myMemberId ? findMemberById(myMemberId) : null;
    if (!found) {
      banner.innerHTML = `
        <div class="my-family-prompt">
          <span class="my-family-prompt-label">👤 Bireysel giriş yap: Adını seç, hem hesap durumunu gör hem bildirimleri aç!</span>
          <button class="btn btn-xs btn-primary" type="button" data-open-member-login="1">👤 Adımı Seç</button>
        </div>
      `;
      return;
    }

    const { member, family: fam } = found;
    const myDebts = summary.transfers.filter((t) => t.fromId === fam.id);
    const myCredits = summary.transfers.filter((t) => t.toId === fam.id);
    const totalDebt = myDebts.reduce((s, t) => s + t.amount, 0);
    const totalCredit = myCredits.reduce((s, t) => s + t.amount, 0);

    let titleHtml = '';
    let subHtml = '';
    let payQuickBtn = '';

    if (totalDebt > 0.004) {
      banner.classList.add('has-debt');
      titleHtml = `👋 ${escapeHtml(member.name)} (${escapeHtml(fam.name)}) — Toplam <span class="tone-rose num">${formatTRYHtml(totalDebt, summary.whole)}</span> borcunuz görünüyor`;
      subHtml = myDebts
        .map((t) => `${escapeHtml(t.toName)} (${formatTRY(t.amount, summary.whole)})`)
        .join(' · ');
      if (allowPay && myDebts[0]) {
        const first = myDebts[0];
        payQuickBtn = `<button class="pay-enter-btn" type="button" data-my-quick-pay-from="${escapeHtml(first.fromId)}" data-my-quick-pay-to="${escapeHtml(first.toId)}" data-my-quick-pay-max="${escapeHtml(first.amount)}"><span>💳</span><span>Ödeme Gir</span></button>`;
      }
    } else if (totalCredit > 0.004) {
      banner.classList.add('is-creditor');
      titleHtml = `💚 ${escapeHtml(member.name)} (${escapeHtml(fam.name)}) — Toplam <span class="tone-green num">${formatTRYHtml(totalCredit, summary.whole)}</span> alacağınız bekliyor`;
      subHtml = myCredits
        .map((t) => `${escapeHtml(t.fromName)} (${formatTRY(t.amount, summary.whole)})`)
        .join(' · ');
    } else {
      banner.classList.add('is-settled');
      titleHtml = `🎉 ${escapeHtml(member.name)} (${escapeHtml(fam.name)}) — Güncel borcunuz yok, her şey tamam!`;
      subHtml = 'Tüm hesaplarınız şu an için denk görünüyor.';
    }

    const isPushActive = Boolean(pushSubscription && 'Notification' in window && Notification.permission === 'granted');
    const pushBtnHtml = `<button id="bannerPushToggleBtn" class="push-pill-btn ${isPushActive ? 'is-active' : isCloudMode ? 'needs-attention' : ''}" type="button" data-open-push-settings="1">${isPushActive ? '🔔 Bildirim Açık' : '🔔 Bildirimleri Aç'}</button>`;

    banner.innerHTML = `
      <div class="my-family-status-left">
        <span class="party-dot" style="background:${escapeHtml(fam.color || '#D96B4A')};width:10px;height:10px;border-radius:50%;flex-shrink:0;"></span>
        <div class="my-family-status-text">
          <div class="my-family-status-title">${titleHtml}</div>
          <div class="my-family-status-sub">${subHtml}</div>
        </div>
      </div>
      <div class="my-family-status-actions">
        ${payQuickBtn}
        ${pushBtnHtml}
        <button class="btn btn-xs btn-ghost" type="button" data-open-member-login="1" title="Farklı kişi seç">Değiştir</button>
      </div>
    `;
  }

  // ---------- Planned Birthday Celebrations (Surprise-Protected) ----------
  function getVisibleCelebrations() {
    if (!myMemberId) return [];
    const list = Array.isArray(state.celebrations) ? state.celebrations : [];
    return list.filter((c) => c && c.date && (!c.memberId || c.memberId !== myMemberId));
  }

  function renderCelebrationsCard() {
    const listEl = document.getElementById('celebrationsList');
    if (!listEl) return;

    if (!myMemberId) {
      listEl.innerHTML = `
        <div class="upcoming-empty-cta">
          <span>🤫 Planlanan kutlama günlerini görmek için önce kendi adını seç.</span>
          <button class="btn btn-xs btn-primary" type="button" data-open-member-login="1">👤 Adımı Seç</button>
        </div>
      `;
      return;
    }

    const visible = getVisibleCelebrations();
    if (visible.length === 0) {
      listEl.innerHTML = `
        <div class="upcoming-empty-cta">
          <span>🎉 Henüz yaklaşan bir kutlama günü planlanmadı. Kutlama günü belirlediğinde doğum günü sahibi hariç tüm ekibe bildirim gider!</span>
        </div>
      `;
      return;
    }

    const sorted = [...visible].sort((a, b) => {
      const da = getDaysUntilISO(a.date);
      const db = getDaysUntilISO(b.date);
      const aPast = da !== null && da < 0;
      const bPast = db !== null && db < 0;
      if (aPast !== bPast) return aPast ? 1 : -1;
      if (!aPast) return (da ?? 999) - (db ?? 999);
      return (db ?? -999) - (da ?? -999);
    });

    listEl.innerHTML = sorted
      .map((cel) => {
        const daysUntil = getDaysUntilISO(cel.date);
        const isToday = daysUntil === 0;
        const isTomorrow = daysUntil === 1;
        const isPast = daysUntil !== null && daysUntil < 0;
        const isSoon = daysUntil !== null && daysUntil >= 0 && daysUntil <= 7;

        const fam = cel.familyId ? findFamilyById(cel.familyId) : null;
        const color = fam?.color || '#D96B4A';
        const dateFull = formatCelebrationDateFullTR(cel.date);
        const timePart = cel.time ? ` · ⏰ Saat ${escapeHtml(cel.time)}` : '';

        let badgeTxt = '';
        if (isToday) badgeTxt = '🎉 Bugün!';
        else if (isTomorrow) badgeTxt = '⏰ Yarın!';
        else if (isPast) badgeTxt = `${Math.abs(daysUntil)} gün önceydi`;
        else badgeTxt = `${daysUntil} gün kaldı`;

        const surpriseTag = cel.memberId
          ? `<span class="surprise-pill" title="Doğum günü sahibine gizlidir ve bildirim gitmez">🤫 ${escapeHtml(cel.memberName)}'a gizli</span>`
          : `<span class="surprise-pill">✨ Grup Dışı</span>`;

        const plannerMeta = cel.createdByName
          ? `Planlayan: ${escapeHtml(cel.createdByName)} · `
          : '';

        return `
          <div class="celebration-item ${isToday ? 'is-today' : ''} ${isPast ? 'is-past' : ''}">
            <div class="celebration-left">
              <div class="celebration-title-row">
                <span class="party-dot" style="background:${escapeHtml(color)};width:9px;height:9px;border-radius:50%;flex-shrink:0;"></span>
                <span class="celebration-name">🎂 ${escapeHtml(cel.memberName)} Kutlaması</span>
                ${surpriseTag}
              </div>
              <div class="celebration-date-line">📅 ${escapeHtml(dateFull)}${timePart}</div>
              ${cel.note ? `<div class="celebration-note-line">📍 ${escapeHtml(cel.note)}</div>` : ''}
              <div class="celebration-meta-line">${plannerMeta}🔔 Anında + 1 gün kala (09:00) + Kutlama sabahı (09:00)</div>
            </div>
            <div class="celebration-right">
              <span class="countdown-pill ${isSoon ? 'is-soon' : ''}">${badgeTxt}</span>
              <div class="celebration-actions">
                <button class="btn btn-xs btn-outline" type="button" data-edit-celebration="${escapeHtml(cel.id)}">Düzenle</button>
                <button class="btn btn-xs btn-danger-ghost" type="button" data-delete-celebration="${escapeHtml(cel.id)}">Sil</button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function updateCelebrationSurpriseHint() {
    const sel = document.getElementById('celebrationMemberSelect');
    const extWrap = document.getElementById('celebrationExternalWrap');
    const hintEl = document.getElementById('celebrationSurpriseHintText');
    if (!sel || !hintEl) return;

    const val = sel.value;
    const isExternal = val === '__external__';
    if (extWrap) extWrap.classList.toggle('hidden', !isExternal);

    if (isExternal) {
      hintEl.textContent = 'Grup dışı bir kişi olduğu için bildirimi açık olan tüm grup üyelerinin telefonuna bildirim gönderilecek.';
      return;
    }
    const found = findMemberById(val);
    const name = found ? found.member.name : 'Doğum günü sahibi';
    hintEl.textContent = `${name} için tam sürpriz koruması aktif: ${name} telefonuna bildirim gitmeyecek ve kendi ekranında bu kutlama planını görmeyecek.`;
  }

  function openCelebrationModal(opts = {}) {
    if (!myMemberId) {
      openMemberLoginModal(false);
      showToast('Önce kendi adını seç, ardından kutlama günü belirleyebilirsin.');
      return;
    }

    const idInput = document.getElementById('celebrationIdInput');
    const titleEl = document.getElementById('celebrationModalTitle');
    const memberSel = document.getElementById('celebrationMemberSelect');
    const extInput = document.getElementById('celebrationExternalInput');
    const dateInput = document.getElementById('celebrationDateInput');
    const timeInput = document.getElementById('celebrationTimeInput');
    const noteInput = document.getElementById('celebrationNoteInput');
    const errBox = document.getElementById('celebrationFormError');
    if (!memberSel) return;

    errBox.classList.add('hidden');
    errBox.textContent = '';

    const editing = opts.celebrationId
      ? (state.celebrations || []).find((c) => c.id === opts.celebrationId)
      : null;

    const optionsHtml = [];
    state.families.forEach((fam) => {
      const eligibleMembers = (fam.members || []).filter((m) => m.id !== myMemberId);
      if (eligibleMembers.length === 0) return;
      optionsHtml.push(`<optgroup label="${escapeHtml(fam.name)}">`);
      eligibleMembers.forEach((m) => {
        optionsHtml.push(`<option value="${escapeHtml(m.id)}">${escapeHtml(m.name)}</option>`);
      });
      optionsHtml.push('</optgroup>');
    });
    optionsHtml.push('<option value="__external__">✨ Grup Dışı Kişi...</option>');
    memberSel.innerHTML = optionsHtml.join('');

    if (editing) {
      titleEl.textContent = '✏️ Kutlama Planını Düzenle';
      idInput.value = editing.id;
      if (editing.memberId) {
        memberSel.value = editing.memberId;
        extInput.value = '';
      } else {
        memberSel.value = '__external__';
        extInput.value = editing.memberName || '';
      }
      dateInput.value = editing.date || todayISO();
      timeInput.value = editing.time || '';
      noteInput.value = editing.note || '';
    } else {
      titleEl.textContent = '🎉 Kutlama Günü Belirle';
      idInput.value = '';
      if (opts.memberId && opts.memberId !== myMemberId) {
        memberSel.value = opts.memberId;
      }
      extInput.value = '';
      dateInput.value = opts.date || todayISO();
      timeInput.value = '';
      noteInput.value = '';
    }

    updateCelebrationSurpriseHint();
    openModal('celebrationModal');
  }

  async function deleteCelebrationById(celId) {
    const cel = (state.celebrations || []).find((c) => c.id === celId);
    if (!cel) return;
    if (!confirm(`${cel.memberName} için planlanan kutlama günü (${formatDateTR(cel.date)}) silinsin mi?`)) {
      return;
    }

    if (isCloudMode && !isPreviewReadonly) {
      try {
        const headers = { 'Content-Type': 'application/json' };
        if (myMemberId) headers['X-Member-Id'] = myMemberId;
        const res = await fetch('/api/kumbara/celebration', {
          method: 'DELETE',
          headers,
          body: JSON.stringify({ celebrationId: celId })
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.ok) {
          showToast(json.error || 'Kutlama planı silinemedi.', 3400);
          return;
        }
        if (json.data) {
          state = normalizeState(json.data);
        } else {
          state.celebrations = (state.celebrations || []).filter((c) => c.id !== celId);
        }
        cloudUpdatedAt = json.updatedAt || new Date().toISOString();
        renderAll();
        showToast('Kutlama planı silindi.');
      } catch (_) {
        showToast('Bağlantı hatası: kutlama planı silinemedi.');
      }
    } else {
      state.celebrations = (state.celebrations || []).filter((c) => c.id !== celId);
      saveState();
      renderAll();
      showToast('Kutlama planı silindi.');
    }
  }

  function renderUpcomingBirthdays() {
    const card = document.getElementById('upcomingBirthdaysCard');
    const listEl = document.getElementById('upcomingBirthdaysList');
    const subEl = document.getElementById('upcomingBirthdaysSub');
    if (!card || !listEl) return;

    const upcoming = getUpcomingBirthdays(state.families);
    const ro = isReadonly();

    if (upcoming.length === 0) {
      if (ro) {
        card.classList.add('hidden');
        return;
      }
      card.classList.remove('hidden');
      if (subEl) subEl.textContent = 'Henüz kimseye doğum günü tarihi girilmedi';
      listEl.innerHTML = `
        <div class="upcoming-empty-cta" style="grid-column: 1 / -1;">
          <span>🎂 Aile &amp; Katsayı Havuzu'ndan kişilere doğum günü (GG.AA) ekleyerek burada otomatik geri sayım görebilirsiniz.</span>
          <button class="btn btn-xs btn-outline" type="button" data-open-family-dates="1">📅 Tarih Ekle</button>
        </div>
      `;
      return;
    }

    card.classList.remove('hidden');
    const nextItems = upcoming.slice(0, 4);
    const first = nextItems[0];
    if (subEl) {
      subEl.textContent =
        first.daysUntil === 0
          ? `🎉 Bugün ${first.member.name} için doğum günü!`
          : first.daysUntil === 1
          ? `⏰ Yarın ${first.member.name} için doğum günü!`
          : `En yakın: ${first.member.name} (${first.label} · ${first.daysUntil} gün kaldı)`;
    }

    const visibleCelebrations = getVisibleCelebrations();

    listEl.innerHTML = nextItems
      .map((item) => {
        const isToday = item.daysUntil === 0;
        const isSoon = item.daysUntil <= 14;
        const isSelf = Boolean(myMemberId && item.member.id === myMemberId);
        const plannedCel = !isSelf
          ? visibleCelebrations.find((c) => c.memberId === item.member.id && (getDaysUntilISO(c.date) ?? -1) >= 0)
          : null;
        const badgeTxt = isToday
          ? '🎉 Bugün!'
          : item.daysUntil === 1
          ? '⏰ Yarın!'
          : `${item.daysUntil} gün kaldı`;
        const openEventBtn = !ro
          ? `<button class="btn btn-xs btn-outline" type="button" data-create-bday-member="${escapeHtml(item.member.id)}" data-create-bday-iso="${escapeHtml(item.nextIso)}" title="${escapeHtml(item.member.name)} için yeni kumbara aç">+ Kumbara Aç</button>`
          : '';
        const planCelBtn = !isSelf
          ? `<button class="btn btn-xs btn-ghost" type="button" data-plan-cel-member="${escapeHtml(item.member.id)}" data-plan-cel-iso="${escapeHtml(item.nextIso)}" title="${escapeHtml(item.member.name)} için kutlama günü belirle">${plannedCel ? `🎉 ${escapeHtml(formatCelebrationDateShortTR(plannedCel.date))}` : '🎉 Kutlama Planla'}</button>`
          : '';
        return `
          <div class="upcoming-item ${isToday ? 'is-today' : ''}">
            <div class="upcoming-left">
              <div class="upcoming-name">
                <span class="party-dot" style="background:${escapeHtml(item.family.color || '#D96B4A')};width:8px;height:8px;border-radius:50%;flex-shrink:0;"></span>
                <span>${escapeHtml(item.member.name)}</span>
              </div>
              <div class="upcoming-meta">${escapeHtml(item.family.name)} · 🎂 ${escapeHtml(item.label)}</div>
            </div>
            <div class="upcoming-right">
              <span class="countdown-pill ${isSoon ? 'is-soon' : ''}">${badgeTxt}</span>
              ${planCelBtn}
              ${openEventBtn}
            </div>
          </div>
        `;
      })
      .join('');
  }

  function syncYearFilterSelects() {
    const years = Array.from(
      new Set(state.events.map(getEventYear).filter(Boolean))
    ).sort((a, b) => b.localeCompare(a));

    if (archiveYearFilter !== 'all' && !years.includes(archiveYearFilter)) {
      archiveYearFilter = 'all';
    }

    const selects = [
      document.getElementById('overviewYearFilter'),
      document.getElementById('sidebarYearFilter')
    ];

    selects.forEach((sel) => {
      if (!sel) return;
      if (years.length <= 1) {
        sel.classList.add('hidden');
        return;
      }
      sel.classList.remove('hidden');
      sel.innerHTML =
        `<option value="all">Tüm Yıllar</option>` +
        years.map((y) => `<option value="${escapeHtml(y)}">${escapeHtml(y)}</option>`).join('');
      sel.value = archiveYearFilter;
    });
  }

  function renderOverview(summary) {
    const statusPill = document.getElementById('overviewStatusPill');
    if (statusPill) {
      if (summary.isAllComplete) {
        statusPill.textContent = '🎉 Tüm Hesaplar Kapandı';
        statusPill.classList.add('complete');
      } else {
        statusPill.textContent = '👻 Genel Mahsup';
        statusPill.classList.remove('complete');
      }
    }

    const countMeta = document.getElementById('overviewCountMeta');
    if (countMeta) {
      countMeta.textContent = `${summary.eventCount} doğum günü`;
    }

    const lockOvToggle = document.getElementById('lockOverviewPayToggle');
    if (lockOvToggle) {
      lockOvToggle.checked = Boolean(state.lockOverviewPayments);
    }

    // Net Settlement List (Kim Kime Ne Kadar Borçlu? + Kısmi / Tam Ödeme Girişi)
    const allowPay = canEnterOverviewPayments();
    renderMyFamilyBanner(summary, allowPay);
    const settlementList = document.getElementById('overviewSettlementList');
    const settlementSub = document.getElementById('overviewSettlementSub');
    if (settlementSub) {
      settlementSub.textContent = allowPay
        ? 'Ödeme yaptığınızda "Ödeme Gir" tuşuyla kısmi veya tam tutar girin — kalan borçtan otomatik düşer'
        : 'Tüm doğum günleri birleştirilip yapılan ödemeler düşüldükten sonraki güncel net tablo';
    }
    if (settlementList) {
      if (summary.transfers.length === 0) {
        settlementList.innerHTML =
          summary.grandTotalSpent > 0
            ? `<div class="empty-box">Tüm doğum günlerinde hesaplar kapandı, kimsenin kimseye borcu bulunmuyor.</div>`
            : `<div class="empty-box">Henüz tutar girilmiş bir doğum günü yok.</div>`;
      } else {
        settlementList.innerHTML = summary.transfers
          .map((t) => {
            const srcLabel =
              t.sourceNames.length === 1
                ? t.sourceNames[0]
                : t.sourceNames.length > 1
                ? `${t.sourceNames.length} etkinlikten net (${t.sourceNames.slice(0, 2).join(', ')}${t.sourceNames.length > 2 ? '…' : ''})`
                : '';
            const partialBadge =
              t.paidOnPair > 0.004
                ? `<span class="partial-paid-badge">${SVG_ICONS.check} ${formatTRYHtml(t.paidOnPair, summary.whole)} ödendi</span>`
                : '';
            const payBtnHtml = allowPay
              ? `<button class="pay-enter-btn" type="button" data-open-pay-from="${escapeHtml(t.fromId)}" data-open-pay-to="${escapeHtml(t.toId)}" data-open-pay-max="${escapeHtml(t.amount)}"><span>💳</span><span>Ödeme Gir</span></button>`
              : '';
            const flashClass = lastFlashKey === `ov:${t.key}` ? 'just-paid' : '';
            const isMine = Boolean(myFamilyId && (t.fromId === myFamilyId || t.toId === myFamilyId));
            const fromTag = myFamilyId && t.fromId === myFamilyId ? `<span class="my-family-tag">Sen</span>` : '';
            const toTag = myFamilyId && t.toId === myFamilyId ? `<span class="my-family-tag">Sen</span>` : '';
            return `
              <div class="transfer-row ${flashClass} ${isMine ? 'is-my-family' : ''}">
                <div class="transfer-flow-wrap">
                  <div class="transfer-flow">
                    <span class="transfer-party">
                      <span class="party-dot" style="background:${escapeHtml(t.fromColor)}"></span>
                      ${escapeHtml(t.fromName)}${fromTag}
                    </span>
                    <span class="transfer-arrow">${SVG_ICONS.arrowRight}</span>
                    <span class="transfer-party">
                      <span class="party-dot" style="background:${escapeHtml(t.toColor)}"></span>
                      ${escapeHtml(t.toName)}${toTag}
                    </span>
                  </div>
                  ${srcLabel || partialBadge ? `<div class="transfer-sub-meta">${srcLabel ? `<span>🎂 ${escapeHtml(srcLabel)}</span>` : ''}${partialBadge}</div>` : ''}
                </div>
                <div class="transfer-right">
                  <strong class="transfer-amount num">${formatTRYHtml(t.amount, summary.whole)}</strong>
                  ${payBtnHtml}
                </div>
              </div>
            `;
          })
          .join('');
      }
    }

    const openAllLabel = document.getElementById('openAllPaymentsLabel');
    if (openAllLabel) {
      openAllLabel.textContent =
        summary.paymentCount > 0
          ? `Tüm Ödemeleri Görüntüle (${summary.paymentCount})`
          : 'Tüm Ödemeleri Görüntüle';
    }

    // Keep All Payments Modal synced
    renderAllPaymentsModal(summary);

    // KPI Cards
    animateCurrency('ovKpiTotal', summary.grandTotalSpent, summary.whole);
    const ovEventsSub = document.getElementById('ovKpiEventsSub');
    if (ovEventsSub) ovEventsSub.textContent = `${summary.eventCount} doğum günü toplamı`;

    animateCurrency('ovKpiPaid', summary.grandPaidTotal, summary.whole);
    const ovCompSub = document.getElementById('ovKpiCompletedSub');
    if (ovCompSub) ovCompSub.textContent = `${summary.paymentCount} ödeme kaydı`;

    animateCurrency('ovKpiRemaining', summary.netRemainingTotal, summary.whole);
    const ovTrSub = document.getElementById('ovKpiTransfersSub');
    if (ovTrSub) {
      ovTrSub.textContent =
        summary.transfers.length === 0
          ? 'Tüm hesaplar kapandı'
          : `${summary.transfers.length} net transfer bekliyor`;
    }

    animatePercent('ovKpiPercent', summary.percent);
    const ovStatusSub = document.getElementById('ovKpiStatusSub');
    if (ovStatusSub) {
      ovStatusSub.textContent = summary.isAllComplete ? 'Tamamlandı 🎉' : 'Genel tahsilat oranı';
    }

    const ovProgPct = document.getElementById('ovProgressPercent');
    const ovProgFill = document.getElementById('ovProgressFill');
    if (ovProgPct) ovProgPct.textContent = `%${summary.percent}`;
    if (ovProgFill) ovProgFill.style.width = `${summary.percent}%`;

    // Celebrate with grand confetti when all debts hit ₺0
    if (lastOverviewComplete === false && summary.isAllComplete && summary.grandTotalSpent > 0) {
      launchConfetti(true);
      showToast('🎉 Harika! Tüm borçlar %100 kapandı! 👻', 3800);
    }
    lastOverviewComplete = summary.isAllComplete;
    lastFlashKey = null;

    // Planned Birthday Celebrations & Upcoming Birthdays Countdown Card
    renderCelebrationsCard();
    renderUpcomingBirthdays();

    // Sync Year & Archive Status Filters
    syncYearFilterSelects();
    const hasAnyArchived = summary.eventItems.some(({ evt }) => Boolean(evt.archived));
    const filterBar = document.getElementById('overviewArchiveFilters');
    const statusSeg = filterBar ? filterBar.querySelector('.archive-status-seg') : null;
    if (statusSeg) {
      statusSeg.classList.toggle('hidden', !hasAnyArchived);
      if (!hasAnyArchived && archiveStatusFilter !== 'all') {
        archiveStatusFilter = 'all';
      }
      statusSeg.querySelectorAll('[data-archive-status]').forEach((b) => {
        b.classList.toggle('active', b.dataset.archiveStatus === archiveStatusFilter);
      });
    }

    // Clickable Events Grid (filtered by year & archived status, with Gift Note!)
    const evList = document.getElementById('overviewEventsList');
    if (evList) {
      const filteredItems = summary.eventItems.filter(({ evt }) => {
        if (archiveYearFilter !== 'all' && getEventYear(evt) !== archiveYearFilter) return false;
        if (archiveStatusFilter === 'active' && evt.archived) return false;
        if (archiveStatusFilter === 'archived' && !evt.archived) return false;
        return true;
      });

      if (filteredItems.length === 0) {
        evList.innerHTML = `<div class="empty-box" style="grid-column:1/-1;">Seçili filtreye uygun doğum günü bulunamadı.</div>`;
      } else {
        evList.innerHTML = filteredItems
          .map(({ evt, calc }) => {
            const badgeTxt = evt.archived
              ? 'Tamamlandı'
              : calc.hasSettlement
              ? `${calc.transfers.length} transfer`
              : `${calc.rows.length} aile`;
            const badgeCls = evt.archived ? 'mini-status done' : 'mini-status pending';
            const giftTxt = getEventGiftSummary(evt, calc);
            return `
              <button class="overview-event-card ${evt.archived ? 'is-archived' : ''}" type="button" data-open-event="${escapeHtml(evt.id)}">
                <div class="ov-ev-top">
                  <div style="min-width:0;">
                    <div class="ov-ev-title">${escapeHtml(evt.title || 'İsimsiz Doğum Günü')}</div>
                    <div class="ov-ev-date num">${escapeHtml(formatDateTR(evt.date))}</div>
                  </div>
                  <span class="${badgeCls}">${escapeHtml(badgeTxt)}</span>
                </div>
                ${giftTxt ? `<div class="ov-ev-gift">🎁 ${escapeHtml(giftTxt)}</div>` : ''}
                <div class="ov-ev-bottom">
                  <span class="ov-ev-amount num">${formatTRYHtml(calc.giftAmount, calc.whole)}</span>
                  <span class="ov-ev-link">Detay ${SVG_ICONS.chevronRight}</span>
                </div>
              </button>
            `;
          })
          .join('');
      }
    }
  }

  function renderAllPaymentsModal(summary) {
    const subEl = document.getElementById('allPaymentsModalSub');
    if (subEl) {
      subEl.textContent = `${summary.eventCount} doğum günü · Toplam harcama ${formatTRY(summary.grandTotalSpent, summary.whole)} · Ödenen ${formatTRY(summary.grandPaidTotal, summary.whole)} · Kalan ${formatTRY(summary.netRemainingTotal, summary.whole)}`;
    }

    // 0. Fun Group Stats & Awards Strip
    const awardsEl = document.getElementById('groupAwardsGrid');
    if (awardsEl) {
      const awards = [];
      awards.push({
        title: '🎂 Toplam Kutlama',
        winner: `${summary.eventCount} Doğum Günü`,
        detail: `Toplam ${formatTRY(summary.grandTotalSpent, summary.whole)}`
      });

      const topSponsor = [...summary.familyRows]
        .filter((r) => r.rawOutOfPocket > 0.004)
        .sort((a, b) => b.rawOutOfPocket - a.rawOutOfPocket)[0];
      if (topSponsor) {
        awards.push({
          title: '👑 Kumbara Sponsoru',
          winner: topSponsor.family.name,
          detail: `${formatTRY(topSponsor.rawOutOfPocket, summary.whole)} peşin harcama`
        });
      }

      const payCountByFam = {};
      (summary.paymentHistory || []).forEach((p) => {
        payCountByFam[p.fromId] = (payCountByFam[p.fromId] || 0) + 1;
      });
      const topPayer = [...summary.familyRows]
        .filter((r) => r.sentPayments > 0.004)
        .sort((a, b) => b.sentPayments - a.sentPayments)[0];
      if (topPayer) {
        const cnt = payCountByFam[topPayer.family.id] || 0;
        awards.push({
          title: '⚡ Ödeme Yıldızı',
          winner: topPayer.family.name,
          detail: `${formatTRY(topPayer.sentPayments, summary.whole)}${cnt ? ` (${cnt} ödeme)` : ''}`
        });
      }

      const biggestEvent = [...summary.eventItems]
        .filter(({ calc }) => calc.giftAmount > 0.004)
        .sort((a, b) => b.calc.giftAmount - a.calc.giftAmount)[0];
      if (biggestEvent) {
        awards.push({
          title: '🎉 En Büyük Kutlama',
          winner: biggestEvent.evt.title || 'Doğum Günü',
          detail: formatTRY(biggestEvent.calc.giftAmount, biggestEvent.calc.whole)
        });
      }

      awardsEl.innerHTML = awards
        .map(
          (a) => `
          <div class="award-card">
            <span class="award-icon-title">${escapeHtml(a.title)}</span>
            <strong class="award-winner">${escapeHtml(a.winner)}</strong>
            <span class="award-detail num">${escapeHtml(a.detail)}</span>
          </div>
        `
        )
        .join('');
    }

    // 1. Complete Family Ledger from the beginning
    const famLedgerEl = document.getElementById('allPaymentsFamilyLedger');
    if (famLedgerEl) {
      if (summary.familyRows.length === 0) {
        famLedgerEl.innerHTML = `<div class="empty-box">Henüz aktif aile verisi bulunmuyor.</div>`;
      } else {
        famLedgerEl.innerHTML = summary.familyRows
          .map((row) => {
            const fam = row.family;
            let statusHtml = `<span class="net-pill settled">Denk</span>`;
            if (row.remainingNet > 0.004) {
              statusHtml = `<span class="net-pill creditor">+${formatTRYHtml(row.remainingNet, summary.whole)} Alacaklı</span>`;
            } else if (row.remainingNet < -0.004) {
              statusHtml = `<span class="net-pill debtor">${formatTRYHtml(-row.remainingNet, summary.whole)} Borçlu</span>`;
            }
            const extraBadge = fam.isCore ? '' : `<span class="chip-tag extra">Ekstra</span>`;
            return `
              <div class="ledger-family-card">
                <div class="ledger-family-top">
                  <div class="ledger-family-name">
                    <span class="ledger-color-dot" style="background:${escapeHtml(fam.color || '#6366F1')}"></span>
                    <span>${escapeHtml(fam.name)}</span>
                    ${extraBadge}
                  </div>
                  ${statusHtml}
                </div>
                <div class="ledger-metrics-grid">
                  <div class="ledger-metric">
                    <span class="ledger-metric-label">Yaptığı Harcama</span>
                    <strong class="ledger-metric-val num">${formatTRYHtml(row.rawOutOfPocket, summary.whole)}</strong>
                  </div>
                  <div class="ledger-metric">
                    <span class="ledger-metric-label">Düşen Toplam Pay</span>
                    <strong class="ledger-metric-val num">${formatTRYHtml(row.totalShare, summary.whole)}</strong>
                  </div>
                  <div class="ledger-metric">
                    <span class="ledger-metric-label">Yaptığı Ödeme</span>
                    <strong class="ledger-metric-val num ${row.sentPayments > 0 ? 'is-green' : ''}">${formatTRYHtml(row.sentPayments, summary.whole)}</strong>
                  </div>
                  <div class="ledger-metric">
                    <span class="ledger-metric-label">Aldığı Ödeme</span>
                    <strong class="ledger-metric-val num ${row.receivedPayments > 0 ? 'is-green' : ''}">${formatTRYHtml(row.receivedPayments, summary.whole)}</strong>
                  </div>
                </div>
              </div>
            `;
          })
          .join('');
      }
    }

    // 2. Recorded Payments History
    const histCountEl = document.getElementById('allPaymentsHistoryCount');
    if (histCountEl) histCountEl.textContent = String(summary.paymentHistory.length);

    const histList = document.getElementById('overviewPaymentsHistoryList');
    const allowDelete = canDeleteOverviewPayments();
    if (histList) {
      if (summary.paymentHistory.length === 0) {
        histList.innerHTML = `<div class="empty-box">Henüz ödeme kaydı girilmedi. Ana sayfadaki "Ödeme Gir" tuşuyla kısmi veya tam ödeme ekleyebilirsiniz.</div>`;
      } else {
        histList.innerHTML = summary.paymentHistory
          .map((p) => {
            const metaParts = [];
            if (p.date) metaParts.push(formatDateTR(p.date));
            if (p.note) metaParts.push(p.note);
            const undoBtn = allowDelete
              ? `<button class="btn btn-xs btn-danger-ghost" type="button" data-delete-settlement-pay="${escapeHtml(p.id)}" title="Bu ödemeyi geri al (Sadece yönetici)">Geri Al</button>`
              : '';
            return `
              <div class="history-row">
                <div class="history-left">
                  <div class="history-flow">
                    <span>${escapeHtml(p.fromName)}</span>
                    <span class="transfer-arrow">${SVG_ICONS.arrowRight}</span>
                    <span>${escapeHtml(p.toName)}</span>
                  </div>
                  ${metaParts.length > 0 ? `<div class="history-meta num">${escapeHtml(metaParts.join(' · '))}</div>` : ''}
                </div>
                <div class="history-right">
                  <strong class="history-amount num">+${formatTRYHtml(p.amount, summary.whole)}</strong>
                  ${undoBtn}
                </div>
              </div>
            `;
          })
          .join('');
      }
    }

    // 3. Past Gifts Archive (Never buy the same gift twice!)
    const giftArchiveEl = document.getElementById('giftArchiveList');
    if (giftArchiveEl) {
      if (!summary.eventItems || summary.eventItems.length === 0) {
        giftArchiveEl.innerHTML = `<div class="empty-box">Henüz doğum günü kaydı bulunmuyor.</div>`;
      } else {
        giftArchiveEl.innerHTML = summary.eventItems
          .map(({ evt, calc }) => {
            const giftTxt = getEventGiftSummary(evt, calc) || 'Hediye açıklaması girilmemiş';
            const dateStr = formatDateTR(evt.date);
            return `
              <div class="ledger-expense-row">
                <div>
                  <div class="ledger-expense-title">🎂 ${escapeHtml(evt.title || 'Doğum Günü')}</div>
                  <div class="ledger-expense-sub">🎁 ${escapeHtml(giftTxt)}${dateStr ? ` · ${escapeHtml(dateStr)}` : ''}</div>
                </div>
                <strong class="ledger-expense-amt num">${formatTRYHtml(calc.giftAmount, calc.whole)}</strong>
              </div>
            `;
          })
          .join('');
      }
    }

    // 4. Out-of-Pocket Expenses Breakdown Across All Birthdays
    const expLedgerEl = document.getElementById('allPaymentsExpensesLedger');
    if (expLedgerEl) {
      if (!summary.outOfPocketLogs || summary.outOfPocketLogs.length === 0) {
        expLedgerEl.innerHTML = `<div class="empty-box">Çoklu harcama kalemi girilmiş doğum günü bulunmuyor.</div>`;
      } else {
        expLedgerEl.innerHTML = summary.outOfPocketLogs
          .map((log) => {
            const datePart = log.eventDate ? ` · ${formatDateTR(log.eventDate)}` : '';
            return `
              <div class="ledger-expense-row">
                <div>
                  <div class="ledger-expense-title">${escapeHtml(log.eventTitle)} — ${escapeHtml(log.itemTitle)}</div>
                  <div class="ledger-expense-sub">Peşin Ödeyen: ${escapeHtml(log.payersText)}${escapeHtml(datePart)}</div>
                </div>
                <strong class="ledger-expense-amt num">${formatTRYHtml(log.amount, summary.whole)}</strong>
              </div>
            `;
          })
          .join('');
      }
    }
  }

  function applyReadonlyChrome() {
    const ro = isReadonly();
    document.body.classList.toggle('readonly-mode', ro);

    const banner = document.getElementById('readonlyBanner');
    const bannerDot = document.getElementById('bannerDot');
    const bannerText = document.getElementById('readonlyBannerText');
    const refreshBtn = document.getElementById('cloudRefreshBtn');
    const saveBtn = document.getElementById('cloudSaveBtn');
    const loginBtn = document.getElementById('openAdminLoginBtn');
    const logoutBtn = document.getElementById('adminLogoutBtn');
    const exitBtn = document.getElementById('exitPreviewBtn');
    const importSharedBtn = document.getElementById('copySharedToLocalBtn');

    [refreshBtn, saveBtn, loginBtn, logoutBtn, exitBtn, importSharedBtn].forEach((b) => {
      if (b) b.classList.add('hidden');
    });
    bannerDot.classList.remove('live');

    if (isSharedLinkMode) {
      banner.classList.remove('hidden');
      bannerText.textContent = 'Paylaşım Görünümü';
      bannerText.title = 'Salt-Okunur Paylaşım Görünümü — Öcüler Kumbara';
      importSharedBtn.classList.remove('hidden');
    } else if (isPreviewReadonly) {
      banner.classList.remove('hidden');
      bannerText.textContent = 'Grup Önizleme';
      bannerText.title = 'Grup Gözüyle Önizleme Modu';
      exitBtn.classList.remove('hidden');
    } else if (isCloudMode) {
      banner.classList.remove('hidden');
      bannerDot.classList.add('live');
      if (isAdminAuthenticated) {
        bannerText.textContent = 'Yönetici Modu';
        bannerText.title = 'Yönetici Modu (Canlı Bulut)';
        saveBtn.classList.remove('hidden');
        logoutBtn.classList.remove('hidden');
      } else {
        const shortTs = formatShortTimeTR(cloudUpdatedAt);
        const fullTs = formatDateTimeTR(cloudUpdatedAt);
        bannerText.textContent = shortTs ? `Canlı · ${shortTs}` : 'Canlı';
        bannerText.title = fullTs
          ? `Canlı Görüntüleme Modu · Son güncelleme: ${fullTs}`
          : 'Canlı Görüntüleme Modu';
        refreshBtn.classList.remove('hidden');
        loginBtn.classList.remove('hidden');
      }
    } else {
      banner.classList.add('hidden');
    }

    updateCloudSyncPill();
  }

  function renderSidebar(summary) {
    const listEl = document.getElementById('eventList');
    const countEl = document.getElementById('eventCountBadge');
    countEl.textContent = state.events.length;

    const ovBtn = document.getElementById('sidebarOverviewBtn');
    const ovStatus = document.getElementById('sidebarOverviewStatus');
    const ovTotal = document.getElementById('sidebarOverviewTotal');
    if (ovBtn) ovBtn.classList.toggle('active', currentView === 'overview');
    if (summary && ovStatus) {
      if (summary.isAllComplete) {
        ovStatus.textContent = 'Tamam';
        ovStatus.className = 'mini-status done';
      } else {
        ovStatus.textContent =
          summary.transfers.length > 0 ? `${summary.transfers.length} borç` : 'Özet';
        ovStatus.className = 'mini-status pending';
      }
    }
    if (summary && ovTotal) {
      ovTotal.textContent = formatTRY(summary.grandTotalSpent, summary.whole);
    }

    const sorted = [...state.events]
      .filter((evt) => archiveYearFilter === 'all' || getEventYear(evt) === archiveYearFilter)
      .sort((a, b) => Number(Boolean(a.archived)) - Number(Boolean(b.archived)) || (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));

    listEl.innerHTML = sorted
      .map((evt) => {
        const calc = calculateEvent(evt, state.families);
        const active = currentView === 'event' && evt.id === state.activeEventId ? 'active' : '';
        const badgeTxt = evt.archived
          ? 'Tamam'
          : calc.hasSettlement
          ? `${calc.transfers.length} transfer`
          : `${calc.rows.length} aile`;
        const badgeCls = evt.archived ? 'mini-status done' : 'mini-status pending';

        return `
          <button class="event-item ${active}" type="button" data-select-event="${escapeHtml(evt.id)}">
            <div class="event-item-top">
              <span class="event-item-title">${escapeHtml(evt.title || 'İsimsiz Doğum Günü')}</span>
              <span class="${badgeCls}">${escapeHtml(badgeTxt)}</span>
            </div>
            <div class="event-item-meta">
              <span>${escapeHtml(formatDateTR(evt.date))}</span>
              <span>${escapeHtml(formatTRY(calc.giftAmount, calc.whole))}</span>
            </div>
          </button>
        `;
      })
      .join('');
  }

  function renderMainEvent(opts = {}) {
    const evt = getActiveEvent();
    if (!evt) return;

    const calc = calculateEvent(evt, state.families);
    const ro = isReadonly();

    // Header & status
    const statusPill = document.getElementById('eventStatusPill');
    if (evt.archived) {
      statusPill.textContent = '✅ Tamamlandı (Arşiv)';
      statusPill.classList.add('complete');
    } else {
      statusPill.textContent = calc.hasSettlement ? 'Çoklu Harcama & Mahsup' : 'Doğum Günü';
      statusPill.classList.remove('complete');
    }

    const archiveBtn = document.getElementById('archiveEventBtn');
    if (archiveBtn) {
      archiveBtn.textContent = evt.archived ? '📂 Aktif Yap' : '📦 Tamamlandı';
    }

    document.getElementById('heroDateDisplay').textContent = formatDateTR(evt.date);

    const titleInput = document.getElementById('eventTitleInput');
    if (document.activeElement !== titleInput) {
      titleInput.value = evt.title || '';
    }
    document.getElementById('eventTitleReadonly').textContent = evt.title || 'Doğum Günü';

    const amountInput = document.getElementById('giftAmountInput');
    const amountLabel = document.getElementById('giftAmountLabel');
    const totalHint = document.getElementById('expenseTotalHint');

    if (calc.isDetailed) {
      amountLabel.textContent = 'Toplam Harcama (₺)';
      amountInput.disabled = true;
      amountInput.value = calc.giftAmount ? calc.giftAmount : '';
      totalHint.classList.remove('hidden');
    } else {
      amountLabel.textContent = 'Hediye Tutarı (₺)';
      amountInput.disabled = false;
      if (document.activeElement !== amountInput) {
        amountInput.value = evt.giftAmount ? evt.giftAmount : '';
      }
      totalHint.classList.add('hidden');
    }

    const dateInput = document.getElementById('eventDateInput');
    if (document.activeElement !== dateInput) {
      dateInput.value = evt.date || '';
    }

    const giftNameInput = document.getElementById('giftNameInput');
    if (document.activeElement !== giftNameInput) {
      giftNameInput.value = evt.giftName || '';
    }

    const ibanInput = document.getElementById('ibanInput');
    if (document.activeElement !== ibanInput) {
      ibanInput.value = evt.iban || '';
    }

    // Expense Mode Buttons
    document.getElementById('expModeSimpleBtn').classList.toggle('active', !calc.isDetailed);
    document.getElementById('expModeMultiBtn').classList.toggle('active', calc.isDetailed);
    document.getElementById('expenseModeHint').textContent = calc.isDetailed
      ? 'Aşağıdan hediye, pasta vb. harcamaları ve ödeyen aileleri girin'
      : 'Hediye, pasta vb. ayrı ayrı ödendiyse "Çoklu Harcama" seçin';

    // Celebrant selector
    const isGroup = evt.celebrantType !== 'external';
    document.getElementById('modeGroupBtn').classList.toggle('active', isGroup);
    document.getElementById('modeExternalBtn').classList.toggle('active', !isGroup);
    document.getElementById('celebrantGroupPicker').classList.toggle('hidden', !isGroup);
    document.getElementById('celebrantExternalPicker').classList.toggle('hidden', isGroup);

    const selectEl = document.getElementById('celebrantSelect');
    const optionsHtml = state.families
      .map((fam) => {
        const opts = fam.members
          .map(
            (m) =>
              `<option value="${escapeHtml(m.id)}" ${evt.celebrantMemberId === m.id ? 'selected' : ''}>${escapeHtml(m.name)} (${escapeHtml(fam.name)} · ${formatWeight(m.weight)})</option>`
          )
          .join('');
        return `<optgroup label="${escapeHtml(fam.name)}">${opts}</optgroup>`;
      })
      .join('');
    selectEl.innerHTML = optionsHtml;

    const extInput = document.getElementById('externalNameInput');
    if (document.activeElement !== extInput) {
      extInput.value = evt.externalName || '';
    }

    // Readonly meta bar
    const metaBar = document.getElementById('readonlyMetaBar');
    const celebrantLabel = isGroup
      ? calc.excludedMemberName
        ? `${calc.excludedMemberName} (katsayısı hariç)`
        : 'Gruptan biri'
      : `${evt.externalName || 'Grup dışından'} (herkes dahil)`;

    const metaPills = [`<span class="meta-pill">${SVG_ICONS.cake}<span>${escapeHtml(celebrantLabel)}</span></span>`];
    if (evt.giftName) {
      metaPills.push(`<span class="meta-pill">${SVG_ICONS.gift}<span>${escapeHtml(evt.giftName)}</span></span>`);
    }
    if (evt.iban) {
      metaPills.push(`<span class="meta-pill">${SVG_ICONS.landmark}<span>${escapeHtml(evt.iban)}</span></span>`);
    }
    metaBar.innerHTML = metaPills.join('');

    // KPI Cards (Informational per-birthday breakdown; actual payments live on Overview)
    const eventKpiLabels = document.querySelectorAll('#eventView .kpi-card .kpi-label');
    if (eventKpiLabels.length >= 1) {
      eventKpiLabels[0].textContent = calc.isDetailed ? 'Toplam Harcama' : 'Toplam Hediye';
    }

    animateCurrency('kpiTotal', calc.giftAmount, calc.whole);
    document.getElementById('kpiUnitMeta').textContent = `1 katsayı = ${formatTRY(calc.unitCost, false)}`;
    document.getElementById('kpiWeight').textContent = formatWeight(calc.totalWeight);
    document.getElementById('kpiExcludedInfo').textContent =
      isGroup && calc.excludedMemberName
        ? `${calc.excludedMemberName} hariç tutuldu`
        : 'Tüm aktif kişiler dahil';

    const kpiFamCount = document.getElementById('kpiFamilyCount');
    if (kpiFamCount) kpiFamCount.textContent = String(calc.rows.length);
    const kpiFamSub = document.getElementById('kpiFamilySub');
    if (kpiFamSub) kpiFamSub.textContent = 'Aile bazlı katsayı paylaşımı';

    animateCurrency('kpiOutOfPocket', calc.hasSettlement ? calc.totalAssignedPayers : calc.giftAmount, calc.whole);
    const kpiTrSub = document.getElementById('kpiTransferSub');
    if (kpiTrSub) {
      kpiTrSub.textContent = calc.hasSettlement
        ? `${calc.transfers.length} mahsup · Ödeme Ana Sayfada`
        : 'Ödemeler Ana Sayfadan girilir';
    }

    // Expenses Card
    renderExpensesCard(evt, calc, ro, opts);

    // Family Toggles Grid
    renderFamilyToggles(evt);

    // Rounding toggle
    document.getElementById('roundToggle').checked = Boolean(evt.roundToWholeTL);
    document.getElementById('paymentsSubtitle').textContent = calc.hasSettlement
      ? 'Her ailenin katsayı payı, peşin ödediği tutar ve bu doğum günündeki net durumu'
      : 'Her ailenin aktif katsayı oranına göre bu doğum günündeki payı';

    // Payments List
    renderPaymentsList(evt, calc);

    // Footer Grand Totals
    document.getElementById('footerWeightSummary').textContent = calc.hasSettlement
      ? `Toplam ${formatWeight(calc.totalWeight)} katsayı · ${calc.transfers.length} mahsup transferi`
      : `Toplam ${formatWeight(calc.totalWeight)} aktif katsayı · ${calc.rows.length} aile`;
    animateCurrency('footerGrandTotal', calc.sumAllocated, calc.whole);

    // Settlement Transfers Card
    renderSettlementCard(evt, calc, ro);
    lastFlashKey = null;
  }

  function buildExpenseWarnHtml(item) {
    const itemAmt = Math.max(0, Number(item.amount) || 0);
    const payers = item.payers && item.payers.length > 0 ? item.payers : [{ familyId: '', amount: itemAmt }];
    const assignedSum = payers.reduce((acc, p) => acc + (p.familyId ? Math.max(0, Number(p.amount) || 0) : 0), 0);
    const hasAnyFamily = payers.some((p) => Boolean(p.familyId));
    const diff = roundMoney(itemAmt - assignedSum, false);

    if (hasAnyFamily && Math.abs(diff) > 0.01) {
      if (diff > 0) {
        return `
          <div class="expense-balance-warn">
            <span class="with-ico">${SVG_ICONS.alert}<span>Bu kalemde ${escapeHtml(formatTRY(diff, false))} tutarın ödeyeni henüz atanmadı (Ortak Kumbara'ya yazılır).</span></span>
            <button class="btn btn-xs btn-outline" type="button" data-split-equal="${escapeHtml(item.id)}">Eşit Bölüştür</button>
          </div>`;
      }
      return `
        <div class="expense-balance-warn error">
          <span class="with-ico">${SVG_ICONS.alert}<span>Ödeyen toplamı kalem tutarından ${escapeHtml(formatTRY(Math.abs(diff), false))} fazla.</span></span>
          <button class="btn btn-xs btn-outline" type="button" data-split-equal="${escapeHtml(item.id)}">Tutara Eşitle</button>
        </div>`;
    }
    return '';
  }

  function renderExpensesCard(evt, calc, ro, opts = {}) {
    const card = document.getElementById('expensesCard');
    if (!calc.isDetailed) {
      card.classList.add('hidden');
      return;
    }
    card.classList.remove('hidden');

    const listEl = document.getElementById('expensesList');
    const summaryBar = document.getElementById('expensesSummaryBar');
    const expenses = evt.expenses || [];

    if (opts.skipExpensesRebuild && !ro) {
      expenses.forEach((item) => {
        const slot = listEl.querySelector(`[data-warn-for="${CSS.escape(item.id)}"]`);
        if (slot) slot.innerHTML = buildExpenseWarnHtml(item);
      });
      summaryBar.innerHTML = `
        <span>Toplam <strong>${expenses.length}</strong> harcama kalemi</span>
        <span>Peşin Ödenen: <strong>${escapeHtml(formatTRY(calc.totalAssignedPayers, calc.whole))}</strong> · Toplam Masraf: <strong>${escapeHtml(formatTRY(calc.giftAmount, calc.whole))}</strong></span>
      `;
      return;
    }

    if (ro) {
      if (expenses.length === 0) {
        listEl.innerHTML = `<div class="empty-box">Harcama kalemi bulunmuyor.</div>`;
      } else {
        listEl.innerHTML = calc.expenseSummaries
          .map((item) => {
            const payerText =
              item.payers.length > 0
                ? 'Ödeyen: ' + item.payers.map((p) => `${p.familyName} (${formatTRY(p.amount, calc.whole)})`).join(' + ')
                : 'Ödeyen: Ortak Kumbara';
            return `
              <div class="expense-readonly-row">
                <div>
                  <div class="expense-readonly-title">${escapeHtml(item.title)}</div>
                  <div class="expense-readonly-payers">${escapeHtml(payerText)}</div>
                </div>
                <div class="expense-readonly-amount num">${formatTRYHtml(item.amount, calc.whole)}</div>
              </div>
            `;
          })
          .join('');
      }
    } else {
      const familyOptions = (selectedId) => {
        const opts = [
          `<option value="" ${!selectedId ? 'selected' : ''}>Kumbara / Henüz Kimse</option>`
        ];
        state.families.forEach((f) => {
          opts.push(`<option value="${escapeHtml(f.id)}" ${selectedId === f.id ? 'selected' : ''}>${escapeHtml(f.name)}</option>`);
        });
        return opts.join('');
      };

      if (expenses.length === 0) {
        listEl.innerHTML = `<div class="empty-box">Henüz harcama kalemi yok. Sağ üstteki <strong>+ Harcama Kalemi Ekle</strong> butonuyla hediye, pasta vb. ekleyin.</div>`;
      } else {
        listEl.innerHTML = expenses
          .map((item, idx) => {
            const itemAmt = Math.max(0, Number(item.amount) || 0);
            const payers = item.payers && item.payers.length > 0 ? item.payers : [{ familyId: '', amount: itemAmt }];
            const warnHtml = buildExpenseWarnHtml(item);

            const payersHtml = payers
              .map((p, pIdx) => {
                const canRemovePayer = payers.length > 1;
                return `
                  <div class="payer-split-row">
                    <select data-exp-payer-fam="${escapeHtml(item.id)}" data-payer-idx="${pIdx}" aria-label="Ödeyen Aile">
                      ${familyOptions(p.familyId)}
                    </select>
                    <input type="number" min="0" step="0.01" placeholder="Tutar (₺)" value="${p.amount ? escapeHtml(p.amount) : ''}" data-exp-payer-amt="${escapeHtml(item.id)}" data-payer-idx="${pIdx}" aria-label="Ödenen Tutar" />
                    ${
                      canRemovePayer
                        ? `<button class="icon-btn" type="button" data-remove-payer="${escapeHtml(item.id)}" data-payer-idx="${pIdx}" title="Ödeyeni Kaldır">✕</button>`
                        : `<span></span>`
                    }
                  </div>
                `;
              })
              .join('');

            return `
              <div class="expense-item-card" data-expense-id="${escapeHtml(item.id)}">
                <div class="expense-item-top">
                  <div class="field">
                    <label>Harcama Kalemi #${idx + 1}</label>
                    <input type="text" placeholder="Örn: Hediye, Pasta, Çiçek..." value="${escapeHtml(item.title || '')}" data-exp-title="${escapeHtml(item.id)}" />
                  </div>
                  <div class="field">
                    <label>Kalem Tutarı (₺)</label>
                    <div class="input-prefix-wrap">
                      <span class="input-prefix">₺</span>
                      <input type="number" min="0" step="0.01" placeholder="0,00" value="${item.amount ? escapeHtml(item.amount) : ''}" data-exp-amount="${escapeHtml(item.id)}" />
                    </div>
                  </div>
                  <button class="btn btn-sm btn-danger-ghost" type="button" data-delete-expense="${escapeHtml(item.id)}" title="Kalemi sil">Sil</button>
                </div>

                <div class="expense-payers-box">
                  <div class="expense-payers-header">
                    <span class="expense-payers-title">Kim Ödedi?</span>
                    <div class="expense-payers-actions">
                      ${payers.length > 1 ? `<button class="btn btn-xs btn-ghost" type="button" data-split-equal="${escapeHtml(item.id)}">Eşit Böl</button>` : ''}
                      <button class="btn btn-xs btn-outline" type="button" data-add-payer="${escapeHtml(item.id)}">+ Aileye Bölüştür</button>
                    </div>
                  </div>
                  ${payersHtml}
                  <div class="expense-warn-slot" data-warn-for="${escapeHtml(item.id)}">${warnHtml}</div>
                </div>
              </div>
            `;
          })
          .join('');
      }
    }

    // Summary bar at bottom of expenses card
    summaryBar.innerHTML = `
      <span>Toplam <strong>${expenses.length}</strong> harcama kalemi</span>
      <span>Peşin Ödenen: <strong>${escapeHtml(formatTRY(calc.totalAssignedPayers, calc.whole))}</strong> · Toplam Masraf: <strong>${escapeHtml(formatTRY(calc.giftAmount, calc.whole))}</strong></span>
    `;
  }

  function renderFamilyToggles(evt) {
    const grid = document.getElementById('familyToggleGrid');
    const activeSet = new Set(evt.activeFamilyIds || []);

    const sortedFamilies = [...state.families].sort((a, b) => Number(b.isCore) - Number(a.isCore));

    grid.innerHTML = sortedFamilies
      .map((fam) => {
        const checked = activeSet.has(fam.id);
        const totalW = fam.members.reduce((acc, m) => acc + (Number(m.weight) || 0), 0);
        const memberNames = fam.members.map((m) => `${m.name} (${formatWeight(m.weight)})`).join(', ');
        const tag = fam.isCore
          ? `<span class="chip-tag">Ana Ekip</span>`
          : `<span class="chip-tag extra">Ekstra</span>`;

        return `
          <label class="family-toggle-chip ${checked ? 'checked' : ''}">
            <input type="checkbox" data-toggle-family="${escapeHtml(fam.id)}" ${checked ? 'checked' : ''} />
            <div class="chip-info">
              <div class="chip-top">
                <span class="chip-name">${escapeHtml(fam.name)}</span>
                ${tag}
              </div>
              <div class="chip-members">${escapeHtml(memberNames)} · <strong>${formatWeight(totalW)}</strong></div>
            </div>
          </label>
        `;
      })
      .join('');
  }

  function renderPaymentsList(evt, calc) {
    const container = document.getElementById('paymentsList');
    const ro = isReadonly();

    if (calc.rows.length === 0) {
      container.innerHTML = `<div class="empty-box">Henüz bu doğum günü için seçili aile yok. Yukarıdan katılımcı aileleri işaretleyin.</div>`;
      return;
    }

    container.innerHTML = calc.rows
      .map((row) => {
        const fam = row.family;
        const memberHtml = row.members
          .map((m) => {
            if (m.isCelebrant) {
              return `<span class="member-pill celebrant">${escapeHtml(m.name)} (${formatWeight(m.weight)} · hariç)</span>`;
            }
            return `<span class="member-pill">${escapeHtml(m.name)} <span class="w-num">(${formatWeight(m.weight)})</span></span>`;
          })
          .join('');

        let statusHtml = '';
        let amountSubHtml = '';
        let rowPaidStyle = false;

        if (calc.hasSettlement) {
          amountSubHtml = `<div class="amount-sub-line num">Peşin: ${escapeHtml(formatTRY(row.paidOutOfPocket, calc.whole))}</div>`;
          if (row.netBalance > 0.004) {
            statusHtml = `<span class="net-pill creditor num">+${formatTRYHtml(row.netBalance, calc.whole)} Alacaklı</span>`;
            rowPaidStyle = true;
          } else if (row.netBalance < -0.004) {
            statusHtml = `<span class="net-pill debtor num">${formatTRYHtml(-row.netBalance, calc.whole)} Ödeyecek</span>`;
          } else {
            statusHtml = `<span class="net-pill settled">Denk</span>`;
            rowPaidStyle = true;
          }
        } else {
          if (row.isZero) {
            statusHtml = `<span class="pay-status-static paid">Hariç</span>`;
          } else {
            statusHtml = `<span class="net-pill debtor num">${formatTRYHtml(row.amount, calc.whole)} Pay</span>`;
          }
        }

        const extraBadge = fam.isCore ? '' : `<span class="chip-tag extra">Ekstra</span>`;
        const flashClass = lastFlashKey === `family:${fam.id}` ? 'just-paid' : '';

        return `
          <div class="payment-row ${rowPaidStyle ? 'is-paid' : ''} ${row.isZero ? 'is-zero' : ''} ${flashClass}">
            <div class="family-cell">
              <div class="family-color-bar" style="background: ${escapeHtml(fam.color || '#6366F1')}"></div>
              <div>
                <div class="family-title-line">
                  <span class="family-name">${escapeHtml(fam.name)}</span>
                  ${extraBadge}
                </div>
                <div class="member-pills">${memberHtml}</div>
              </div>
            </div>

            <div class="weight-cell">
              <span class="cell-label-mobile">Katsayı</span>
              <span class="weight-badge num">${formatWeight(row.activeWeight)} katsayı</span>
            </div>

            <div class="amount-cell">
              <span class="cell-label-mobile">${calc.hasSettlement ? 'Düşen Pay' : 'Ödenecek'}</span>
              <div class="amount-value num">${formatTRYHtml(row.amount, calc.whole)}</div>
              ${amountSubHtml}
            </div>

            <div class="status-cell">
              ${statusHtml}
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderSettlementCard(evt, calc, ro) {
    const card = document.getElementById('settlementCard');
    if (!calc.hasSettlement) {
      card.classList.add('hidden');
      return;
    }
    card.classList.remove('hidden');

    const listEl = document.getElementById('settlementList');
    if (calc.transfers.length === 0) {
      listEl.innerHTML = `<div class="empty-box">Herkes tam kendi payı kadar harcama yapmış, kimsenin kimseye ödeme yapmasına gerek yok.</div>`;
      return;
    }

    listEl.innerHTML = calc.transfers
      .map((t) => {
        return `
          <div class="transfer-row">
            <div class="transfer-flow">
              <span class="transfer-party">
                <span class="party-dot" style="background:${escapeHtml(t.fromColor)}"></span>
                ${escapeHtml(t.fromName)}
              </span>
              <span class="transfer-arrow">${SVG_ICONS.arrowRight}</span>
              <span class="transfer-party">
                <span class="party-dot" style="background:${escapeHtml(t.toColor)}"></span>
                ${escapeHtml(t.toName)}
              </span>
            </div>
            <div class="transfer-right">
              <strong class="transfer-amount num">${formatTRYHtml(t.amount, calc.whole)}</strong>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // ---------- Family Pool Modal ----------
  function renderFamiliesPoolModal() {
    const list = document.getElementById('familiesPoolList');
    const sorted = [...state.families].sort((a, b) => Number(b.isCore) - Number(a.isCore));

    list.innerHTML = sorted
      .map((fam) => {
        const totalW = fam.members.reduce((sum, m) => sum + (Number(m.weight) || 0), 0);
        const membersText = fam.members
          .map((m) => {
            const bdayPart = m.birthday ? ` · 🎂 ${formatBirthdayLabel(m.birthday, true)}` : '';
            return `${m.name} (${formatWeight(m.weight)}${bdayPart})`;
          })
          .join(' · ');
        const tag = fam.isCore
          ? `<span class="chip-tag">Ana Ekip</span>`
          : `<span class="chip-tag extra">Ekstra Aile</span>`;

        return `
          <div class="pool-family-card">
            <div class="pool-family-left">
              <span class="pool-swatch" style="background:${escapeHtml(fam.color || '#E05A47')}"></span>
              <div>
                <div class="family-title-line">
                  <strong>${escapeHtml(fam.name)}</strong>
                  ${tag}
                  <span class="chip-tag">Toplam: ${formatWeight(totalW)}</span>
                </div>
                <div class="chip-members">${escapeHtml(membersText)}</div>
              </div>
            </div>
            <div class="pool-family-actions">
              <button class="btn btn-xs btn-outline" type="button" data-edit-family="${escapeHtml(fam.id)}">Düzenle</button>
              <button class="btn btn-xs btn-danger-ghost" type="button" data-delete-family="${escapeHtml(fam.id)}">Sil</button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function openFamilyEditor(familyId = null) {
    editingFamilyId = familyId;
    const box = document.getElementById('familyEditorBox');
    const titleEl = document.getElementById('familyEditorTitle');
    const nameEl = document.getElementById('editFamilyName');
    const typeEl = document.getElementById('editFamilyType');
    const colorEl = document.getElementById('editFamilyColor');
    const rowsContainer = document.getElementById('memberRowsContainer');

    rowsContainer.innerHTML = '';

    if (familyId) {
      const fam = state.families.find((f) => f.id === familyId);
      if (!fam) return;
      titleEl.textContent = `${fam.name} Ailesini Düzenle`;
      nameEl.value = fam.name;
      typeEl.value = fam.isCore ? 'core' : 'extra';
      colorEl.value = fam.color || '#6C63FF';
      fam.members.forEach((m) => appendMemberEditorRow(m.name, m.weight, m.id, m.birthday || ''));
    } else {
      titleEl.textContent = 'Yeni Ekstra Aile Ekle';
      nameEl.value = '';
      typeEl.value = 'extra';
      const palette = ['#7C5CFC', '#0EA5A4', '#D9468F', '#3B82F6', '#D97706', '#059669'];
      colorEl.value = palette[state.families.length % palette.length];
      appendMemberEditorRow('', 1, '', '');
    }

    box.classList.remove('hidden');
    nameEl.focus();
  }

  function appendMemberEditorRow(name = '', weight = 1, id = '', birthday = '') {
    const container = document.getElementById('memberRowsContainer');
    const row = document.createElement('div');
    row.className = 'member-edit-row';
    row.dataset.memberId = id;
    row.innerHTML = `
      <input type="text" class="member-name-input" placeholder="Kişi adı (örn: Ahmet)" value="${escapeHtml(name)}" />
      <input type="number" class="member-weight-input" step="0.05" min="0" placeholder="Katsayı" value="${escapeHtml(weight)}" />
      <input type="text" class="member-bday-input num" maxlength="5" placeholder="GG.AA" title="Doğum günü (Opsiyonel, örn: 24.12)" value="${escapeHtml(formatBirthdayInput(birthday))}" />
      <button type="button" class="icon-btn remove-member-btn" title="Kişiyi çıkar">✕</button>
    `;
    row.querySelector('.remove-member-btn').addEventListener('click', () => {
      if (container.children.length > 1) {
        row.remove();
      } else {
        showToast('Bir ailede en az 1 kişi olmalıdır.');
      }
    });
    container.appendChild(row);
  }

  function saveFamilyFromEditor() {
    const name = document.getElementById('editFamilyName').value.trim();
    const isCore = document.getElementById('editFamilyType').value === 'core';
    const color = document.getElementById('editFamilyColor').value || '#6C63FF';
    const rows = Array.from(document.querySelectorAll('#memberRowsContainer .member-edit-row'));

    if (!name) {
      showToast('Lütfen aile adını girin.');
      return;
    }

    const members = [];
    for (const r of rows) {
      const mName = r.querySelector('.member-name-input').value.trim();
      const mWeight = parseFloat(r.querySelector('.member-weight-input').value);
      const bdayRaw = r.querySelector('.member-bday-input')?.value || '';
      if (!mName) continue;
      if (isNaN(mWeight) || mWeight < 0) {
        showToast(`${mName} için geçerli bir katsayı girin.`);
        return;
      }
      const parsedBday = parseBirthdayInput(bdayRaw);
      if (parsedBday === null) {
        showToast(`${mName} için doğum günü formatı GG.AA olmalıdır (örn: 24.12).`);
        return;
      }
      const memberObj = {
        id: r.dataset.memberId || uid('m'),
        name: mName,
        weight: mWeight
      };
      if (parsedBday) memberObj.birthday = parsedBday;
      members.push(memberObj);
    }

    if (members.length === 0) {
      showToast('Lütfen en az bir kişi ekleyin.');
      return;
    }

    if (editingFamilyId) {
      const idx = state.families.findIndex((f) => f.id === editingFamilyId);
      if (idx !== -1) {
        state.families[idx] = {
          ...state.families[idx],
          name,
          isCore,
          color,
          members
        };
      }
      showToast(`${name} güncellendi.`);
    } else {
      const newFam = {
        id: uid('fam'),
        name,
        isCore,
        color,
        members
      };
      state.families.push(newFam);
      const evt = getActiveEvent();
      if (evt && (autoCheckNewFamilyForCurrentEvent || isCore)) {
        if (!evt.activeFamilyIds.includes(newFam.id)) {
          evt.activeFamilyIds.push(newFam.id);
        }
      }
      showToast(`${name} eklendi ve doğum gününe dahil edildi.`);
    }

    autoCheckNewFamilyForCurrentEvent = false;
    editingFamilyId = null;
    document.getElementById('familyEditorBox').classList.add('hidden');
    saveState();
    renderFamiliesPoolModal();
    renderAll();
  }

  // ---------- WhatsApp Text, CSV, and Share Link ----------
  function buildWhatsappText(evt, calc) {
    const lines = [];
    lines.push('🎂 *ÖCÜLER KUMBARA*');
    lines.push(`*${evt.title || 'Doğum Günü'}*${evt.date ? ' (' + formatDateTR(evt.date) + ')' : ''}`);

    if (calc.isDetailed && calc.expenseSummaries.length > 0) {
      lines.push('');
      lines.push(`🧾 *Harcama Kalemleri (Toplam ${formatTRYPlain(calc.giftAmount, calc.whole)}):*`);
      calc.expenseSummaries.forEach((item) => {
        const pTxt =
          item.payers.length > 0
            ? ' (' + item.payers.map((p) => `${p.familyName} ${formatTRYPlain(p.amount, calc.whole)}`).join(', ') + ')'
            : ' (Ortak Kumbara)';
        lines.push(`• ${item.title}: *${formatTRYPlain(item.amount, calc.whole)}*${pTxt}`);
      });
    } else {
      const giftPart = evt.giftName ? `${evt.giftName} — ` : '';
      lines.push(`🎁 Hediye: ${giftPart}*${formatTRYPlain(calc.giftAmount, calc.whole)}*`);
    }

    if (evt.celebrantType === 'group' && calc.excludedMemberName) {
      lines.push(`_(${calc.excludedMemberName} hariç · Toplam ${formatWeight(calc.totalWeight)} katsayı)_`);
    } else {
      const who = evt.externalName ? `${evt.externalName} için · ` : '';
      lines.push(`_(${who}Herkes dahil · Toplam ${formatWeight(calc.totalWeight)} katsayı)_`);
    }

    lines.push('');

    if (calc.hasSettlement) {
      lines.push('📋 *Aile Payları & Peşin Ödemeler:*');
      calc.rows.forEach((row) => {
        const netTxt =
          row.netBalance > 0.004
            ? `*+${formatTRYPlain(row.netBalance, calc.whole)} Alacaklı*`
            : row.netBalance < -0.004
            ? `*${formatTRYPlain(-row.netBalance, calc.whole)} Ödeyecek*`
            : 'Denk';
        lines.push(
          `• *${row.family.name}* (${formatWeight(row.activeWeight)}): Pay ${formatTRYPlain(row.amount, calc.whole)} | Peşin ${formatTRYPlain(row.paidOutOfPocket, calc.whole)} → ${netTxt}`
        );
      });

      lines.push('');
      lines.push('💸 *Kim Kime Ne Kadar Ödeyecek?*');
      if (calc.transfers.length === 0) {
        lines.push('🎉 Herkes kendi payını karşılamış, transfer gerekmiyor!');
      } else {
        calc.transfers.forEach((t) => {
          const icon = t.isPaid ? '✅' : '⏳';
          const st = t.isPaid ? 'Ödendi' : 'Ödemedi';
          lines.push(`${icon} *${t.fromName}* ➔ *${t.toName}*: *${formatTRYPlain(t.amount, calc.whole)}* — ${st}`);
        });
      }

      lines.push('');
      lines.push(`💰 *Ödenen Transferler:* ${formatTRYPlain(calc.paidTotal, calc.whole)}`);
      lines.push(`🔔 *Kalan Mahsup:* ${formatTRYPlain(calc.remainingTotal, calc.whole)}`);
      lines.push(`🧾 *Toplam Harcama:* ${formatTRYPlain(calc.giftAmount, calc.whole)}`);
    } else {
      lines.push('📋 *Aile Bazlı Ödeme Listesi:*');
      calc.rows.forEach((row) => {
        const activeNames = row.members
          .filter((m) => !m.isCelebrant)
          .map((m) => m.name)
          .join(', ');

        if (row.isZero) {
          lines.push(`🎂 *${row.family.name}*: Doğum günü sahibi (Hariç)`);
        } else {
          const icon = row.isPaid ? '✅' : '⏳';
          const st = row.isPaid ? 'Ödendi' : 'Ödemedi';
          lines.push(`${icon} *${row.family.name}* (${activeNames}): *${formatTRYPlain(row.amount, calc.whole)}* — ${st}`);
        }
      });

      lines.push('');
      lines.push(`💰 *Ödenen Toplam:* ${formatTRYPlain(calc.paidTotal, calc.whole)}`);
      lines.push(`🔔 *Kalan Ödenecek:* ${formatTRYPlain(calc.remainingTotal, calc.whole)}`);
      lines.push(`🧾 *Genel Toplam:* ${formatTRYPlain(calc.sumAllocated, calc.whole)}`);
    }

    if (evt.iban && evt.iban.trim()) {
      lines.push('');
      lines.push(`🏦 *IBAN / Alıcı:* ${evt.iban.trim()}`);
    }

    if (isCloudMode && window.location.origin.startsWith('http')) {
      lines.push(`🔗 *Canlı Tablo:* ${window.location.origin}${window.location.pathname}`);
    }

    return lines.join('\n');
  }

  async function copyTextToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {}
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (_) {}
    ta.remove();
    return ok;
  }

  function exportCsv(evt, calc) {
    const sep = ';';
    const meta = [
      `Öcüler Kumbara${sep}"${(evt.title || '').replace(/"/g, '""')}"${sep}${formatDateTR(evt.date)}`,
      evt.giftName ? `Açıklama${sep}"${evt.giftName.replace(/"/g, '""')}"` : '',
      evt.iban ? `IBAN${sep}"${evt.iban.replace(/"/g, '""')}"` : '',
      ''
    ].filter(Boolean);

    const blocks = [...meta];

    if (calc.isDetailed && calc.expenseSummaries.length > 0) {
      blocks.push(['HARCAMA KALEMLERİ', 'TUTAR (TL)', 'ÖDEYENLER'].join(sep));
      calc.expenseSummaries.forEach((item) => {
        const pTxt = item.payers.map((p) => `${p.familyName}: ${p.amount.toFixed(calc.whole ? 0 : 2).replace('.', ',')}`).join(' + ') || 'Ortak Kumbara';
        blocks.push([`"${item.title.replace(/"/g, '""')}"`, item.amount.toFixed(calc.whole ? 0 : 2).replace('.', ','), `"${pTxt}"`].join(sep));
      });
      blocks.push('');
    }

    if (calc.hasSettlement) {
      blocks.push(['Aile', 'Katılımcılar', 'Aktif Katsayı', 'Düşen Pay (TL)', 'Peşin Ödediği (TL)', 'Net Durum (TL)'].join(sep));
      calc.rows.forEach((r) => {
        const names = r.members.map((m) => (m.isCelebrant ? `${m.name} (Hariç)` : `${m.name} (${formatWeight(m.weight)})`)).join(', ');
        blocks.push([
          `"${r.family.name.replace(/"/g, '""')}"`,
          `"${names.replace(/"/g, '""')}"`,
          formatWeight(r.activeWeight),
          r.amount.toFixed(calc.whole ? 0 : 2).replace('.', ','),
          r.paidOutOfPocket.toFixed(calc.whole ? 0 : 2).replace('.', ','),
          r.netBalance.toFixed(calc.whole ? 0 : 2).replace('.', ',')
        ].join(sep));
      });
      blocks.push('');
      blocks.push(['KİM KİME ÖDEYECEK?', 'ÖDEYEN AİLE', 'ALACAKLI AİLE', 'TUTAR (TL)', 'DURUM'].join(sep));
      calc.transfers.forEach((t) => {
        blocks.push([
          'Transfer',
          `"${t.fromName}"`,
          `"${t.toName}"`,
          t.amount.toFixed(calc.whole ? 0 : 2).replace('.', ','),
          t.isPaid ? 'Ödendi' : 'Ödemedi'
        ].join(sep));
      });
    } else {
      blocks.push(['Aile', 'Katılımcılar', 'Aktif Katsayı', 'Ödenecek Tutar (TL)', 'Ödeme Durumu'].join(sep));
      calc.rows.forEach((r) => {
        const names = r.members.map((m) => (m.isCelebrant ? `${m.name} (Hariç)` : `${m.name} (${formatWeight(m.weight)})`)).join(', ');
        const status = r.isZero ? 'Hariç' : r.isPaid ? 'Ödendi' : 'Ödemedi';
        blocks.push([
          `"${r.family.name.replace(/"/g, '""')}"`,
          `"${names.replace(/"/g, '""')}"`,
          formatWeight(r.activeWeight),
          r.amount.toFixed(calc.whole ? 0 : 2).replace('.', ','),
          status
        ].join(sep));
      });
    }

    blocks.push('');
    blocks.push(['TOPLAM HARCAMA', '', formatWeight(calc.totalWeight), calc.giftAmount.toFixed(calc.whole ? 0 : 2).replace('.', ','), ''].join(sep));
    blocks.push(['ÖDENEN TOPLAM', '', '', calc.paidTotal.toFixed(calc.whole ? 0 : 2).replace('.', ','), `${calc.paidFamilyCount}/${calc.payableFamilyCount}`].join(sep));
    blocks.push(['KALAN ÖDENECEK', '', '', calc.remainingTotal.toFixed(calc.whole ? 0 : 2).replace('.', ','), ''].join(sep));

    const csvContent = '\uFEFF' + blocks.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `oculer-kumbara-${slugify(evt.title)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Excel (.csv) dosyası indirildi!');
  }

  // ---------- Canva-Style PNG Card Generator (HTML5 Canvas) ----------
  function drawRoundRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function renderShareCardCanvas(evt, calc) {
    const canvas = document.getElementById('shareCardCanvas');
    const ctx = canvas.getContext('2d');

    const W = 1080;
    const padX = 54;
    const cardW = W - padX * 2;
    const rowHeight = 132;
    const rowGap = 16;

    const headerH = 345;
    const expSectionH = calc.isDetailed && calc.expenseSummaries.length > 0 ? 64 + calc.expenseSummaries.length * 46 + 24 : 0;
    const listH = Math.max(1, calc.rows.length) * (rowHeight + rowGap);
    const transferSectionH = calc.hasSettlement ? 70 + Math.max(1, calc.transfers.length) * 86 + 22 : 0;
    const footerH = evt.iban && evt.iban.trim() ? 245 : 175;
    const H = headerH + expSectionH + listH + transferSectionH + footerH + 64;

    canvas.width = W;
    canvas.height = H;

    // Deep Obsidian Midnight Background
    ctx.fillStyle = '#090810';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    const g1 = ctx.createRadialGradient(W - 100, 120, 20, W - 100, 120, 380);
    g1.addColorStop(0, 'rgba(255, 94, 98, 0.22)');
    g1.addColorStop(1, 'rgba(255, 94, 98, 0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, W, H);
    const g2 = ctx.createRadialGradient(120, H - 180, 20, 120, H - 180, 420);
    g2.addColorStop(0, 'rgba(139, 108, 255, 0.2)');
    g2.addColorStop(1, 'rgba(139, 108, 255, 0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // Header Banner Card
    const grad = ctx.createLinearGradient(padX, 46, padX + cardW, 318);
    grad.addColorStop(0, '#FF5A5F');
    grad.addColorStop(0.55, '#F07A43');
    grad.addColorStop(1, '#F5B749');
    drawRoundRect(ctx, padX, 46, cardW, 272, 34);
    ctx.fillStyle = grad;
    ctx.fill();

    // Brand Pill
    drawRoundRect(ctx, padX + 36, 78, 286, 44, 22);
    ctx.fillStyle = 'rgba(9, 8, 16, 0.26)';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('👻  ÖCÜLER KUMBARA', padX + 58, 107);

    // Date top right
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.94)';
    ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(formatDateTR(evt.date), padX + cardW - 36, 108);
    ctx.textAlign = 'left';

    // Event Title
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 48px "Fraunces", Georgia, serif';
    let titleText = evt.title || 'Doğum Günü';
    if (titleText.length > 29) titleText = titleText.slice(0, 28) + '…';
    ctx.fillText(titleText, padX + 36, 192);

    // Subtitle
    const giftText = calc.isDetailed
      ? `🧾 Toplam Harcama (${calc.expenseSummaries.length} kalem): `
      : evt.giftName
      ? `🎁 ${evt.giftName}  •  `
      : '🎁 Hediye: ';
    const ruleText =
      evt.celebrantType === 'group' && calc.excludedMemberName
        ? `${calc.excludedMemberName} hariç (${formatWeight(calc.totalWeight)} katsayı)`
        : `Herkes dahil (${formatWeight(calc.totalWeight)} katsayı)`;

    ctx.fillStyle = 'rgba(255, 253, 249, 0.96)';
    ctx.font = '600 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`${giftText}${formatTRYPlain(calc.giftAmount, calc.whole)}`, padX + 36, 242);

    ctx.fillStyle = 'rgba(255, 253, 249, 0.88)';
    ctx.font = '500 21px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`🎂 ${ruleText}`, padX + 36, 282);

    let y = 346;

    // Expense Items Summary Box (when Detailed)
    if (calc.isDetailed && calc.expenseSummaries.length > 0) {
      const boxH = 54 + calc.expenseSummaries.length * 46;
      drawRoundRect(ctx, padX, y, cardW, boxH, 22);
      ctx.fillStyle = '#181425';
      ctx.fill();
      ctx.strokeStyle = 'rgba(245, 183, 73, 0.32)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#FCD34D';
      ctx.font = '800 20px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('🧾 HARCAMA KALEMLERİ', padX + 26, y + 36);

      let ey = y + 74;
      calc.expenseSummaries.forEach((item) => {
        const pTxt = item.payers.length > 0
          ? item.payers.map((p) => `${p.familyName} ${formatTRY(p.amount, calc.whole)}`).join(' + ')
          : 'Ortak Kumbara';
        ctx.fillStyle = '#F7F4FB';
        ctx.font = '700 21px "Plus Jakarta Sans", sans-serif';
        const leftTxt = `• ${item.title} (${pTxt})`;
        ctx.fillText(leftTxt.length > 52 ? leftTxt.slice(0, 51) + '…' : leftTxt, padX + 26, ey);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#FF877C';
        ctx.font = '800 22px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(formatTRY(item.amount, calc.whole), padX + cardW - 26, ey);
        ctx.textAlign = 'left';
        ey += 46;
      });
      y += boxH + 22;
    }

    // Family Rows
    calc.rows.forEach((row) => {
      const isGreenCard = calc.hasSettlement && row.netBalance >= -0.004;
      drawRoundRect(ctx, padX, y, cardW, rowHeight, 24);
      ctx.fillStyle = isGreenCard ? '#121E1D' : '#161322';
      ctx.fill();
      ctx.strokeStyle = isGreenCard ? 'rgba(52, 232, 158, 0.28)' : 'rgba(255, 255, 255, 0.09)';
      ctx.lineWidth = 2;
      ctx.stroke();

      drawRoundRect(ctx, padX + 18, y + 22, 10, rowHeight - 44, 5);
      ctx.fillStyle = row.family.color || '#FF5A5F';
      ctx.fill();

      ctx.fillStyle = '#F7F4FB';
      ctx.font = '800 30px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(row.family.name, padX + 46, y + 54);

      const famNameWidth = ctx.measureText(row.family.name).width;
      const wLabel = `${formatWeight(row.activeWeight)} katsayı`;
      ctx.font = '700 19px "Plus Jakarta Sans", sans-serif';
      const wPillW = ctx.measureText(wLabel).width + 26;
      drawRoundRect(ctx, padX + 58 + famNameWidth, y + 28, wPillW, 34, 17);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.fill();
      ctx.fillStyle = '#CFC8DC';
      ctx.fillText(wLabel, padX + 71 + famNameWidth, y + 51);

      const subStr = calc.hasSettlement
        ? `Pay: ${formatTRY(row.amount, calc.whole)}   •   Peşin Ödediği: ${formatTRY(row.paidOutOfPocket, calc.whole)}`
        : row.members
            .map((m) => (m.isCelebrant ? `🎂 ${m.name} (hariç)` : `${m.name} (${formatWeight(m.weight)})`))
            .join('  •  ');
      ctx.fillStyle = '#A69DB8';
      ctx.font = '600 20px "Plus Jakarta Sans", sans-serif';
      const trimmedSub = subStr.length > 52 ? subStr.slice(0, 51) + '…' : subStr;
      ctx.fillText(trimmedSub, padX + 46, y + 96);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 32px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(formatTRY(row.amount, calc.whole), padX + cardW - 28, y + 54);

      let pillBg = 'rgba(255, 94, 98, 0.18)';
      let pillInk = '#FF948A';
      let pillTxt = `${formatTRY(row.amount, calc.whole)} Pay`;

      if (calc.hasSettlement) {
        if (row.netBalance > 0.004) {
          pillBg = 'rgba(52, 232, 158, 0.16)';
          pillInk = '#5EE5A9';
          pillTxt = `+${formatTRY(row.netBalance, calc.whole)} Alacaklı`;
        } else if (row.netBalance < -0.004) {
          pillBg = 'rgba(255, 94, 98, 0.18)';
          pillInk = '#FF948A';
          pillTxt = `${formatTRY(-row.netBalance, calc.whole)} Ödeyecek`;
        } else {
          pillBg = 'rgba(255, 255, 255, 0.08)';
          pillInk = '#D4CDE2';
          pillTxt = '✓ Denk';
        }
      } else if (row.isZero) {
        pillBg = 'rgba(139, 108, 255, 0.2)';
        pillInk = '#C7B8FF';
        pillTxt = '🎂 Hariç';
      }

      ctx.font = '700 19px "Plus Jakarta Sans", sans-serif';
      const stW = ctx.measureText(pillTxt).width + 30;
      drawRoundRect(ctx, padX + cardW - 28 - stW, y + 72, stW, 38, 19);
      ctx.fillStyle = pillBg;
      ctx.fill();
      ctx.fillStyle = pillInk;
      ctx.textAlign = 'center';
      ctx.fillText(pillTxt, padX + cardW - 28 - stW / 2, y + 98);
      ctx.textAlign = 'left';

      y += rowHeight + rowGap;
    });

    // Settlement Transfers Section
    if (calc.hasSettlement) {
      y += 12;
      ctx.fillStyle = '#F7F4FB';
      ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('💸 KİM KİME NE KADAR ÖDEYECEK?', padX + 6, y + 32);
      y += 52;

      if (calc.transfers.length === 0) {
        drawRoundRect(ctx, padX, y, cardW, 70, 20);
        ctx.fillStyle = 'rgba(34, 217, 138, 0.14)';
        ctx.fill();
        ctx.fillStyle = '#5EE5A9';
        ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
        ctx.fillText('🎉 Herkes payını karşılamış, ek transfer gerekmiyor.', padX + 28, y + 43);
        y += 86;
      } else {
        calc.transfers.forEach((t) => {
          drawRoundRect(ctx, padX, y, cardW, 72, 20);
          ctx.fillStyle = '#161322';
          ctx.fill();
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.fillStyle = '#F7F4FB';
          ctx.font = '800 25px "Plus Jakarta Sans", sans-serif';
          ctx.fillText(`${t.fromName}  ➔  ${t.toName}`, padX + 26, y + 44);

          ctx.textAlign = 'right';
          ctx.fillStyle = '#FF877C';
          ctx.font = '800 29px "Plus Jakarta Sans", sans-serif';
          ctx.fillText(formatTRY(t.amount, calc.whole), padX + cardW - 26, y + 45);
          ctx.textAlign = 'left';

          y += 84;
        });
      }
      y += 10;
    }

    // Footer Dark Summary Box
    y += 10;
    const darkBoxH = evt.iban && evt.iban.trim() ? 220 : 148;
    drawRoundRect(ctx, padX, y, cardW, darkBoxH, 28);
    ctx.fillStyle = '#12101C';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const colW = cardW / 3;
    const stats = [
      { label: 'AKTİF KATSAYI', val: formatWeight(calc.totalWeight), color: '#C7B8FF' },
      { label: '1 KATSAYI PAYI', val: formatTRY(calc.unitCost, false), color: '#5FF0B0' },
      { label: calc.hasSettlement ? 'TOPLAM HARCAMA' : 'TOPLAM HEDİYE', val: formatTRY(calc.giftAmount, calc.whole), color: '#FFFFFF' }
    ];

    stats.forEach((s, idx) => {
      const cx = padX + colW * idx + colW / 2;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#9188A6';
      ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(s.label, cx, y + 52);
      ctx.fillStyle = s.color;
      ctx.font = '800 34px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(s.val, cx, y + 102);
    });

    if (evt.iban && evt.iban.trim()) {
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(padX + 34, y + 138);
      ctx.lineTo(padX + cardW - 34, y + 138);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#FCD34D';
      ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(`🏦  ${evt.iban.trim()}`, padX + cardW / 2, y + 186);
    }

    ctx.textAlign = 'left';
  }

  function renderOverviewCardCanvas(summary) {
    const canvas = document.getElementById('shareCardCanvas');
    const ctx = canvas.getContext('2d');

    const W = 1080;
    const padX = 54;
    const cardW = W - padX * 2;
    const rowHeight = 112;
    const rowGap = 14;

    const headerH = 330;
    const progressH = 92;
    const transferSectionH = 70 + Math.max(1, summary.transfers.length) * 86 + 22;
    const famSectionH = 58 + Math.max(1, summary.familyRows.length) * (rowHeight + rowGap);
    const footerH = 185;
    const H = headerH + progressH + transferSectionH + famSectionH + footerH + 64;

    canvas.width = W;
    canvas.height = H;

    // Deep Obsidian Midnight Background
    ctx.fillStyle = '#090810';
    ctx.fillRect(0, 0, W, H);

    // Subtle Aurora Glow Accents
    ctx.save();
    const g1 = ctx.createRadialGradient(W - 100, 120, 20, W - 100, 120, 380);
    g1.addColorStop(0, 'rgba(255, 94, 98, 0.22)');
    g1.addColorStop(1, 'rgba(255, 94, 98, 0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, W, H);

    const g2 = ctx.createRadialGradient(120, H - 180, 20, 120, H - 180, 420);
    g2.addColorStop(0, 'rgba(124, 92, 252, 0.2)');
    g2.addColorStop(1, 'rgba(124, 92, 252, 0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // Header Banner (Coral-Orange-Gold Luxury Gradient)
    const grad = ctx.createLinearGradient(padX, 46, padX + cardW, 304);
    grad.addColorStop(0, '#FF5A5F');
    grad.addColorStop(0.55, '#F07A43');
    grad.addColorStop(1, '#F5B749');
    drawRoundRect(ctx, padX, 46, cardW, 258, 34);
    ctx.fillStyle = grad;
    ctx.fill();

    // Brand pill
    drawRoundRect(ctx, padX + 36, 76, 286, 44, 22);
    ctx.fillStyle = 'rgba(9, 8, 16, 0.26)';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('👻  ÖCÜLER KUMBARA', padX + 58, 105);

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.94)';
    ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(formatDateTR(todayISO()), padX + cardW - 36, 106);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 48px "Fraunces", Georgia, serif';
    ctx.fillText('Genel Hesap Özeti', padX + 36, 188);

    ctx.fillStyle = 'rgba(255, 253, 249, 0.96)';
    ctx.font = '600 23px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      `🎂 ${summary.eventCount} Doğum Günü Toplamı: ${formatTRYPlain(summary.grandTotalSpent, summary.whole)}`,
      padX + 36,
      238
    );

    ctx.fillStyle = 'rgba(255, 253, 249, 0.88)';
    ctx.font = '500 20px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      `✓ ${summary.paymentCount} ödeme kaydı  •  Güncel net mahsup`,
      padX + 36,
      275
    );

    // Progress Box (Dark Glass)
    let y = 332;
    drawRoundRect(ctx, padX, y, cardW, 72, 20);
    ctx.fillStyle = '#151221';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#C9C2D6';
    ctx.font = '700 21px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Genel Tahsilat Durumu', padX + 26, y + 32);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#34E89E';
    ctx.font = '800 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`%${summary.percent}`, padX + cardW - 26, y + 32);
    ctx.textAlign = 'left';

    const barX = padX + 26;
    const barY = y + 46;
    const barW = cardW - 52;
    drawRoundRect(ctx, barX, barY, barW, 13, 7);
    ctx.fillStyle = '#252036';
    ctx.fill();
    if (summary.percent > 0) {
      const pGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
      pGrad.addColorStop(0, '#10B981');
      pGrad.addColorStop(1, '#34E89E');
      drawRoundRect(ctx, barX, barY, Math.max(18, (barW * summary.percent) / 100), 13, 7);
      ctx.fillStyle = pGrad;
      ctx.fill();
    }
    y += 96;

    // Net Settlement Transfers (Kim Kime Ne Kadar Borçlu?)
    ctx.fillStyle = '#F7F4FA';
    ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('💸 KİM KİME NE KADAR BORÇLU?', padX + 6, y + 32);
    y += 52;

    if (summary.transfers.length === 0) {
      drawRoundRect(ctx, padX, y, cardW, 72, 20);
      ctx.fillStyle = 'rgba(34, 229, 139, 0.14)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(34, 229, 139, 0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#5EE5A9';
      ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('🎉 Tüm doğum günlerinde hesaplar kapandı, kimsenin borcu yok!', padX + 28, y + 44);
      y += 88;
    } else {
      summary.transfers.forEach((t) => {
        drawRoundRect(ctx, padX, y, cardW, 74, 20);
        ctx.fillStyle = '#161322';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = '#F7F4FA';
        ctx.font = '800 25px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(`${t.fromName}  ➔  ${t.toName}`, padX + 26, y + 45);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#FF7E70';
        ctx.font = '800 29px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(formatTRY(t.amount, summary.whole), padX + cardW - 26, y + 46);
        ctx.textAlign = 'left';

        y += 86;
      });
    }

    y += 16;

    // Family Cumulative Rows
    ctx.fillStyle = '#F7F4FA';
    ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('📋 AİLE BAZLI GENEL DÖKÜM', padX + 6, y + 32);
    y += 52;

    summary.familyRows.forEach((row) => {
      const isGreenCard = row.remainingNet >= -0.004;
      drawRoundRect(ctx, padX, y, cardW, rowHeight, 22);
      ctx.fillStyle = isGreenCard ? '#121E1D' : '#161322';
      ctx.fill();
      ctx.strokeStyle = isGreenCard ? 'rgba(52, 232, 158, 0.28)' : 'rgba(255, 255, 255, 0.09)';
      ctx.lineWidth = 2;
      ctx.stroke();

      drawRoundRect(ctx, padX + 18, y + 20, 10, rowHeight - 40, 5);
      ctx.fillStyle = row.family.color || '#FF5A5F';
      ctx.fill();

      ctx.fillStyle = '#F7F4FA';
      ctx.font = '800 28px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(row.family.name, padX + 46, y + 48);

      ctx.fillStyle = '#A69DB8';
      ctx.font = '600 19px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        `Harcama: ${formatTRY(row.rawOutOfPocket, summary.whole)}  •  Pay: ${formatTRY(row.totalShare, summary.whole)}  •  Ödeme: ${formatTRY(row.sentPayments, summary.whole)}`,
        padX + 46,
        y + 84
      );

      let pillBg = 'rgba(255, 255, 255, 0.08)';
      let pillInk = '#D4CDE2';
      let pillTxt = '✓ Denk';
      if (row.remainingNet > 0.004) {
        pillBg = 'rgba(52, 232, 158, 0.16)';
        pillInk = '#5EE5A9';
        pillTxt = `+${formatTRY(row.remainingNet, summary.whole)} Alacaklı`;
      } else if (row.remainingNet < -0.004) {
        pillBg = 'rgba(255, 94, 98, 0.18)';
        pillInk = '#FF8B80';
        pillTxt = `${formatTRY(-row.remainingNet, summary.whole)} Borçlu`;
      }

      ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
      const stW = ctx.measureText(pillTxt).width + 32;
      drawRoundRect(ctx, padX + cardW - 26 - stW, y + 37, stW, 40, 20);
      ctx.fillStyle = pillBg;
      ctx.fill();
      ctx.fillStyle = pillInk;
      ctx.textAlign = 'center';
      ctx.fillText(pillTxt, padX + cardW - 26 - stW / 2, y + 64);
      ctx.textAlign = 'left';

      y += rowHeight + rowGap;
    });

    // Footer Dark Summary Box
    y += 12;
    drawRoundRect(ctx, padX, y, cardW, 150, 28);
    ctx.fillStyle = '#12101C';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const colW = cardW / 3;
    const stats = [
      { label: 'ÖDENEN TOPLAM', val: formatTRY(summary.grandPaidTotal, summary.whole), color: '#5CE0A8' },
      { label: 'KALAN NET BORÇ', val: formatTRY(summary.netRemainingTotal, summary.whole), color: '#FF8B7A' },
      { label: 'TOPLAM HARCAMA', val: formatTRY(summary.grandTotalSpent, summary.whole), color: '#FFFDF9' }
    ];

    stats.forEach((s, idx) => {
      const cx = padX + colW * idx + colW / 2;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#B8ACA3';
      ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(s.label, cx, y + 54);
      ctx.fillStyle = s.color;
      ctx.font = '800 34px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(s.val, cx, y + 106);
    });
    ctx.textAlign = 'left';
  }

  // ---------- Modal Helpers ----------
  function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
  }

  function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
  }

  function closeMobileSidebar() {
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebarBackdrop').classList.add('hidden');
  }

  // ---------- Event Wiring ----------
  function bindEvents() {
    function openOverviewView() {
      currentView = 'overview';
      renderAll();
      triggerCardEntrance();
      closeMobileSidebar();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function openEventView(eventId) {
      if (eventId) state.activeEventId = eventId;
      currentView = 'event';
      saveState();
      renderAll();
      triggerCardEntrance();
      closeMobileSidebar();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function openCurrentPngModal() {
      if (currentView === 'overview') {
        currentCardModalMode = 'overview';
        const summary = calculateAllEventsSummary(state.events, state.families, state.settlementPayments);
        renderOverviewCardCanvas(summary);
      } else {
        currentCardModalMode = 'event';
        const evt = getActiveEvent();
        const calc = calculateEvent(evt, state.families);
        renderShareCardCanvas(evt, calc);
      }
      openModal('cardModal');
    }

    // Mobile sidebar & header
    document.getElementById('mobileMenuBtn').addEventListener('click', () => {
      document.getElementById('sidebar').classList.add('open');
      document.getElementById('sidebarBackdrop').classList.remove('hidden');
    });
    document.getElementById('sidebarBackdrop').addEventListener('click', closeMobileSidebar);
    const mobileBrandBtn = document.getElementById('mobileBrandBtn');
    if (mobileBrandBtn) mobileBrandBtn.addEventListener('click', openOverviewView);
    document.getElementById('mobileShareBtn').addEventListener('click', openCurrentPngModal);

    // Overview navigation
    const sidebarOvBtn = document.getElementById('sidebarOverviewBtn');
    if (sidebarOvBtn) sidebarOvBtn.addEventListener('click', openOverviewView);
    const backOvBtn = document.getElementById('backToOverviewBtn');
    if (backOvBtn) backOvBtn.addEventListener('click', openOverviewView);
    const goToOverviewPayBtn = document.getElementById('goToOverviewPayBtn');
    if (goToOverviewPayBtn) goToOverviewPayBtn.addEventListener('click', openOverviewView);

    const ovEventsEl = document.getElementById('overviewEventsList');
    if (ovEventsEl) {
      ovEventsEl.addEventListener('click', (e) => {
        const card = e.target.closest('[data-open-event]');
        if (!card) return;
        openEventView(card.dataset.openEvent);
      });
    }

    // New Event (with celebration confetti!)
    function handleCreateNewEvent(preset = null) {
      const current = getActiveEvent();
      const evt = createDefaultEvent(state.families, current?.iban || '');
      if (preset && preset.memberId) {
        const found = findMemberById(preset.memberId);
        if (found) {
          evt.title = `${found.member.name} Doğum Günü`;
          evt.celebrantType = 'group';
          evt.celebrantMemberId = found.member.id;
        }
        if (preset.date) evt.date = preset.date;
      }
      state.events.unshift(evt);
      state.activeEventId = evt.id;
      currentView = 'event';
      saveState();
      renderAll();
      closeMobileSidebar();
      launchConfetti(false);
      document.getElementById('eventTitleInput').focus();
      document.getElementById('eventTitleInput').select();
      showToast('🎂 Yeni doğum günü oluşturuldu! 🎉');
    }

    const newEventBtn = document.getElementById('newEventBtn');
    if (newEventBtn) newEventBtn.addEventListener('click', () => handleCreateNewEvent());
    const ovNewBtn = document.getElementById('overviewNewEventBtn');
    if (ovNewBtn) ovNewBtn.addEventListener('click', () => handleCreateNewEvent());

    // Archive / Unarchive Event Toggle
    const archiveEventBtn = document.getElementById('archiveEventBtn');
    if (archiveEventBtn) {
      archiveEventBtn.addEventListener('click', () => {
        const current = getActiveEvent();
        if (!current) return;
        current.archived = !current.archived;
        saveState();
        renderAll();
        showToast(current.archived ? '📦 Doğum günü tamamlananlara taşındı.' : '📂 Doğum günü tekrar aktif yapıldı.');
      });
    }

    // Personal Individual Member Selector (Sidebar + Overview Banner + Welcome Login Modal)
    const myMemberSelect = document.getElementById('myMemberSelect');
    if (myMemberSelect) {
      myMemberSelect.addEventListener('change', (e) => {
        const nextId = e.target.value;
        setMyMemberPreference(nextId);
        const found = nextId ? findMemberById(nextId) : null;
        showToast(found ? `👤 Hoş geldin ${found.member.name}! (${found.family.name})` : 'Kişi seçimi temizlendi.');
      });
    }

    const memberLoginGrid = document.getElementById('memberLoginGrid');
    if (memberLoginGrid) {
      memberLoginGrid.addEventListener('click', (e) => {
        const chip = e.target.closest('[data-login-member]');
        if (!chip) return;
        const mId = chip.dataset.loginMember;
        setMyMemberPreference(mId);
        closeModal('memberLoginModal');
        const found = findMemberById(mId);
        if (found) {
          showToast(`👋 Hoş geldin ${found.member.name}! (${found.family.name}) — bu cihazda hatırlandı.`, 3200);
        }
      });
    }

    const memberLoginBackdrop = document.getElementById('memberLoginBackdrop');
    if (memberLoginBackdrop) {
      memberLoginBackdrop.addEventListener('click', () => {
        if (myMemberId) closeModal('memberLoginModal');
      });
    }

    const myFamilyBanner = document.getElementById('myFamilyBanner');
    if (myFamilyBanner) {
      myFamilyBanner.addEventListener('click', (e) => {
        if (e.target.closest('[data-open-member-login]')) {
          openMemberLoginModal(true);
          return;
        }
        if (e.target.closest('[data-open-push-settings]')) {
          openPushSettingsModal();
          return;
        }
        const quickPay = e.target.closest('[data-my-quick-pay-from]');
        if (quickPay) {
          openPaymentEntryModal({
            isManual: false,
            fromId: quickPay.dataset.myQuickPayFrom,
            toId: quickPay.dataset.myQuickPayTo,
            maxAmount: parseFloat(quickPay.dataset.myQuickPayMax) || 0
          });
        }
      });
    }

    // Push Notifications Modal & Sidebar Button
    const sidebarPushBtn = document.getElementById('sidebarPushBtn');
    if (sidebarPushBtn) {
      sidebarPushBtn.addEventListener('click', () => {
        closeMobileSidebar();
        openPushSettingsModal();
      });
    }
    const pushEnableBtn = document.getElementById('pushEnableBtn');
    if (pushEnableBtn) pushEnableBtn.addEventListener('click', enablePushNotifications);
    const pushDisableBtn = document.getElementById('pushDisableBtn');
    if (pushDisableBtn) pushDisableBtn.addEventListener('click', disablePushNotifications);
    const pushTestBtn = document.getElementById('pushTestBtn');
    if (pushTestBtn) pushTestBtn.addEventListener('click', sendTestPushNotification);

    // Celebrations Card & Modal Events
    const openCelBtn = document.getElementById('openCelebrationModalBtn');
    if (openCelBtn) {
      openCelBtn.addEventListener('click', () => openCelebrationModal({}));
    }

    const celListEl = document.getElementById('celebrationsList');
    if (celListEl) {
      celListEl.addEventListener('click', (e) => {
        if (e.target.closest('[data-open-member-login]')) {
          openMemberLoginModal(true);
          return;
        }
        const editBtn = e.target.closest('[data-edit-celebration]');
        if (editBtn) {
          openCelebrationModal({ celebrationId: editBtn.dataset.editCelebration });
          return;
        }
        const delBtn = e.target.closest('[data-delete-celebration]');
        if (delBtn) {
          deleteCelebrationById(delBtn.dataset.deleteCelebration);
        }
      });
    }

    const celMemberSel = document.getElementById('celebrationMemberSelect');
    if (celMemberSel) {
      celMemberSel.addEventListener('change', updateCelebrationSurpriseHint);
    }

    const celForm = document.getElementById('celebrationForm');
    if (celForm) {
      celForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errBox = document.getElementById('celebrationFormError');
        const submitBtn = document.getElementById('celebrationSubmitBtn');
        errBox.classList.add('hidden');
        errBox.textContent = '';

        const celId = document.getElementById('celebrationIdInput').value.trim();
        const rawVal = document.getElementById('celebrationMemberSelect').value;
        const isExternal = rawVal === '__external__';
        const memberId = isExternal ? '' : rawVal;
        const found = memberId ? findMemberById(memberId) : null;
        const memberName = isExternal
          ? document.getElementById('celebrationExternalInput').value.trim()
          : found
          ? found.member.name
          : '';
        const familyId = found ? found.family.id : '';
        const date = document.getElementById('celebrationDateInput').value.trim();
        const time = document.getElementById('celebrationTimeInput').value.trim();
        const note = document.getElementById('celebrationNoteInput').value.trim();

        if (!memberName) {
          errBox.textContent = 'Lütfen kimin doğum günü kutlanacağını girin.';
          errBox.classList.remove('hidden');
          return;
        }
        if (!date) {
          errBox.textContent = 'Lütfen bir kutlama tarihi seçin.';
          errBox.classList.remove('hidden');
          return;
        }

        const creator = myMemberId ? findMemberById(myMemberId) : null;
        const payload = {
          id: celId || undefined,
          memberId,
          memberName,
          familyId,
          date,
          time,
          note,
          createdByMemberId: myMemberId || '',
          createdByName: creator ? creator.member.name : ''
        };

        submitBtn.disabled = true;
        submitBtn.textContent = 'Kaydediliyor...';

        try {
          if (isCloudMode && !isPreviewReadonly) {
            const headers = { 'Content-Type': 'application/json' };
            if (myMemberId) headers['X-Member-Id'] = myMemberId;
            const res = await fetch('/api/kumbara/celebration', {
              method: 'POST',
              headers,
              body: JSON.stringify(payload)
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !json.ok) {
              errBox.textContent = json.error || 'Kutlama günü kaydedilemedi.';
              errBox.classList.remove('hidden');
              return;
            }
            if (json.data) {
              state = normalizeState(json.data);
            }
            cloudUpdatedAt = json.updatedAt || new Date().toISOString();
            closeModal('celebrationModal');
            renderAll();
            launchConfetti(false);

            const sentCount = json.pushStats?.sent || 0;
            const excludedNote = memberId ? ` (${memberName} hariç 🤫)` : '';
            if (sentCount > 0) {
              showToast(`🎉 ${memberName} kutlama günü kaydedildi! ${sentCount} telefona bildirim gönderildi${excludedNote}`, 4200);
            } else {
              showToast(`🎉 ${memberName} kutlama günü kaydedildi! Bildirimi açık telefonlara otomatik düşecek${excludedNote}`, 4000);
            }
          } else {
            state.celebrations = Array.isArray(state.celebrations) ? state.celebrations : [];
            const localRec = {
              ...payload,
              id: celId || uid('cel'),
              createdAt: Date.now()
            };
            const idx = state.celebrations.findIndex((c) => c.id === localRec.id);
            if (idx >= 0) state.celebrations[idx] = localRec;
            else state.celebrations.unshift(localRec);
            saveState();
            closeModal('celebrationModal');
            renderAll();
            launchConfetti(false);
            showToast(`🎉 ${memberName} için kutlama günü kaydedildi!`);
          }
        } catch (_) {
          errBox.textContent = 'Bağlantı hatası: kutlama günü kaydedilemedi.';
          errBox.classList.remove('hidden');
        } finally {
          submitBtn.disabled = false;
          submitBtn.textContent = '🎉 Kaydet & Bildir';
        }
      });
    }

    // Upcoming Birthdays Card Actions
    const editBdaysBtn = document.getElementById('editBirthdaysDatesBtn');
    if (editBdaysBtn) {
      editBdaysBtn.addEventListener('click', () => {
        renderFamiliesPoolModal();
        openModal('familiesModal');
      });
    }

    const upcomingListEl = document.getElementById('upcomingBirthdaysList');
    if (upcomingListEl) {
      upcomingListEl.addEventListener('click', (e) => {
        if (e.target.closest('[data-open-family-dates]')) {
          renderFamiliesPoolModal();
          openModal('familiesModal');
          return;
        }
        const planBtn = e.target.closest('[data-plan-cel-member]');
        if (planBtn) {
          const mId = planBtn.dataset.planCelMember;
          const existingCel = getVisibleCelebrations().find(
            (c) => c.memberId === mId && (getDaysUntilISO(c.date) ?? -1) >= 0
          );
          if (existingCel) {
            openCelebrationModal({ celebrationId: existingCel.id });
          } else {
            openCelebrationModal({ memberId: mId, date: planBtn.dataset.planCelIso });
          }
          return;
        }
        const createBtn = e.target.closest('[data-create-bday-member]');
        if (createBtn && !isReadonly()) {
          handleCreateNewEvent({
            memberId: createBtn.dataset.createBdayMember,
            date: createBtn.dataset.createBdayIso
          });
        }
      });
    }

    // Archive Status & Year Filters (Overview + Sidebar)
    const ovArchiveFilters = document.getElementById('overviewArchiveFilters');
    if (ovArchiveFilters) {
      ovArchiveFilters.addEventListener('click', (e) => {
        const seg = e.target.closest('[data-archive-status]');
        if (!seg) return;
        archiveStatusFilter = seg.dataset.archiveStatus || 'all';
        renderAll();
      });
    }

    [document.getElementById('overviewYearFilter'), document.getElementById('sidebarYearFilter')].forEach((sel) => {
      if (!sel) return;
      sel.addEventListener('change', (e) => {
        archiveYearFilter = e.target.value || 'all';
        renderAll();
      });
    });

    // Select Event from Archive
    document.getElementById('eventList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-select-event]');
      if (!btn) return;
      openEventView(btn.dataset.selectEvent);
    });

    // Playful Ghost Burst + jump to Overview on clicking brand logo
    const brandBtn = document.getElementById('brandLogoBtn');
    if (brandBtn) {
      brandBtn.addEventListener('click', (e) => {
        spawnGhostBurst(e.clientX || 80, e.clientY || 60, 6);
        openOverviewView();
      });
    }

    // Floating Ghosts On/Off Toggle
    const ghostToggleBtn = document.getElementById('ghostToggleBtn');
    if (ghostToggleBtn) {
      ghostToggleBtn.addEventListener('click', () => {
        const stage = document.getElementById('ghostStage');
        const currentlyHidden = stage && stage.classList.contains('hidden');
        applyGhostsVisibility(currentlyHidden);
        showToast(currentlyHidden ? 'Arka plan hayalet dokusu açıldı.' : 'Arka plan hayalet dokusu gizlendi.');
      });
    }

    // Duplicate Event
    document.getElementById('duplicateEventBtn').addEventListener('click', () => {
      const current = getActiveEvent();
      if (!current) return;
      const copy = clone(current);
      copy.id = uid('evt');
      copy.title = `${current.title} (Kopya)`;
      copy.paidMap = {};
      copy.transferPaidMap = {};
      copy.createdAt = Date.now();
      state.events.unshift(copy);
      state.activeEventId = copy.id;
      saveState();
      renderAll();
      showToast('Etkinlik kopyalandı (ödemeler sıfırlandı).');
    });

    // Delete Event
    document.getElementById('deleteEventBtn').addEventListener('click', () => {
      if (state.events.length <= 1) {
        showToast('En az bir doğum günü kaydı bulunmalıdır.');
        return;
      }
      const current = getActiveEvent();
      if (!confirm(`"${current.title}" kaydını silmek istediğinize emin misiniz?`)) return;
      state.events = state.events.filter((e) => e.id !== current.id);
      state.activeEventId = state.events[0].id;
      saveState();
      renderAll();
      showToast('Etkinlik silindi.');
    });

    // Editable inputs
    document.getElementById('eventTitleInput').addEventListener('input', (e) => {
      const evt = getActiveEvent();
      evt.title = e.target.value;
      saveState();
      renderSidebar();
    });

    document.getElementById('giftAmountInput').addEventListener('input', (e) => {
      const evt = getActiveEvent();
      if (evt.expenseMode === 'detailed') return;
      evt.giftAmount = parseFloat(e.target.value) || 0;
      saveState();
      renderAll();
    });

    document.getElementById('eventDateInput').addEventListener('change', (e) => {
      const evt = getActiveEvent();
      evt.date = e.target.value;
      saveState();
      renderAll();
    });

    document.getElementById('giftNameInput').addEventListener('input', (e) => {
      const evt = getActiveEvent();
      evt.giftName = e.target.value;
      saveState();
    });

    document.getElementById('ibanInput').addEventListener('input', (e) => {
      const evt = getActiveEvent();
      evt.iban = e.target.value;
      saveState();
    });

    // Expense Mode Toggle
    document.querySelectorAll('[data-expense-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const evt = getActiveEvent();
        const nextMode = btn.dataset.expenseMode;
        evt.expenseMode = nextMode;
        if (nextMode === 'detailed' && (!evt.expenses || evt.expenses.length === 0)) {
          const initialAmt = Number(evt.giftAmount) || 0;
          evt.expenses = [
            createExpenseItem(evt.giftName || 'Hediye', initialAmt, [
              { familyId: state.families[0]?.id || '', amount: initialAmt }
            ])
          ];
        } else if (nextMode === 'simple' && evt.expenses && evt.expenses.length > 0) {
          evt.giftAmount = evt.expenses.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
        }
        saveState();
        renderAll();
      });
    });

    // Add Expense Item
    document.getElementById('addExpenseItemBtn').addEventListener('click', () => {
      const evt = getActiveEvent();
      evt.expenses = evt.expenses || [];
      const defaultTitle = evt.expenses.length === 0 ? 'Hediye' : evt.expenses.length === 1 ? 'Pasta' : 'Ek Harcama';
      evt.expenses.push(createExpenseItem(defaultTitle, 0, [{ familyId: '', amount: 0 }]));
      saveState();
      renderAll();
    });

    // Expenses List Delegated Events (title, amount, payer family, payer amount, add/remove payer, split equal, delete item)
    const expListEl = document.getElementById('expensesList');

    expListEl.addEventListener('input', (e) => {
      const evt = getActiveEvent();
      const titleInput = e.target.closest('[data-exp-title]');
      if (titleInput) {
        const item = evt.expenses.find((x) => x.id === titleInput.dataset.expTitle);
        if (item) {
          item.title = titleInput.value;
          saveState();
        }
        return;
      }

      const amtInput = e.target.closest('[data-exp-amount]');
      if (amtInput) {
        const item = evt.expenses.find((x) => x.id === amtInput.dataset.expAmount);
        if (item) {
          const val = parseFloat(amtInput.value) || 0;
          item.amount = val;
          // If only 1 payer row exists, automatically sync its value in-place without rebuilding DOM
          if (item.payers && item.payers.length === 1) {
            item.payers[0].amount = val;
            const singlePayerInput = expListEl.querySelector(
              `[data-exp-payer-amt="${CSS.escape(item.id)}"][data-payer-idx="0"]`
            );
            if (singlePayerInput && document.activeElement !== singlePayerInput) {
              singlePayerInput.value = amtInput.value;
            }
          }
          saveState();
          renderAll({ skipExpensesRebuild: true });
        }
        return;
      }

      const payerAmtInput = e.target.closest('[data-exp-payer-amt]');
      if (payerAmtInput) {
        const item = evt.expenses.find((x) => x.id === payerAmtInput.dataset.expPayerAmt);
        const pIdx = Number(payerAmtInput.dataset.payerIdx);
        if (item && item.payers && item.payers[pIdx]) {
          item.payers[pIdx].amount = parseFloat(payerAmtInput.value) || 0;
          saveState();
          renderAll({ skipExpensesRebuild: true });
        }
      }
    });

    expListEl.addEventListener('change', (e) => {
      const evt = getActiveEvent();
      const famSelect = e.target.closest('[data-exp-payer-fam]');
      if (famSelect) {
        const item = evt.expenses.find((x) => x.id === famSelect.dataset.expPayerFam);
        const pIdx = Number(famSelect.dataset.payerIdx);
        if (item && item.payers && item.payers[pIdx]) {
          item.payers[pIdx].familyId = famSelect.value;
          if (item.payers.length === 1 && !item.payers[0].amount && item.amount) {
            item.payers[0].amount = item.amount;
          }
          saveState();
          renderAll();
        }
      }
    });

    expListEl.addEventListener('click', (e) => {
      const evt = getActiveEvent();

      const delExpBtn = e.target.closest('[data-delete-expense]');
      if (delExpBtn) {
        evt.expenses = (evt.expenses || []).filter((x) => x.id !== delExpBtn.dataset.deleteExpense);
        saveState();
        renderAll();
        return;
      }

      const addPayerBtn = e.target.closest('[data-add-payer]');
      if (addPayerBtn) {
        const item = (evt.expenses || []).find((x) => x.id === addPayerBtn.dataset.addPayer);
        if (!item) return;
        item.payers = item.payers || [];
        // Pick an unused family if possible
        const usedIds = new Set(item.payers.map((p) => p.familyId));
        const nextFam = state.families.find((f) => !usedIds.has(f.id));
        const currentAssigned = item.payers.reduce((s, p) => s + (Number(p.amount) || 0), 0);
        const remaining = Math.max(0, roundMoney((Number(item.amount) || 0) - currentAssigned, false));

        if (item.payers.length === 1 && remaining === 0 && item.amount > 0) {
          // Convenience: when splitting a full-amount single payer into 2, split 50/50 automatically!
          const half = roundMoney(item.amount / 2, false);
          item.payers[0].amount = half;
          item.payers.push({ familyId: nextFam ? nextFam.id : '', amount: roundMoney(item.amount - half, false) });
        } else {
          item.payers.push({ familyId: nextFam ? nextFam.id : '', amount: remaining });
        }
        saveState();
        renderAll();
        return;
      }

      const remPayerBtn = e.target.closest('[data-remove-payer]');
      if (remPayerBtn) {
        const item = (evt.expenses || []).find((x) => x.id === remPayerBtn.dataset.removePayer);
        const pIdx = Number(remPayerBtn.dataset.payerIdx);
        if (item && item.payers && item.payers.length > 1) {
          item.payers.splice(pIdx, 1);
          if (item.payers.length === 1) {
            item.payers[0].amount = Number(item.amount) || 0;
          }
          saveState();
          renderAll();
        }
        return;
      }

      const splitBtn = e.target.closest('[data-split-equal]');
      if (splitBtn) {
        const item = (evt.expenses || []).find((x) => x.id === splitBtn.dataset.splitEqual);
        if (item && item.payers && item.payers.length > 0) {
          const total = Math.max(0, Number(item.amount) || 0);
          const n = item.payers.length;
          const each = roundMoney(total / n, false);
          let acc = 0;
          item.payers.forEach((p, idx) => {
            if (idx === n - 1) {
              p.amount = roundMoney(total - acc, false);
            } else {
              p.amount = each;
              acc += each;
            }
          });
          saveState();
          renderAll();
        }
      }
    });

    // Celebrant Mode Switch
    document.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const evt = getActiveEvent();
        evt.celebrantType = btn.dataset.mode;
        if (evt.celebrantType === 'group' && !evt.celebrantMemberId && state.families[0]?.members[0]) {
          evt.celebrantMemberId = state.families[0].members[0].id;
        }
        saveState();
        renderAll();
      });
    });

    document.getElementById('celebrantSelect').addEventListener('change', (e) => {
      const evt = getActiveEvent();
      evt.celebrantMemberId = e.target.value;
      const found = findMemberById(evt.celebrantMemberId);
      if (found && (!evt.title || evt.title === 'Yeni Doğum Günü')) {
        evt.title = `${found.member.name} Doğum Günü`;
      }
      saveState();
      renderAll();
    });

    document.getElementById('externalNameInput').addEventListener('input', (e) => {
      const evt = getActiveEvent();
      evt.externalName = e.target.value;
      saveState();
    });

    // Family Participation Checkboxes
    document.getElementById('familyToggleGrid').addEventListener('change', (e) => {
      const cb = e.target.closest('[data-toggle-family]');
      if (!cb) return;
      const famId = cb.dataset.toggleFamily;
      const evt = getActiveEvent();
      const set = new Set(evt.activeFamilyIds || []);
      if (cb.checked) set.add(famId);
      else set.delete(famId);
      evt.activeFamilyIds = Array.from(set);
      saveState();
      renderAll();
    });

    // Quick Add Extra Family from Event Card
    document.getElementById('quickAddExtraFamilyBtn').addEventListener('click', () => {
      autoCheckNewFamilyForCurrentEvent = true;
      renderFamiliesPoolModal();
      openModal('familiesModal');
      openFamilyEditor(null);
    });

    // Rounding Toggle
    document.getElementById('roundToggle').addEventListener('change', (e) => {
      const evt = getActiveEvent();
      evt.roundToWholeTL = e.target.checked;
      saveState();
      renderAll();
    });

    // Admin Lock Overview Payments Toggle
    const lockOvToggleEl = document.getElementById('lockOverviewPayToggle');
    if (lockOvToggleEl) {
      lockOvToggleEl.addEventListener('change', (e) => {
        state.lockOverviewPayments = e.target.checked;
        saveState();
        renderAll();
        showToast(
          state.lockOverviewPayments
            ? 'Grup üyelerinin ödeme girişi kilitlendi.'
            : 'Grup üyeleri ana sayfadan kısmi veya tam ödeme girebilir.'
        );
      });
    }

    // ---------- Overview Partial / Full Settlement Payment Modal ----------
    function populateManualPaymentSelects() {
      const fromSel = document.getElementById('payFromSelect');
      const toSel = document.getElementById('payToSelect');
      if (!fromSel || !toSel) return;
      const famOpts = state.families
        .map((f) => `<option value="${escapeHtml(f.id)}">${escapeHtml(f.name)}</option>`)
        .join('');
      fromSel.innerHTML = famOpts;
      toSel.innerHTML = `${famOpts}<option value="__kumbara__">Kumbara (Ortak Kasa)</option>`;
      if (state.families.length > 1) {
        toSel.value = state.families[1].id;
      }
    }

    function openPaymentEntryModal(opts) {
      if (!canEnterOverviewPayments()) {
        showToast('Ödeme girişi yönetici tarafından kilitlenmiş.');
        return;
      }
      const isManual = Boolean(opts && opts.isManual);
      const bannerEl = document.getElementById('paymentPairBanner');
      const manualEl = document.getElementById('paymentManualPickers');
      const quickEl = document.getElementById('paymentQuickBtns');
      const fullBtn = document.getElementById('payQuickFullBtn');
      const halfBtn = document.getElementById('payQuickHalfBtn');
      const amtInput = document.getElementById('paymentAmountInput');
      const noteInput = document.getElementById('paymentNoteInput');
      const errBox = document.getElementById('paymentEntryError');

      errBox.classList.add('hidden');
      noteInput.value = '';
      amtInput.value = '';

      if (isManual) {
        pendingPaymentDraft = { isManual: true, maxAmount: 0 };
        bannerEl.classList.add('hidden');
        manualEl.classList.remove('hidden');
        quickEl.classList.add('hidden');
        populateManualPaymentSelects();
      } else {
        const fromFam = findFamilyById(opts.fromId);
        const toFam = opts.toId === '__kumbara__' ? null : findFamilyById(opts.toId);
        const fromName = fromFam ? fromFam.name : 'Aile';
        const toName = opts.toId === '__kumbara__' ? 'Kumbara (Ortak Kasa)' : toFam ? toFam.name : 'Aile';
        const fromColor = fromFam?.color || '#E05A47';
        const toColor = opts.toId === '__kumbara__' ? '#E05A47' : toFam?.color || '#1B9966';
        const maxAmount = Math.max(0, Number(opts.maxAmount) || 0);
        const summary = calculateAllEventsSummary(state.events, state.families, state.settlementPayments);

        pendingPaymentDraft = {
          isManual: false,
          fromId: opts.fromId,
          toId: opts.toId,
          fromName,
          toName,
          fromColor,
          toColor,
          maxAmount,
          whole: summary.whole
        };

        bannerEl.classList.remove('hidden');
        manualEl.classList.add('hidden');
        bannerEl.innerHTML = `
          <div class="payment-pair-flow">
            <span class="transfer-party"><span class="party-dot" style="background:${escapeHtml(fromColor)}"></span>${escapeHtml(fromName)}</span>
            <span class="transfer-arrow">${SVG_ICONS.arrowRight}</span>
            <span class="transfer-party"><span class="party-dot" style="background:${escapeHtml(toColor)}"></span>${escapeHtml(toName)}</span>
          </div>
          <div class="payment-pair-remaining">Kalan borç: <strong class="num">${formatTRYHtml(maxAmount, summary.whole)}</strong></div>
        `;

        if (maxAmount > 0.004) {
          const halfVal = roundMoney(maxAmount / 2, summary.whole);
          quickEl.classList.remove('hidden');
          fullBtn.textContent = `Tamamını Öde (${formatTRY(maxAmount, summary.whole)})`;
          fullBtn.dataset.quickVal = String(maxAmount);
          halfBtn.textContent = `Yarısı (${formatTRY(halfVal, summary.whole)})`;
          halfBtn.dataset.quickVal = String(halfVal);
        } else {
          quickEl.classList.add('hidden');
        }
      }

      openModal('paymentEntryModal');
      setTimeout(() => amtInput.focus(), 40);
    }

    const payQuickFullBtn = document.getElementById('payQuickFullBtn');
    const payQuickHalfBtn = document.getElementById('payQuickHalfBtn');
    [payQuickFullBtn, payQuickHalfBtn].forEach((btn) => {
      if (!btn) return;
      btn.addEventListener('click', () => {
        const amtInput = document.getElementById('paymentAmountInput');
        if (amtInput && btn.dataset.quickVal) {
          amtInput.value = btn.dataset.quickVal;
          amtInput.focus();
        }
      });
    });

    const ovSettlementListEl = document.getElementById('overviewSettlementList');
    if (ovSettlementListEl) {
      ovSettlementListEl.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-open-pay-from]');
        if (!btn) return;
        openPaymentEntryModal({
          isManual: false,
          fromId: btn.dataset.openPayFrom,
          toId: btn.dataset.openPayTo,
          maxAmount: parseFloat(btn.dataset.openPayMax) || 0
        });
      });
    }

    const openAllPaymentsBtn = document.getElementById('openAllPaymentsBtn');
    if (openAllPaymentsBtn) {
      openAllPaymentsBtn.addEventListener('click', () => {
        const summary = calculateAllEventsSummary(state.events, state.families, state.settlementPayments);
        renderAllPaymentsModal(summary);
        openModal('allPaymentsModal');
      });
    }

    const openManualPaymentBtn = document.getElementById('openManualPaymentBtn');
    if (openManualPaymentBtn) {
      openManualPaymentBtn.addEventListener('click', () => openPaymentEntryModal({ isManual: true }));
    }

    const paymentEntryForm = document.getElementById('paymentEntryForm');
    if (paymentEntryForm) {
      paymentEntryForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!pendingPaymentDraft) return;

        const amtInput = document.getElementById('paymentAmountInput');
        const noteInput = document.getElementById('paymentNoteInput');
        const errBox = document.getElementById('paymentEntryError');
        const submitBtn = document.getElementById('paymentEntrySubmitBtn');

        errBox.classList.add('hidden');
        const rawAmt = parseFloat(String(amtInput.value).replace(',', '.'));
        if (!Number.isFinite(rawAmt) || rawAmt <= 0) {
          errBox.textContent = 'Lütfen 0\'dan büyük geçerli bir tutar girin.';
          errBox.classList.remove('hidden');
          amtInput.focus();
          return;
        }
        const amount = roundMoney(rawAmt, false);

        let fromId = pendingPaymentDraft.fromId;
        let toId = pendingPaymentDraft.toId;
        if (pendingPaymentDraft.isManual) {
          fromId = document.getElementById('payFromSelect').value;
          toId = document.getElementById('payToSelect').value;
        }

        if (!fromId || !toId || fromId === toId) {
          errBox.textContent = 'Ödeyen ve alacaklı aile farklı olmalıdır.';
          errBox.classList.remove('hidden');
          return;
        }

        if (
          !pendingPaymentDraft.isManual &&
          pendingPaymentDraft.maxAmount > 0 &&
          amount > pendingPaymentDraft.maxAmount + 0.01
        ) {
          if (
            !confirm(
              `Girilen tutar (${formatTRY(amount, false)}) kalan borçtan (${formatTRY(
                pendingPaymentDraft.maxAmount,
                pendingPaymentDraft.whole
              )}) fazla. Yine de kaydedilsin mi?`
            )
          ) {
            return;
          }
        }

        // Duplicate Payment Protection (within last 3 minutes, same pair & amount)
        const recentDup = (state.settlementPayments || []).find((p) => {
          if (p.fromId !== fromId || p.toId !== toId) return false;
          if (Math.abs((Number(p.amount) || 0) - amount) > 0.01) return false;
          const ts = Number(p.createdAt) || 0;
          return ts > 0 && Date.now() - ts < 180000;
        });
        if (recentDup) {
          const secsAgo = Math.max(1, Math.round((Date.now() - Number(recentDup.createdAt)) / 1000));
          const fromLabel = findFamilyById(fromId)?.name || 'Gönderen';
          const toLabel = toId === '__kumbara__' ? 'Kumbara (Ortak Kasa)' : findFamilyById(toId)?.name || 'Alıcı';
          if (
            !confirm(
              `⚠️ Çift Ödeme Uyarısı!\n\n${fromLabel} → ${toLabel} için ${formatTRY(amount, false)} tutarında bir ödeme ${secsAgo} saniye önce zaten kaydedilmiş.\n\nYine de ikinci kez eklemek istiyor musunuz?`
            )
          ) {
            return;
          }
        }

        const note = noteInput.value.trim();
        const entry = {
          id: uid('sp'),
          fromId,
          toId,
          amount,
          date: todayISO(),
          note,
          createdAt: Date.now()
        };

        submitBtn.disabled = true;
        submitBtn.textContent = 'Kaydediliyor...';

        try {
          if (isCloudMode && !isPreviewReadonly) {
            if (isAdminAuthenticated && cloudSyncState === 'dirty') {
              await saveCloudNow(false);
            }
            const headers = { 'Content-Type': 'application/json' };
            if (isAdminAuthenticated && adminPin) {
              headers['X-Admin-Pin'] = adminPin;
            }
            if (myMemberId) {
              headers['X-Member-Id'] = myMemberId;
            }
            const res = await fetch('/api/kumbara/settlement', {
              method: 'POST',
              headers,
              body: JSON.stringify(entry)
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !json.ok) {
              errBox.textContent = json.error || 'Ödeme kaydedilemedi.';
              errBox.classList.remove('hidden');
              return;
            }
            if (json.data) {
              state = normalizeState(json.data);
            } else {
              state.settlementPayments = state.settlementPayments || [];
              state.settlementPayments.unshift(entry);
            }
            try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
            cloudUpdatedAt = json.updatedAt || new Date().toISOString();
            cloudSyncState = 'saved';
          } else {
            state.settlementPayments = state.settlementPayments || [];
            state.settlementPayments.unshift(entry);
            if (!isPreviewReadonly) saveState();
          }

          lastFlashKey = `ov:${fromId}->${toId}`;
          closeModal('paymentEntryModal');
          renderAll();
          launchConfetti(false);
          spawnGhostBurst(window.innerWidth / 2, window.innerHeight * 0.35, 5);
          showToast(`🎉 ${formatTRY(amount, false)} ödeme kaydedildi ve borçtan düşüldü!`, 3400);
        } catch (_) {
          errBox.textContent = 'Bağlantı hatası: ödeme kaydedilemedi.';
          errBox.classList.remove('hidden');
        } finally {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Ödemeyi Kaydet';
        }
      });
    }

    const ovHistoryListEl = document.getElementById('overviewPaymentsHistoryList');
    if (ovHistoryListEl) {
      ovHistoryListEl.addEventListener('click', async (e) => {
        const delBtn = e.target.closest('[data-delete-settlement-pay]');
        if (!delBtn) return;
        if (!canDeleteOverviewPayments()) {
          showToast('Ödeme geri alma işlemini yalnızca yönetici yapabilir.');
          return;
        }
        const payId = delBtn.dataset.deleteSettlementPay;
        const item = (state.settlementPayments || []).find((p) => p.id === payId);
        if (!item) return;

        const fromFam = findFamilyById(item.fromId);
        const toFam = item.toId === '__kumbara__' ? { name: 'Kumbara' } : findFamilyById(item.toId);
        if (
          !confirm(
            `${fromFam?.name || 'Aile'} ➔ ${toFam?.name || 'Aile'} (${formatTRY(
              item.amount,
              false
            )}) ödemesi geri alınsın mı?`
          )
        ) {
          return;
        }

        if (isCloudMode && !isPreviewReadonly) {
          try {
            if (isAdminAuthenticated && cloudSyncState === 'dirty') {
              await saveCloudNow(false);
            }
            const headers = { 'Content-Type': 'application/json' };
            if (isAdminAuthenticated && adminPin) {
              headers['X-Admin-Pin'] = adminPin;
            }
            if (myMemberId) {
              headers['X-Member-Id'] = myMemberId;
            }
            const res = await fetch('/api/kumbara/settlement', {
              method: 'DELETE',
              headers,
              body: JSON.stringify({ paymentId: payId })
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !json.ok) {
              showToast(json.error || 'Ödeme geri alınamadı.', 3400);
              return;
            }
            if (json.data) {
              state = normalizeState(json.data);
            } else {
              state.settlementPayments = (state.settlementPayments || []).filter((p) => p.id !== payId);
            }
            try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
            cloudUpdatedAt = json.updatedAt || new Date().toISOString();
            cloudSyncState = 'saved';
            renderAll();
            showToast('Ödeme geri alındı, kalan borç güncellendi.');
          } catch (_) {
            showToast('Bağlantı hatası: ödeme geri alınamadı.', 3400);
          }
          return;
        }

        state.settlementPayments = (state.settlementPayments || []).filter((p) => p.id !== payId);
        if (!isPreviewReadonly) saveState();
        renderAll();
        showToast('Ödeme geri alındı, kalan borç güncellendi.');
      });
    }

    // Family Pool Modal Controls
    document.getElementById('openFamiliesBtn').addEventListener('click', () => {
      autoCheckNewFamilyForCurrentEvent = false;
      document.getElementById('familyEditorBox').classList.add('hidden');
      renderFamiliesPoolModal();
      openModal('familiesModal');
      closeMobileSidebar();
    });

    document.getElementById('addFamilyFormToggle').addEventListener('click', () => openFamilyEditor(null));
    document.getElementById('addMemberRowBtn').addEventListener('click', () => appendMemberEditorRow('', 1, ''));
    document.getElementById('cancelFamilyEditBtn').addEventListener('click', () => {
      editingFamilyId = null;
      autoCheckNewFamilyForCurrentEvent = false;
      document.getElementById('familyEditorBox').classList.add('hidden');
    });
    document.getElementById('saveFamilyEditBtn').addEventListener('click', saveFamilyFromEditor);

    document.getElementById('familiesPoolList').addEventListener('click', (e) => {
      const editBtn = e.target.closest('[data-edit-family]');
      if (editBtn) {
        openFamilyEditor(editBtn.dataset.editFamily);
        return;
      }
      const delBtn = e.target.closest('[data-delete-family]');
      if (delBtn) {
        const famId = delBtn.dataset.deleteFamily;
        const fam = state.families.find((f) => f.id === famId);
        if (!fam) return;
        if (state.families.length <= 1) {
          showToast('En az bir aile bulunmalıdır.');
          return;
        }
        if (!confirm(`"${fam.name}" ailesini havuzdan silmek istiyor musunuz?`)) return;
        state.families = state.families.filter((f) => f.id !== famId);
        state.events.forEach((ev) => {
          ev.activeFamilyIds = (ev.activeFamilyIds || []).filter((id) => id !== famId);
          if (ev.paidMap) delete ev.paidMap[famId];
          (ev.expenses || []).forEach((exp) => {
            (exp.payers || []).forEach((p) => {
              if (p.familyId === famId) p.familyId = '';
            });
          });
        });
        saveState();
        renderFamiliesPoolModal();
        renderAll();
        showToast(`${fam.name} silindi.`);
      }
    });

    document.getElementById('resetDefaultFamiliesBtn').addEventListener('click', () => {
      if (!confirm('Ana 4 aile (Deliçaylar, Balcılar, Gökmenler, Talanlar) varsayılan kişi ve katsayılarına döndürülsün mü? Ekstra aileleriniz korunur.')) {
        return;
      }
      const extras = state.families.filter((f) => !f.isCore && !DEFAULT_FAMILIES.some((d) => d.id === f.id));
      state.families = [...clone(DEFAULT_FAMILIES), ...extras];
      saveState();
      renderFamiliesPoolModal();
      renderAll();
      showToast('Ana 4 aile varsayılan katsayılara döndürüldü.');
    });

    // Preview Read-Only Mode & Shared Import
    document.getElementById('previewReadonlyBtn').addEventListener('click', () => {
      isPreviewReadonly = true;
      renderAll();
      closeMobileSidebar();
      showToast('Grup gözüyle salt-okunur önizleme açıldı.');
    });

    document.getElementById('exitPreviewBtn').addEventListener('click', () => {
      isPreviewReadonly = false;
      renderAll();
    });

    document.getElementById('copySharedToLocalBtn').addEventListener('click', () => {
      isSharedLinkMode = false;
      isPreviewReadonly = false;
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      saveState();
      renderAll();
      showToast('Paylaşılan veriler kendi kumbaranıza aktarıldı!');
    });

    // PNG Card Preview & Download Actions
    const previewCardBtn = document.getElementById('previewCardBtn');
    if (previewCardBtn) {
      previewCardBtn.addEventListener('click', () => {
        currentCardModalMode = 'event';
        const evt = getActiveEvent();
        const calc = calculateEvent(evt, state.families);
        renderShareCardCanvas(evt, calc);
        openModal('cardModal');
      });
    }

    const previewOverviewCardBtn = document.getElementById('previewOverviewCardBtn');
    if (previewOverviewCardBtn) {
      previewOverviewCardBtn.addEventListener('click', () => {
        currentCardModalMode = 'overview';
        const summary = calculateAllEventsSummary(state.events, state.families, state.settlementPayments);
        renderOverviewCardCanvas(summary);
        openModal('cardModal');
      });
    }

    document.getElementById('downloadPngBtn').addEventListener('click', () => {
      const canvas = document.getElementById('shareCardCanvas');
      const a = document.createElement('a');
      if (currentCardModalMode === 'overview') {
        a.download = `oculer-kumbara-genel-ozet-${todayISO()}.png`;
      } else {
        const evt = getActiveEvent();
        a.download = `oculer-kumbara-${slugify(evt.title)}.png`;
      }
      a.href = canvas.toDataURL('image/png');
      a.click();
      showToast('Görsel kart PNG olarak indirildi!');
    });

    document.getElementById('copyPngBtn').addEventListener('click', () => {
      const canvas = document.getElementById('shareCardCanvas');
      if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
        showToast('Tarayıcı görsel kopyalamayı desteklemiyor, PNG İndir butonunu kullanabilirsiniz.');
        return;
      }
      canvas.toBlob(async (blob) => {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          showToast('Görsel panoya kopyalandı! WhatsApp sohbetine yapıştırabilirsiniz.');
        } catch (_) {
          showToast('Yerel dosyada görsel kopyalama kısıtlı olabilir; PNG İndir butonunu kullanın.');
        }
      });
    });

    // Live Cloud & Admin PIN Buttons
    document.getElementById('cloudRefreshBtn').addEventListener('click', () => {
      refreshFromCloud(true);
    });

    document.getElementById('cloudSaveBtn').addEventListener('click', () => {
      saveCloudNow(true);
    });

    document.getElementById('openAdminLoginBtn').addEventListener('click', () => {
      document.getElementById('adminLoginError').classList.add('hidden');
      document.getElementById('adminPinInput').value = '';
      openModal('adminLoginModal');
      setTimeout(() => document.getElementById('adminPinInput').focus(), 40);
    });

    document.getElementById('adminLoginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pinInput = document.getElementById('adminPinInput');
      const errBox = document.getElementById('adminLoginError');
      const submitBtn = document.getElementById('adminLoginSubmitBtn');
      const remember = document.getElementById('rememberPinCheck').checked;
      const entered = pinInput.value.trim();

      if (!entered) return;
      errBox.classList.add('hidden');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Kontrol ediliyor...';

      try {
        const res = await verifyAdminPinRemote(entered);
        if (!res.ok) {
          errBox.textContent = res.error || 'Hatalı yönetici PIN kodu.';
          errBox.classList.remove('hidden');
          pinInput.select();
          return;
        }
        adminPin = entered;
        isAdminAuthenticated = true;
        storePin(entered, remember);
        closeModal('adminLoginModal');
        renderAll();
        showToast('Yönetici modu açıldı. Değişiklikleriniz buluta canlı kaydedilir.');
      } catch (_) {
        errBox.textContent = 'Sunucuya bağlanılamadı. Lütfen tekrar deneyin.';
        errBox.classList.remove('hidden');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Giriş Yap';
      }
    });

    document.getElementById('adminLogoutBtn').addEventListener('click', async () => {
      if (cloudSyncState === 'dirty') {
        await saveCloudNow(false);
      }
      isAdminAuthenticated = false;
      isPreviewReadonly = false;
      adminPin = '';
      clearStoredPin();
      renderAll();
      showToast('Yönetici oturumu kapatıldı.');
    });

    const exportCsvBtn = document.getElementById('exportCsvBtn');
    if (exportCsvBtn) {
      exportCsvBtn.addEventListener('click', () => {
        const evt = getActiveEvent();
        const calc = calculateEvent(evt, state.families);
        exportCsv(evt, calc);
      });
    }

    // Backup & Guide Modal
    document.getElementById('openBackupBtn').addEventListener('click', () => {
      openModal('backupModal');
      closeMobileSidebar();
    });

    document.getElementById('exportJsonBtn').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `oculer-kumbara-yedek-${todayISO()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('JSON yedeği indirildi.');
    });

    document.getElementById('importJsonInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || !Array.isArray(parsed.families) || !Array.isArray(parsed.events) || parsed.events.length === 0) {
            throw new Error('Geçersiz yedek formatı');
          }
          state = normalizeState(parsed);
          if (!state.events.some((ev) => ev.id === state.activeEventId)) {
            state.activeEventId = state.events[0].id;
          }
          saveState();
          renderAll();
          closeModal('backupModal');
          showToast('Yedek başarıyla yüklendi!');
        } catch (err) {
          showToast('Yedek dosyası okunamadı: ' + err.message);
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    // Close modals
    document.querySelectorAll('[data-close-modal]').forEach((el) => {
      el.addEventListener('click', () => closeModal(el.dataset.closeModal));
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        ['familiesModal', 'cardModal', 'backupModal', 'adminLoginModal', 'paymentEntryModal', 'allPaymentsModal', 'celebrationModal', 'pushSettingsModal'].forEach(closeModal);
        if (myMemberId) closeModal('memberLoginModal');
      }
    });
    // Auto Silent Cloud Sync when returning to PWA/Tab on Mobile or Desktop
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        maybeAutoRefreshCloud();
      }
    });
    window.addEventListener('focus', () => {
      maybeAutoRefreshCloud();
    });
  }

  // ---------- Init ----------
  document.documentElement.setAttribute('data-theme', 'dark');
  initFloatingGhosts();
  initGhostsPreference();
  initMyMemberPreference();
  loadState();
  syncDerivedFamilyFromMember();
  bindEvents();
  renderAll();
  triggerCardEntrance();
  if (!myMemberId && !isSharedLinkMode && window.location.protocol === 'file:') {
    hasShownInitialMemberPrompt = true;
    openMemberLoginModal(false);
  }
  refreshFromCloud(false).then((ok) => {
    if (!ok && !myMemberId && !isSharedLinkMode && !hasShownInitialMemberPrompt) {
      hasShownInitialMemberPrompt = true;
      openMemberLoginModal(false);
    }
  });
})();
