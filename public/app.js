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
  const THEME_STORAGE_KEY = 'oculer_kumbara_theme_v1';
  const GHOSTS_STORAGE_KEY = 'oculer_kumbara_ghosts_v1';

  // Runtime state
  let state = null;
  let currentView = 'overview'; // 'overview' | 'event'
  let currentCardModalMode = 'event'; // 'overview' | 'event'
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

  function formatTRY(amount, whole) {
    const n = Number(amount) || 0;
    const opts = whole
      ? { minimumFractionDigits: 0, maximumFractionDigits: 0 }
      : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
    return '₺' + n.toLocaleString('tr-TR', opts);
  }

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

  function canTogglePayments(evt) {
    if (isSharedLinkMode) return false;
    if (!isReadonly()) return true;
    return !Boolean(evt && evt.lockMemberPayments);
  }

  // ---------- Theme (Light / Dark) & Floating Ghosts Toggle ----------
  function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    try { localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light'); } catch (_) {}

    const meta = document.getElementById('themeColorMeta');
    if (meta) meta.setAttribute('content', isDark ? '#121015' : '#E05A47');

    const ico = document.getElementById('themeToggleIco');
    const lbl = document.getElementById('themeToggleLabel');
    const mob = document.getElementById('mobileThemeBtn');
    if (ico) ico.textContent = isDark ? '☀️' : '🌙';
    if (lbl) lbl.textContent = isDark ? 'Açık Tema' : 'Karanlık Tema';
    if (mob) mob.textContent = isDark ? '☀️' : '🌙';
  }

  function initTheme() {
    let saved = null;
    try { saved = localStorage.getItem(THEME_STORAGE_KEY); } catch (_) {}
    if (saved === 'dark' || saved === 'light') {
      applyTheme(saved);
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      applyTheme('dark');
    } else {
      applyTheme('light');
    }
  }

  function applyGhostsVisibility(enabled) {
    const stage = document.getElementById('ghostStage');
    const btn = document.getElementById('ghostToggleBtn');
    if (stage) stage.classList.toggle('hidden', !enabled);
    if (btn) btn.classList.toggle('muted-off', !enabled);
    try { localStorage.setItem(GHOSTS_STORAGE_KEY, enabled ? 'on' : 'off'); } catch (_) {}
  }

  function initGhostsPreference() {
    let saved = 'on';
    try { saved = localStorage.getItem(GHOSTS_STORAGE_KEY) || 'on'; } catch (_) {}
    applyGhostsVisibility(saved !== 'off');
  }

  // ---------- Brand Micro-Animations: 👻 Floating Ghosts, Count-Up, Confetti ----------
  function initFloatingGhosts() {
    const stage = document.getElementById('ghostStage');
    if (!stage) return;
    const count = 11;
    const html = [];
    for (let i = 0; i < count; i++) {
      const left = Math.round(((i + 0.5) / count) * 94 + (Math.random() * 5 - 2.5));
      const size = Math.round(22 + (i % 4) * 7);
      const dur = (15 + (i % 5) * 3.4).toFixed(1);
      const sway = (3.4 + (i % 4) * 0.9).toFixed(1);
      const delay = (-1 * (i * 2.7)).toFixed(1);
      const drift = Math.round(16 + (i % 3) * 14);
      const op = (0.14 + (i % 3) * 0.045).toFixed(2);
      html.push(
        `<span class="floating-ghost" style="left:${left}%;font-size:${size}px;--dur:${dur}s;--sway:${sway}s;--delay:${delay}s;--drift:${drift}px;--op:${op}">👻</span>`
      );
    }
    stage.innerHTML = html.join('');
  }

  function spawnGhostBurst(x, y, count = 5) {
    for (let i = 0; i < count; i++) {
      const g = document.createElement('span');
      g.className = 'burst-ghost';
      g.textContent = '👻';
      g.style.left = `${x - 12}px`;
      g.style.top = `${y - 12}px`;
      const angle = (-Math.PI / 2) + (Math.random() - 0.5) * 1.8;
      const dist = 65 + Math.random() * 75;
      g.style.setProperty('--bx', `${Math.round(Math.cos(angle) * dist)}px`);
      g.style.setProperty('--by', `${Math.round(Math.sin(angle) * dist)}px`);
      document.body.appendChild(g);
      setTimeout(() => g.remove(), 1200);
    }
  }

  function animateCurrency(elId, target, whole) {
    const el = document.getElementById(elId);
    if (!el) return;
    const nextVal = Number(target) || 0;
    const prevVal = animatedMoneyState[elId];

    if (prevVal === undefined || Math.abs(prevVal - nextVal) < 0.005) {
      animatedMoneyState[elId] = nextVal;
      el.textContent = formatTRY(nextVal, whole);
      return;
    }

    if (animatedMoneyRafs[elId]) {
      cancelAnimationFrame(animatedMoneyRafs[elId]);
    }

    const startVal = prevVal;
    const startTime = performance.now();
    const duration = 420;

    function tick(now) {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const cur = startVal + (nextVal - startVal) * eased;
      el.textContent = formatTRY(cur, whole);
      if (t < 1) {
        animatedMoneyRafs[elId] = requestAnimationFrame(tick);
      } else {
        animatedMoneyState[elId] = nextVal;
        el.textContent = formatTRY(nextVal, whole);
        delete animatedMoneyRafs[elId];
      }
    }

    animatedMoneyRafs[elId] = requestAnimationFrame(tick);
  }

  function triggerCardEntrance() {
    const container = document.getElementById('mainContainer');
    if (!container) return;
    container.classList.remove('animate-enter');
    void container.offsetWidth;
    container.classList.add('animate-enter');
  }

  let confettiAnimId = null;
  function launchConfetti() {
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

    const colors = ['#E05A47', '#F08A4B', '#FFD166', '#1B9966', '#34D399', '#7C5CFC', '#F472B6'];
    const particles = [];
    for (let i = 0; i < 95; i++) {
      const fromLeft = i % 2 === 0;
      const isGhost = i < 10;
      particles.push({
        x: fromLeft ? W * 0.15 + Math.random() * W * 0.25 : W * 0.6 + Math.random() * W * 0.25,
        y: H * 0.25 + Math.random() * 80,
        vx: (Math.random() - 0.5) * 14,
        vy: -7 - Math.random() * 11,
        g: 0.32 + Math.random() * 0.12,
        drag: 0.985,
        size: isGhost ? 22 : 7 + Math.random() * 6,
        color: colors[i % colors.length],
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.25,
        isGhost,
        alpha: 1
      });
    }

    const start = performance.now();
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
        if (elapsed > 1900) {
          p.alpha = Math.max(0, p.alpha - 0.025);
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
      if (alive > 0 && elapsed < 3600) {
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
      paidMap: {
        'fam-delicay': true,
        'fam-gokmen': true
      },
      expenseMode: 'simple',
      expenses: [],
      transferPaidMap: {},
      roundToWholeTL: false,
      createdAt: Date.now()
    });
    return {
      families,
      events: [sampleEvent],
      activeEventId: sampleEvent.id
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
          decoded.events.forEach(normalizeEvent);
          state = decoded;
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
          parsed.events.forEach(normalizeEvent);
          state = parsed;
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
      pill.textContent = '⏳ Kaydediliyor';
      pill.title = 'Buluta kaydediliyor...';
      pill.classList.add('dirty');
    } else if (cloudSyncState === 'dirty') {
      pill.textContent = '● Kaydedilmedi';
      pill.title = 'Kaydedilmemiş değişiklik var';
      pill.classList.add('dirty');
    } else if (cloudSyncState === 'error') {
      pill.textContent = '⚠️ Hata';
      pill.title = 'Kayıt hatası — tekrar deneyin';
      pill.classList.add('error');
    } else {
      const ts = formatShortTimeTR(cloudUpdatedAt);
      const fullTs = formatDateTimeTR(cloudUpdatedAt);
      pill.textContent = ts ? `✓ ${ts}` : '✓ Güncel';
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
          activeEventId: state.activeEventId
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
        showToast('☁️ Kaydedildi ve herkese canlı yayınlandı!');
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

  async function refreshFromCloud(showFeedback = false) {
    if (window.location.protocol === 'file:' || isSharedLinkMode) return false;
    try {
      const res = await fetch('/api/kumbara', { cache: 'no-store' });
      const ct = res.headers.get('content-type') || '';
      if (!res.ok || !ct.includes('application/json')) return false;
      const json = await res.json();
      if (!json || !json.ok) return false;

      isCloudMode = true;
      if (json.initialized && json.data && Array.isArray(json.data.events) && json.data.events.length > 0) {
        json.data.events.forEach(normalizeEvent);
        const keepActiveId = state?.activeEventId;
        state = json.data;
        if (keepActiveId && state.events.some((e) => e.id === keepActiveId)) {
          state.activeEventId = keepActiveId;
        } else if (!state.events.some((e) => e.id === state.activeEventId)) {
          state.activeEventId = state.events[0].id;
        }
        cloudUpdatedAt = json.data.updatedAt || null;
        cloudSyncState = 'saved';
      } else {
        cloudSyncState = 'dirty';
      }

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
      if (showFeedback) {
        showToast('🔄 Güncel veriler buluttan yenilendi!');
      }
      return true;
    } catch (_) {
      return false;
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
  function calculateAllEventsSummary(events, families) {
    const sortedEvents = [...(events || [])].sort(
      (a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0)
    );
    const whole = sortedEvents.length > 0 && sortedEvents.every((e) => Boolean(e.roundToWholeTL));

    let grandTotalSpent = 0;
    let grandPaidTotal = 0;
    let grandRemainingRaw = 0;
    let completedCount = 0;

    const famStatsMap = {};
    (families || []).forEach((f) => {
      famStatsMap[f.id] = {
        family: f,
        eventCount: 0,
        totalShare: 0,
        totalPaidOut: 0,
        remainingNet: 0
      };
    });

    let kumbaraNet = 0;
    const pendingEventsByParty = {};

    function notePending(partyId, evtTitle) {
      if (!pendingEventsByParty[partyId]) pendingEventsByParty[partyId] = new Set();
      pendingEventsByParty[partyId].add(evtTitle || 'Doğum Günü');
    }

    const eventItems = sortedEvents.map((evt) => {
      const calc = calculateEvent(evt, families);
      grandTotalSpent += calc.giftAmount;
      grandPaidTotal += calc.paidTotal;
      grandRemainingRaw += calc.remainingTotal;
      if (calc.isComplete) completedCount += 1;

      calc.rows.forEach((row) => {
        const fId = row.family.id;
        if (!famStatsMap[fId]) {
          famStatsMap[fId] = {
            family: row.family,
            eventCount: 0,
            totalShare: 0,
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
          st.totalPaidOut += row.paidOutOfPocket;
        } else if (row.isPaid && !row.isZero) {
          st.totalPaidOut += row.amount;
        }
      });

      if (calc.hasSettlement) {
        calc.transfers.forEach((t) => {
          if (t.isPaid) {
            if (famStatsMap[t.fromId]) famStatsMap[t.fromId].totalPaidOut += t.amount;
            if (t.toId !== '__kumbara__' && famStatsMap[t.toId]) {
              famStatsMap[t.toId].totalPaidOut -= t.amount;
            }
            return;
          }
          if (famStatsMap[t.fromId]) {
            famStatsMap[t.fromId].remainingNet -= t.amount;
            notePending(t.fromId, evt.title);
          }
          if (t.toId === '__kumbara__') {
            kumbaraNet += t.amount;
            notePending('__kumbara__', evt.title);
          } else if (famStatsMap[t.toId]) {
            famStatsMap[t.toId].remainingNet += t.amount;
            notePending(t.toId, evt.title);
          }
        });
      } else {
        calc.rows.forEach((row) => {
          if (!row.isZero && !row.isPaid && row.amount > 0.004) {
            if (famStatsMap[row.family.id]) {
              famStatsMap[row.family.id].remainingNet -= row.amount;
              notePending(row.family.id, evt.title);
            }
            kumbaraNet += row.amount;
            notePending('__kumbara__', evt.title);
          }
        });
      }

      return { evt, calc };
    });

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
        const fromEvents = pendingEventsByParty[debtors[i].id] || new Set();
        const toEvents = pendingEventsByParty[creditors[j].id] || new Set();
        const sharedEvents = [...fromEvents].filter((name) => toEvents.has(name));
        const sourceNames = sharedEvents.length > 0 ? sharedEvents : [...fromEvents];
        transfers.push({
          fromId: debtors[i].id,
          fromName: debtors[i].name,
          fromColor: debtors[i].color,
          toId: creditors[j].id,
          toName: creditors[j].name,
          toColor: creditors[j].color,
          amount: roundedAmt,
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

    const denom = roundMoney(grandPaidTotal + grandRemainingRaw, whole);
    const percent =
      denom > 0
        ? Math.min(100, Math.round((grandPaidTotal / denom) * 100))
        : sortedEvents.length > 0 && completedCount === sortedEvents.length && grandTotalSpent > 0
        ? 100
        : 0;

    return {
      eventCount: sortedEvents.length,
      completedCount,
      grandTotalSpent,
      grandPaidTotal,
      netRemainingTotal,
      percent,
      whole,
      familyRows,
      transfers,
      eventItems,
      isAllComplete: sortedEvents.length > 0 && transfers.length === 0 && grandTotalSpent > 0
    };
  }

  // ---------- Rendering ----------
  function renderAll(opts = {}) {
    applyReadonlyChrome();
    const summary = calculateAllEventsSummary(state.events, state.families);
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

  function renderOverview(summary) {
    const statusPill = document.getElementById('overviewStatusPill');
    if (statusPill) {
      if (summary.isAllComplete) {
        statusPill.textContent = '✓ Tüm Hesaplar Kapandı';
        statusPill.classList.add('complete');
      } else {
        statusPill.textContent = '📊 Genel Mahsup · Tüm Doğum Günleri';
        statusPill.classList.remove('complete');
      }
    }

    const countMeta = document.getElementById('overviewCountMeta');
    if (countMeta) {
      countMeta.textContent = `${summary.eventCount} doğum günü`;
    }

    // Net Settlement List (Kim Kime Ne Kadar Borçlu?)
    const settlementList = document.getElementById('overviewSettlementList');
    const settlementSub = document.getElementById('overviewSettlementSub');
    if (settlementSub) {
      settlementSub.textContent =
        summary.eventCount > 1
          ? `${summary.eventCount} doğum günündeki ödenmemiş hesaplar karşılıklı mahsuplaştırıldı`
          : 'Tüm doğum günlerindeki güncel kalan net borç ve alacak tablosu';
    }
    if (settlementList) {
      if (summary.transfers.length === 0) {
        settlementList.innerHTML =
          summary.grandTotalSpent > 0
            ? `<div class="empty-box">🎉 Harika! Tüm doğum günlerinde herkesin hesabı kapandı, kimsenin kimseye borcu yok.</div>`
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
            return `
              <div class="transfer-row">
                <div class="transfer-flow-wrap">
                  <div class="transfer-flow">
                    <span class="transfer-party">
                      <span class="party-dot" style="background:${escapeHtml(t.fromColor)}"></span>
                      ${escapeHtml(t.fromName)}
                    </span>
                    <span class="transfer-arrow">➔</span>
                    <span class="transfer-party">
                      <span class="party-dot" style="background:${escapeHtml(t.toColor)}"></span>
                      ${escapeHtml(t.toName)}
                    </span>
                  </div>
                  ${srcLabel ? `<div class="transfer-sub-meta">🎂 ${escapeHtml(srcLabel)}</div>` : ''}
                </div>
                <div class="transfer-right">
                  <strong class="transfer-amount">${escapeHtml(formatTRY(t.amount, summary.whole))}</strong>
                </div>
              </div>
            `;
          })
          .join('');
      }
    }

    // KPI Cards
    animateCurrency('ovKpiTotal', summary.grandTotalSpent, summary.whole);
    const ovEventsSub = document.getElementById('ovKpiEventsSub');
    if (ovEventsSub) ovEventsSub.textContent = `${summary.eventCount} doğum günü toplamı`;

    animateCurrency('ovKpiPaid', summary.grandPaidTotal, summary.whole);
    const ovCompSub = document.getElementById('ovKpiCompletedSub');
    if (ovCompSub) ovCompSub.textContent = `${summary.completedCount} / ${summary.eventCount} etkinlik tamam`;

    animateCurrency('ovKpiRemaining', summary.netRemainingTotal, summary.whole);
    const ovTrSub = document.getElementById('ovKpiTransfersSub');
    if (ovTrSub) {
      ovTrSub.textContent =
        summary.transfers.length === 0
          ? 'Tüm hesaplar kapandı!'
          : `${summary.transfers.length} net transfer bekliyor`;
    }

    const ovPct = document.getElementById('ovKpiPercent');
    if (ovPct) ovPct.textContent = `%${summary.percent}`;
    const ovStatusSub = document.getElementById('ovKpiStatusSub');
    if (ovStatusSub) {
      ovStatusSub.textContent = summary.isAllComplete ? 'Tamamlandı 🎉' : 'Genel tahsilat oranı';
    }

    const ovProgPct = document.getElementById('ovProgressPercent');
    const ovProgFill = document.getElementById('ovProgressFill');
    if (ovProgPct) ovProgPct.textContent = `%${summary.percent}`;
    if (ovProgFill) ovProgFill.style.width = `${summary.percent}%`;

    // Family Cumulative Balances
    const famList = document.getElementById('overviewFamiliesList');
    if (famList) {
      if (summary.familyRows.length === 0) {
        famList.innerHTML = `<div class="empty-box">Henüz aktif aile verisi bulunmuyor.</div>`;
      } else {
        famList.innerHTML = summary.familyRows
          .map((row) => {
            const fam = row.family;
            let statusHtml = `<span class="net-pill settled">✓ Denk</span>`;
            let isSettledOrCred = true;
            if (row.remainingNet > 0.004) {
              statusHtml = `<span class="net-pill creditor">+${escapeHtml(formatTRY(row.remainingNet, summary.whole))} Alacaklı</span>`;
            } else if (row.remainingNet < -0.004) {
              statusHtml = `<span class="net-pill debtor">${escapeHtml(formatTRY(-row.remainingNet, summary.whole))} Borçlu</span>`;
              isSettledOrCred = false;
            }
            const extraBadge = fam.isCore ? '' : `<span class="chip-tag extra">Ekstra</span>`;
            return `
              <div class="payment-row ${isSettledOrCred ? 'is-paid' : ''}">
                <div class="family-cell">
                  <div class="family-color-bar" style="background: ${escapeHtml(fam.color || '#E05A47')}"></div>
                  <div>
                    <div class="family-title-line">
                      <span class="family-name">${escapeHtml(fam.name)}</span>
                      ${extraBadge}
                    </div>
                    <div class="amount-sub-line">${row.eventCount} doğum gününde yer aldı</div>
                  </div>
                </div>
                <div class="weight-cell">
                  <span class="cell-label-mobile">Ödediği</span>
                  <span class="weight-badge">Ödenen: ${escapeHtml(formatTRY(row.totalPaidOut, summary.whole))}</span>
                </div>
                <div class="amount-cell">
                  <span class="cell-label-mobile">Toplam Pay</span>
                  <div class="amount-value">${escapeHtml(formatTRY(row.totalShare, summary.whole))}</div>
                  <div class="amount-sub-line">Toplam düşen pay</div>
                </div>
                <div class="status-cell">
                  ${statusHtml}
                </div>
              </div>
            `;
          })
          .join('');
      }
    }

    // Clickable Events Grid
    const evList = document.getElementById('overviewEventsList');
    if (evList) {
      evList.innerHTML = summary.eventItems
        .map(({ evt, calc }) => {
          const badge = calc.isComplete
            ? `<span class="mini-status done">✓ Tamam</span>`
            : `<span class="mini-status pending">${calc.paidFamilyCount}/${calc.payableFamilyCount}</span>`;
          return `
            <button class="overview-event-card ${calc.isComplete ? 'is-complete' : ''}" type="button" data-open-event="${escapeHtml(evt.id)}">
              <div class="ov-ev-top">
                <div>
                  <div class="ov-ev-title">${escapeHtml(evt.title || 'İsimsiz Doğum Günü')}</div>
                  <div class="ov-ev-date">${escapeHtml(formatDateTR(evt.date))}</div>
                </div>
                ${badge}
              </div>
              <div class="ov-ev-bottom">
                <span class="ov-ev-amount">${escapeHtml(formatTRY(calc.giftAmount, calc.whole))}</span>
                <span class="ov-ev-link">Detaya Git →</span>
              </div>
            </button>
          `;
        })
        .join('');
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
        bannerText.textContent = '🔓 Yönetici';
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
        ovStatus.textContent = '✓ Tamam';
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

    const sorted = [...state.events].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));

    listEl.innerHTML = sorted
      .map((evt) => {
        const calc = calculateEvent(evt, state.families);
        const active = currentView === 'event' && evt.id === state.activeEventId ? 'active' : '';
        const statusHtml = calc.isComplete
          ? `<span class="mini-status done">✓ Tamam</span>`
          : `<span class="mini-status pending">${calc.paidFamilyCount}/${calc.payableFamilyCount}</span>`;

        return `
          <button class="event-item ${active}" type="button" data-select-event="${escapeHtml(evt.id)}">
            <div class="event-item-top">
              <span class="event-item-title">${escapeHtml(evt.title || 'İsimsiz Doğum Günü')}</span>
              ${statusHtml}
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
    if (calc.isComplete) {
      statusPill.textContent = '✓ Tahsilat Tamamlandı';
      statusPill.classList.add('complete');
    } else {
      statusPill.textContent = calc.hasSettlement ? '🧾 Çoklu Harcama & Mahsup' : '🎂 Aktif Kumbara';
      statusPill.classList.remove('complete');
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
        ? `🎂 ${calc.excludedMemberName} (katsayısı hariç)`
        : '🎂 Gruptan biri'
      : `🎂 ${evt.externalName || 'Grup dışından'} (herkes dahil)`;

    const metaPills = [`<span class="meta-pill">${escapeHtml(celebrantLabel)}</span>`];
    if (evt.giftName) {
      metaPills.push(`<span class="meta-pill">🎁 ${escapeHtml(evt.giftName)}</span>`);
    }
    if (evt.iban) {
      metaPills.push(`<span class="meta-pill">🏦 ${escapeHtml(evt.iban)}</span>`);
    }
    metaBar.innerHTML = metaPills.join('');

    // KPI Cards
    const kpiCards = document.querySelectorAll('.kpi-card .kpi-label');
    if (kpiCards.length >= 3) {
      kpiCards[0].textContent = calc.isDetailed ? 'Toplam Harcama' : 'Toplam Hediye';
      kpiCards[1].textContent = calc.hasSettlement ? 'Ödenen Transferler' : 'Ödenen Toplam';
      kpiCards[2].textContent = calc.hasSettlement ? 'Kalan Mahsup' : 'Kalan Ödenecek';
    }

    animateCurrency('kpiTotal', calc.giftAmount, calc.whole);
    document.getElementById('kpiUnitMeta').textContent = `1 katsayı = ${formatTRY(calc.unitCost, false)}`;
    animateCurrency('kpiPaid', calc.paidTotal, calc.whole);
    document.getElementById('kpiPaidCount').textContent = calc.hasSettlement
      ? `${calc.paidFamilyCount} / ${calc.payableFamilyCount} transfer ödendi`
      : `${calc.paidFamilyCount} / ${calc.payableFamilyCount} aile ödedi`;
    animateCurrency('kpiRemaining', calc.remainingTotal, calc.whole);
    document.getElementById('kpiRemainingCount').textContent =
      calc.remainingFamilyCount === 0 && calc.giftAmount > 0
        ? 'Tüm hesaplar kapandı!'
        : calc.hasSettlement
        ? `${calc.remainingFamilyCount} transfer bekliyor`
        : `${calc.remainingFamilyCount} aile bekliyor`;
    document.getElementById('kpiWeight').textContent = formatWeight(calc.totalWeight);
    document.getElementById('kpiExcludedInfo').textContent =
      isGroup && calc.excludedMemberName
        ? `${calc.excludedMemberName} hariç tutuldu`
        : 'Tüm aktif kişiler dahil';

    // Progress Bar & %100 Confetti Celebration (fires only on transition from incomplete -> complete)
    document.getElementById('progressPercent').textContent = `%${calc.percent}`;
    document.getElementById('progressFill').style.width = `${calc.percent}%`;

    const prevComplete = lastCompleteByEvent[evt.id];
    if (prevComplete === false && calc.isComplete && calc.giftAmount > 0) {
      launchConfetti();
      showToast('🎉 Harika! Tüm ödemeler %100 tamamlandı! 👻', 3600);
    }
    lastCompleteByEvent[evt.id] = calc.isComplete;

    // Expenses Card
    renderExpensesCard(evt, calc, ro, opts);

    // Family Toggles Grid
    renderFamilyToggles(evt);

    // Rounding toggle, Lock toggle & Bulk buttons
    document.getElementById('roundToggle').checked = Boolean(evt.roundToWholeTL);
    const lockToggle = document.getElementById('lockMemberPayToggle');
    if (lockToggle) lockToggle.checked = Boolean(evt.lockMemberPayments);
    document.getElementById('markAllPaidBtn').classList.toggle('hidden', calc.hasSettlement);
    document.getElementById('markAllUnpaidBtn').classList.toggle('hidden', calc.hasSettlement);
    document.getElementById('paymentsSubtitle').textContent = calc.hasSettlement
      ? 'Her ailenin katsayı payı, peşin ödediği tutar ve net alacak/borç durumu'
      : canTogglePayments(evt) && ro
      ? 'Ödemenizi yaptıysanız kendi ailenizin durum butonuna tıklayıp işaretleyebilirsiniz'
      : 'Her ailenin aktif katsayı oranına göre ödeyeceği tutar ve ödeme durumu';

    // Payments List
    renderPaymentsList(evt, calc);

    // Footer Grand Totals
    document.getElementById('footerWeightSummary').textContent = calc.hasSettlement
      ? `Toplam ${formatWeight(calc.totalWeight)} katsayı · ${calc.transfers.length} mahsup transferi`
      : `Toplam ${formatWeight(calc.totalWeight)} aktif katsayı · ${calc.rows.length} aile`;
    animateCurrency('footerPaidTotal', calc.paidTotal, calc.whole);
    animateCurrency('footerRemainingTotal', calc.remainingTotal, calc.whole);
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
            <span>⚠️ Bu kalemde ${escapeHtml(formatTRY(diff, false))} tutarın ödeyeni henüz atanmadı (Ortak Kumbara'ya yazılır).</span>
            <button class="btn btn-xs btn-outline" type="button" data-split-equal="${escapeHtml(item.id)}">Eşit Bölüştür</button>
          </div>`;
      }
      return `
        <div class="expense-balance-warn error">
          <span>⚠️ Ödeyen toplamı kalem tutarından ${escapeHtml(formatTRY(Math.abs(diff), false))} fazla!</span>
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
                  <div class="expense-readonly-title">🧾 ${escapeHtml(item.title)}</div>
                  <div class="expense-readonly-payers">${escapeHtml(payerText)}</div>
                </div>
                <div class="expense-readonly-amount">${escapeHtml(formatTRY(item.amount, calc.whole))}</div>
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
              return `<span class="member-pill celebrant">🎂 ${escapeHtml(m.name)} (${formatWeight(m.weight)} · hariç)</span>`;
            }
            return `<span class="member-pill">${escapeHtml(m.name)} <span class="w-num">(${formatWeight(m.weight)})</span></span>`;
          })
          .join('');

        let statusHtml = '';
        let amountSubHtml = '';
        let rowPaidStyle = false;

        if (calc.hasSettlement) {
          amountSubHtml = `<div class="amount-sub-line">Peşin: ${escapeHtml(formatTRY(row.paidOutOfPocket, calc.whole))}</div>`;
          if (row.netBalance > 0.004) {
            statusHtml = `<span class="net-pill creditor">+${escapeHtml(formatTRY(row.netBalance, calc.whole))} Alacaklı</span>`;
            rowPaidStyle = true;
          } else if (row.netBalance < -0.004) {
            statusHtml = `<span class="net-pill debtor">${escapeHtml(formatTRY(-row.netBalance, calc.whole))} Ödeyecek</span>`;
          } else {
            statusHtml = `<span class="net-pill settled">✓ Denk</span>`;
            rowPaidStyle = true;
          }
        } else {
          rowPaidStyle = row.isPaid && !row.isZero;
          const allowPayBtn = canTogglePayments(evt);
          if (row.isZero) {
            statusHtml = `<span class="pay-status-static paid">🎂 Hariç</span>`;
          } else if (!allowPayBtn) {
            statusHtml = row.isPaid
              ? `<span class="pay-status-static paid">✓ Ödendi</span>`
              : `<span class="pay-status-static unpaid">⏳ Ödemedi</span>`;
          } else {
            statusHtml = row.isPaid
              ? `<button class="pay-toggle-btn paid" type="button" data-toggle-paid="${escapeHtml(fam.id)}">✓ Ödendi</button>`
              : `<button class="pay-toggle-btn unpaid" type="button" data-toggle-paid="${escapeHtml(fam.id)}">⏳ Ödemedi</button>`;
          }
        }

        const extraBadge = fam.isCore ? '' : `<span class="chip-tag extra">Ekstra</span>`;
        const flashClass = lastFlashKey === `family:${fam.id}` ? 'just-paid' : '';

        return `
          <div class="payment-row ${rowPaidStyle ? 'is-paid' : ''} ${row.isZero ? 'is-zero' : ''} ${flashClass}">
            <div class="family-cell">
              <div class="family-color-bar" style="background: ${escapeHtml(fam.color || '#E05A47')}"></div>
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
              <span class="weight-badge">${formatWeight(row.activeWeight)} katsayı</span>
            </div>

            <div class="amount-cell">
              <span class="cell-label-mobile">${calc.hasSettlement ? 'Düşen Pay' : 'Ödenecek'}</span>
              <div class="amount-value">${escapeHtml(formatTRY(row.amount, calc.whole))}</div>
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
      listEl.innerHTML = `<div class="empty-box">🎉 Herkes tam kendi payı kadar harcama yapmış, kimsenin kimseye ödeme yapmasına gerek yok!</div>`;
      return;
    }

    const allowPayBtn = canTogglePayments(evt);
    listEl.innerHTML = calc.transfers
      .map((t) => {
        const statusBtn = !allowPayBtn
          ? t.isPaid
            ? `<span class="pay-status-static paid">✓ Ödendi</span>`
            : `<span class="pay-status-static unpaid">⏳ Ödemedi</span>`
          : t.isPaid
          ? `<button class="pay-toggle-btn paid" type="button" data-toggle-transfer="${escapeHtml(t.key)}">✓ Ödendi</button>`
          : `<button class="pay-toggle-btn unpaid" type="button" data-toggle-transfer="${escapeHtml(t.key)}">⏳ Ödemedi</button>`;

        const flashClass = lastFlashKey === `transfer:${t.key}` ? 'just-paid' : '';

        return `
          <div class="transfer-row ${t.isPaid ? 'is-paid' : ''} ${flashClass}">
            <div class="transfer-flow">
              <span class="transfer-party">
                <span class="party-dot" style="background:${escapeHtml(t.fromColor)}"></span>
                ${escapeHtml(t.fromName)}
              </span>
              <span class="transfer-arrow">➔</span>
              <span class="transfer-party">
                <span class="party-dot" style="background:${escapeHtml(t.toColor)}"></span>
                ${escapeHtml(t.toName)}
              </span>
            </div>
            <div class="transfer-right">
              <strong class="transfer-amount">${escapeHtml(formatTRY(t.amount, calc.whole))}</strong>
              ${statusBtn}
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
        const membersText = fam.members.map((m) => `${m.name} (${formatWeight(m.weight)})`).join(' · ');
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
      fam.members.forEach((m) => appendMemberEditorRow(m.name, m.weight, m.id));
    } else {
      titleEl.textContent = 'Yeni Ekstra Aile Ekle';
      nameEl.value = '';
      typeEl.value = 'extra';
      const palette = ['#7C5CFC', '#0EA5A4', '#D9468F', '#3B82F6', '#D97706', '#059669'];
      colorEl.value = palette[state.families.length % palette.length];
      appendMemberEditorRow('', 1, '');
    }

    box.classList.remove('hidden');
    nameEl.focus();
  }

  function appendMemberEditorRow(name = '', weight = 1, id = '') {
    const container = document.getElementById('memberRowsContainer');
    const row = document.createElement('div');
    row.className = 'member-edit-row';
    row.dataset.memberId = id;
    row.innerHTML = `
      <input type="text" class="member-name-input" placeholder="Kişi adı (örn: Ahmet)" value="${escapeHtml(name)}" />
      <input type="number" class="member-weight-input" step="0.05" min="0" placeholder="Katsayı" value="${escapeHtml(weight)}" />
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
      if (!mName) continue;
      if (isNaN(mWeight) || mWeight < 0) {
        showToast(`${mName} için geçerli bir katsayı girin.`);
        return;
      }
      members.push({
        id: r.dataset.memberId || uid('m'),
        name: mName,
        weight: mWeight
      });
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
    const progressH = 92;
    const expSectionH = calc.isDetailed && calc.expenseSummaries.length > 0 ? 64 + calc.expenseSummaries.length * 46 + 24 : 0;
    const listH = Math.max(1, calc.rows.length) * (rowHeight + rowGap);
    const transferSectionH = calc.hasSettlement ? 70 + Math.max(1, calc.transfers.length) * 86 + 22 : 0;
    const footerH = evt.iban && evt.iban.trim() ? 275 : 200;
    const H = headerH + progressH + expSectionH + listH + transferSectionH + footerH + 64;

    canvas.width = W;
    canvas.height = H;

    // Background warm cream
    ctx.fillStyle = '#FAF6F0';
    ctx.fillRect(0, 0, W, H);

    // Decorative accents
    ctx.save();
    ctx.fillStyle = 'rgba(224, 90, 71, 0.08)';
    ctx.beginPath();
    ctx.arc(W - 80, 90, 210, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(229, 152, 43, 0.09)';
    ctx.beginPath();
    ctx.arc(90, H - 90, 180, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Header Banner Card
    const grad = ctx.createLinearGradient(padX, 46, padX + cardW, 310);
    grad.addColorStop(0, '#E05A47');
    grad.addColorStop(1, '#EC8B44');
    drawRoundRect(ctx, padX, 46, cardW, 272, 34);
    ctx.fillStyle = grad;
    ctx.fill();

    // Brand Pill
    drawRoundRect(ctx, padX + 36, 78, 280, 44, 22);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('👻  ÖCÜLER KUMBARA', padX + 58, 107);

    // Date top right
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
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

    ctx.fillStyle = 'rgba(255, 253, 249, 0.94)';
    ctx.font = '600 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`${giftText}${formatTRYPlain(calc.giftAmount, calc.whole)}`, padX + 36, 242);

    ctx.fillStyle = 'rgba(255, 253, 249, 0.84)';
    ctx.font = '500 21px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`🎂 ${ruleText}`, padX + 36, 282);

    // Progress Section
    let y = 346;
    drawRoundRect(ctx, padX, y, cardW, 72, 20);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#EAE0D2';
    ctx.lineWidth = 2;
    ctx.stroke();

    const progLabel = calc.hasSettlement
      ? `Mahsup Durumu (${calc.paidFamilyCount}/${calc.payableFamilyCount} transfer ödendi)`
      : `Tahsilat Durumu (${calc.paidFamilyCount}/${calc.payableFamilyCount} aile ödedi)`;
    ctx.fillStyle = '#5C534E';
    ctx.font = '700 21px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(progLabel, padX + 26, y + 32);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#1B9966';
    ctx.font = '800 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`%${calc.percent}`, padX + cardW - 26, y + 32);
    ctx.textAlign = 'left';

    const barX = padX + 26;
    const barY = y + 46;
    const barW = cardW - 52;
    drawRoundRect(ctx, barX, barY, barW, 13, 7);
    ctx.fillStyle = '#F0E8DD';
    ctx.fill();
    if (calc.percent > 0) {
      drawRoundRect(ctx, barX, barY, Math.max(18, (barW * calc.percent) / 100), 13, 7);
      ctx.fillStyle = '#1B9966';
      ctx.fill();
    }
    y += 96;

    // Expense Items Summary Box (when Detailed)
    if (calc.isDetailed && calc.expenseSummaries.length > 0) {
      const boxH = 54 + calc.expenseSummaries.length * 46;
      drawRoundRect(ctx, padX, y, cardW, boxH, 22);
      ctx.fillStyle = '#FFF9F0';
      ctx.fill();
      ctx.strokeStyle = '#EED7BA';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#8C5308';
      ctx.font = '800 20px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('🧾 HARCAMA KALEMLERİ', padX + 26, y + 36);

      let ey = y + 74;
      calc.expenseSummaries.forEach((item) => {
        const pTxt = item.payers.length > 0
          ? item.payers.map((p) => `${p.familyName} ${formatTRY(p.amount, calc.whole)}`).join(' + ')
          : 'Ortak Kumbara';
        ctx.fillStyle = '#231F20';
        ctx.font = '700 21px "Plus Jakarta Sans", sans-serif';
        const leftTxt = `• ${item.title} (${pTxt})`;
        ctx.fillText(leftTxt.length > 52 ? leftTxt.slice(0, 51) + '…' : leftTxt, padX + 26, ey);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#C84432';
        ctx.font = '800 22px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(formatTRY(item.amount, calc.whole), padX + cardW - 26, ey);
        ctx.textAlign = 'left';
        ey += 46;
      });
      y += boxH + 22;
    }

    // Family Rows
    calc.rows.forEach((row) => {
      const isGreenCard = calc.hasSettlement ? row.netBalance >= -0.004 : row.isPaid && !row.isZero;
      drawRoundRect(ctx, padX, y, cardW, rowHeight, 24);
      ctx.fillStyle = isGreenCard ? '#F3FBF7' : '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = isGreenCard ? '#BFE7D0' : '#EAE0D2';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Left color strip
      drawRoundRect(ctx, padX + 18, y + 22, 10, rowHeight - 44, 5);
      ctx.fillStyle = row.family.color || '#E05A47';
      ctx.fill();

      // Family name + weight pill
      ctx.fillStyle = '#231F20';
      ctx.font = '800 30px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(row.family.name, padX + 46, y + 54);

      const famNameWidth = ctx.measureText(row.family.name).width;
      const wLabel = `${formatWeight(row.activeWeight)} katsayı`;
      ctx.font = '700 19px "Plus Jakarta Sans", sans-serif';
      const wPillW = ctx.measureText(wLabel).width + 26;
      drawRoundRect(ctx, padX + 58 + famNameWidth, y + 28, wPillW, 34, 17);
      ctx.fillStyle = '#F3ECE2';
      ctx.fill();
      ctx.fillStyle = '#5C534E';
      ctx.fillText(wLabel, padX + 71 + famNameWidth, y + 51);

      // Second line: members or pay/paid breakdown
      const subStr = calc.hasSettlement
        ? `Pay: ${formatTRY(row.amount, calc.whole)}   •   Peşin Ödediği: ${formatTRY(row.paidOutOfPocket, calc.whole)}`
        : row.members
            .map((m) => (m.isCelebrant ? `🎂 ${m.name} (hariç)` : `${m.name} (${formatWeight(m.weight)})`))
            .join('  •  ');
      ctx.fillStyle = '#736860';
      ctx.font = '600 20px "Plus Jakarta Sans", sans-serif';
      const trimmedSub = subStr.length > 52 ? subStr.slice(0, 51) + '…' : subStr;
      ctx.fillText(trimmedSub, padX + 46, y + 96);

      // Right side amount + status
      ctx.textAlign = 'right';
      ctx.fillStyle = '#231F20';
      ctx.font = '800 32px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(formatTRY(row.amount, calc.whole), padX + cardW - 28, y + 54);

      let pillBg = '#FEF6E8';
      let pillInk = '#9A5F0E';
      let pillTxt = '⏳ Ödemedi';

      if (calc.hasSettlement) {
        if (row.netBalance > 0.004) {
          pillBg = '#DCF4E7';
          pillInk = '#147A50';
          pillTxt = `+${formatTRY(row.netBalance, calc.whole)} Alacaklı`;
        } else if (row.netBalance < -0.004) {
          pillBg = '#FDECEB';
          pillInk = '#C84432';
          pillTxt = `${formatTRY(-row.netBalance, calc.whole)} Ödeyecek`;
        } else {
          pillBg = '#F3ECE2';
          pillInk = '#5C534E';
          pillTxt = '✓ Denk';
        }
      } else if (row.isZero) {
        pillBg = '#EFEAFE';
        pillInk = '#5B43D6';
        pillTxt = '🎂 Hariç';
      } else if (row.isPaid) {
        pillBg = '#DCF4E7';
        pillInk = '#147A50';
        pillTxt = '✓ Ödendi';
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

    // Settlement Transfers Section (Kim Kime Ne Kadar Ödeyecek?)
    if (calc.hasSettlement) {
      y += 12;
      ctx.fillStyle = '#231F20';
      ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('💸 KİM KİME NE KADAR ÖDEYECEK?', padX + 6, y + 32);
      y += 52;

      if (calc.transfers.length === 0) {
        drawRoundRect(ctx, padX, y, cardW, 70, 20);
        ctx.fillStyle = '#EAF8F1';
        ctx.fill();
        ctx.fillStyle = '#147A50';
        ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
        ctx.fillText('🎉 Herkes payını karşılamış, ek transfer gerekmiyor.', padX + 28, y + 43);
        y += 86;
      } else {
        calc.transfers.forEach((t) => {
          drawRoundRect(ctx, padX, y, cardW, 72, 20);
          ctx.fillStyle = t.isPaid ? '#EAF8F1' : '#FFFFFF';
          ctx.fill();
          ctx.strokeStyle = t.isPaid ? '#A7E0C1' : '#E2D4C3';
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.fillStyle = '#231F20';
          ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
          ctx.fillText(`${t.fromName}  ➔  ${t.toName}`, padX + 26, y + 44);

          const stTxt = t.isPaid ? '✓ Ödendi' : '⏳ Ödemedi';
          ctx.font = '700 19px "Plus Jakarta Sans", sans-serif';
          const stW = ctx.measureText(stTxt).width + 28;
          drawRoundRect(ctx, padX + cardW - 22 - stW, y + 18, stW, 36, 18);
          ctx.fillStyle = t.isPaid ? '#1B9966' : '#FEF6E8';
          ctx.fill();
          ctx.fillStyle = t.isPaid ? '#FFFFFF' : '#9A5F0E';
          ctx.textAlign = 'center';
          ctx.fillText(stTxt, padX + cardW - 22 - stW / 2, y + 43);

          ctx.textAlign = 'right';
          ctx.fillStyle = '#C84432';
          ctx.font = '800 28px "Plus Jakarta Sans", sans-serif';
          ctx.fillText(formatTRY(t.amount, calc.whole), padX + cardW - 38 - stW, y + 45);
          ctx.textAlign = 'left';

          y += 84;
        });
      }
      y += 10;
    }

    // Footer Dark Summary Box
    y += 10;
    const darkBoxH = evt.iban && evt.iban.trim() ? 225 : 154;
    drawRoundRect(ctx, padX, y, cardW, darkBoxH, 28);
    ctx.fillStyle = '#231F20';
    ctx.fill();

    const colW = cardW / 3;
    const stats = [
      { label: calc.hasSettlement ? 'ÖDENEN MAHSUP' : 'ÖDENEN TOPLAM', val: formatTRY(calc.paidTotal, calc.whole), color: '#5CE0A8' },
      { label: calc.hasSettlement ? 'KALAN MAHSUP' : 'KALAN ÖDENECEK', val: formatTRY(calc.remainingTotal, calc.whole), color: '#FF8B7A' },
      { label: calc.hasSettlement ? 'TOPLAM HARCAMA' : 'GENEL TOPLAM', val: formatTRY(calc.giftAmount, calc.whole), color: '#FFFDF9' }
    ];

    stats.forEach((s, idx) => {
      const cx = padX + colW * idx + colW / 2;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#B8ACA3';
      ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(s.label, cx, y + 54);
      ctx.fillStyle = s.color;
      ctx.font = '800 36px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(s.val, cx, y + 106);
    });

    if (evt.iban && evt.iban.trim()) {
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(padX + 34, y + 142);
      ctx.lineTo(padX + cardW - 34, y + 142);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFD166';
      ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(`🏦  ${evt.iban.trim()}`, padX + cardW / 2, y + 190);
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

    // Background warm cream
    ctx.fillStyle = '#FAF6F0';
    ctx.fillRect(0, 0, W, H);

    // Decorative circles
    ctx.save();
    ctx.fillStyle = 'rgba(224, 90, 71, 0.08)';
    ctx.beginPath();
    ctx.arc(W - 80, 90, 210, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(229, 152, 43, 0.09)';
    ctx.beginPath();
    ctx.arc(90, H - 90, 180, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Header Banner
    const grad = ctx.createLinearGradient(padX, 46, padX + cardW, 295);
    grad.addColorStop(0, '#E05A47');
    grad.addColorStop(1, '#EC8B44');
    drawRoundRect(ctx, padX, 46, cardW, 258, 34);
    ctx.fillStyle = grad;
    ctx.fill();

    // Brand pill
    drawRoundRect(ctx, padX + 36, 76, 280, 44, 22);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('👻  ÖCÜLER KUMBARA', padX + 58, 105);

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(formatDateTR(todayISO()), padX + cardW - 36, 106);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 48px "Fraunces", Georgia, serif';
    ctx.fillText('Genel Hesap Özeti', padX + 36, 188);

    ctx.fillStyle = 'rgba(255, 253, 249, 0.94)';
    ctx.font = '600 23px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      `🎂 ${summary.eventCount} Doğum Günü Toplamı: ${formatTRYPlain(summary.grandTotalSpent, summary.whole)}`,
      padX + 36,
      238
    );

    ctx.fillStyle = 'rgba(255, 253, 249, 0.84)';
    ctx.font = '500 20px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      `✓ ${summary.completedCount}/${summary.eventCount} etkinlik tamamlandı  •  Güncel net mahsup`,
      padX + 36,
      275
    );

    // Progress Box
    let y = 332;
    drawRoundRect(ctx, padX, y, cardW, 72, 20);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#EAE0D2';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#5C534E';
    ctx.font = '700 21px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Genel Tahsilat Durumu', padX + 26, y + 32);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#1B9966';
    ctx.font = '800 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`%${summary.percent}`, padX + cardW - 26, y + 32);
    ctx.textAlign = 'left';

    const barX = padX + 26;
    const barY = y + 46;
    const barW = cardW - 52;
    drawRoundRect(ctx, barX, barY, barW, 13, 7);
    ctx.fillStyle = '#F0E8DD';
    ctx.fill();
    if (summary.percent > 0) {
      drawRoundRect(ctx, barX, barY, Math.max(18, (barW * summary.percent) / 100), 13, 7);
      ctx.fillStyle = '#1B9966';
      ctx.fill();
    }
    y += 96;

    // Net Settlement Transfers (Kim Kime Ne Kadar Borçlu?)
    ctx.fillStyle = '#231F20';
    ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('💸 KİM KİME NE KADAR BORÇLU?', padX + 6, y + 32);
    y += 52;

    if (summary.transfers.length === 0) {
      drawRoundRect(ctx, padX, y, cardW, 72, 20);
      ctx.fillStyle = '#EAF8F1';
      ctx.fill();
      ctx.fillStyle = '#147A50';
      ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('🎉 Tüm doğum günlerinde hesaplar kapandı, kimsenin borcu yok!', padX + 28, y + 44);
      y += 88;
    } else {
      summary.transfers.forEach((t) => {
        drawRoundRect(ctx, padX, y, cardW, 74, 20);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = '#E2D4C3';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = '#231F20';
        ctx.font = '800 25px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(`${t.fromName}  ➔  ${t.toName}`, padX + 26, y + 45);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#C84432';
        ctx.font = '800 29px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(formatTRY(t.amount, summary.whole), padX + cardW - 26, y + 46);
        ctx.textAlign = 'left';

        y += 86;
      });
    }

    y += 16;

    // Family Cumulative Rows
    ctx.fillStyle = '#231F20';
    ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('📋 AİLE BAZLI GENEL BAKİYE', padX + 6, y + 32);
    y += 52;

    summary.familyRows.forEach((row) => {
      const isGreenCard = row.remainingNet >= -0.004;
      drawRoundRect(ctx, padX, y, cardW, rowHeight, 22);
      ctx.fillStyle = isGreenCard ? '#F3FBF7' : '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = isGreenCard ? '#BFE7D0' : '#EAE0D2';
      ctx.lineWidth = 2;
      ctx.stroke();

      drawRoundRect(ctx, padX + 18, y + 20, 10, rowHeight - 40, 5);
      ctx.fillStyle = row.family.color || '#E05A47';
      ctx.fill();

      ctx.fillStyle = '#231F20';
      ctx.font = '800 28px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(row.family.name, padX + 46, y + 48);

      ctx.fillStyle = '#736860';
      ctx.font = '600 19px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        `Toplam Pay: ${formatTRY(row.totalShare, summary.whole)}   •   Ödenen: ${formatTRY(row.totalPaidOut, summary.whole)}`,
        padX + 46,
        y + 84
      );

      let pillBg = '#F3ECE2';
      let pillInk = '#5C534E';
      let pillTxt = '✓ Denk';
      if (row.remainingNet > 0.004) {
        pillBg = '#DCF4E7';
        pillInk = '#147A50';
        pillTxt = `+${formatTRY(row.remainingNet, summary.whole)} Alacaklı`;
      } else if (row.remainingNet < -0.004) {
        pillBg = '#FDECEB';
        pillInk = '#C84432';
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
    ctx.fillStyle = '#231F20';
    ctx.fill();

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
        const summary = calculateAllEventsSummary(state.events, state.families);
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

    const ovEventsEl = document.getElementById('overviewEventsList');
    if (ovEventsEl) {
      ovEventsEl.addEventListener('click', (e) => {
        const card = e.target.closest('[data-open-event]');
        if (!card) return;
        openEventView(card.dataset.openEvent);
      });
    }

    // New Event
    function handleCreateNewEvent() {
      const current = getActiveEvent();
      const evt = createDefaultEvent(state.families, current?.iban || '');
      state.events.unshift(evt);
      state.activeEventId = evt.id;
      currentView = 'event';
      saveState();
      renderAll();
      closeMobileSidebar();
      document.getElementById('eventTitleInput').focus();
      document.getElementById('eventTitleInput').select();
      showToast('Yeni doğum günü oluşturuldu!');
    }

    document.getElementById('newEventBtn').addEventListener('click', handleCreateNewEvent);
    const ovNewBtn = document.getElementById('overviewNewEventBtn');
    if (ovNewBtn) ovNewBtn.addEventListener('click', handleCreateNewEvent);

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

    // Theme Toggle (Desktop Sidebar + Mobile Header)
    const toggleThemeHandler = () => {
      const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
      applyTheme(cur === 'dark' ? 'light' : 'dark');
    };
    const themeBtn = document.getElementById('themeToggleBtn');
    const mobileThemeBtn = document.getElementById('mobileThemeBtn');
    if (themeBtn) themeBtn.addEventListener('click', toggleThemeHandler);
    if (mobileThemeBtn) mobileThemeBtn.addEventListener('click', toggleThemeHandler);

    // Floating Ghosts On/Off Toggle
    const ghostToggleBtn = document.getElementById('ghostToggleBtn');
    if (ghostToggleBtn) {
      ghostToggleBtn.addEventListener('click', () => {
        const stage = document.getElementById('ghostStage');
        const currentlyHidden = stage && stage.classList.contains('hidden');
        applyGhostsVisibility(currentlyHidden);
        showToast(currentlyHidden ? '👻 Uçuşan hayaletler açıldı!' : '👻 Arka plan hayaletleri gizlendi.');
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

    // Admin Lock Member Payments Toggle
    const lockToggleEl = document.getElementById('lockMemberPayToggle');
    if (lockToggleEl) {
      lockToggleEl.addEventListener('change', (e) => {
        const evt = getActiveEvent();
        evt.lockMemberPayments = e.target.checked;
        saveState();
        renderAll();
        showToast(
          evt.lockMemberPayments
            ? '🔒 Bu etkinlikte üye ödeme işaretlemesi kilitlendi.'
            : '🔓 Grup üyeleri ödeme durumunu işaretleyebilir.'
        );
      });
    }

    async function togglePaymentStatus(kind, targetKey, clickEvent) {
      const evt = getActiveEvent();
      if (!evt || !canTogglePayments(evt)) return;

      const isMemberAction = isReadonly();
      const currentPaid =
        kind === 'family'
          ? Boolean(evt.paidMap && evt.paidMap[targetKey])
          : Boolean(evt.transferPaidMap && evt.transferPaidMap[targetKey]);
      const nextPaid = !currentPaid;

      // In member (non-admin) mode, ask a quick confirmation to prevent accidental taps on mobile
      if (isMemberAction) {
        let label = 'Bu ödeme';
        if (kind === 'family') {
          const fam = findFamilyById(targetKey);
          if (fam) label = `${fam.name} ödemesi`;
        } else {
          const [fromId, toId] = targetKey.split('->');
          const fromFam = findFamilyById(fromId);
          const toFam = toId === '__kumbara__' ? { name: 'Kumbara' } : findFamilyById(toId);
          label = `${fromFam?.name || ''} ➔ ${toFam?.name || ''} transferi`;
        }
        const statusWord = nextPaid ? 'Ödendi' : 'Ödemedi';
        if (!confirm(`${label} "${statusWord}" olarak işaretlensin mi?`)) return;
      }

      if (kind === 'family') {
        evt.paidMap = evt.paidMap || {};
        evt.paidMap[targetKey] = nextPaid;
      } else {
        evt.transferPaidMap = evt.transferPaidMap || {};
        evt.transferPaidMap[targetKey] = nextPaid;
      }

      if (nextPaid) {
        lastFlashKey = `${kind}:${targetKey}`;
        if (clickEvent) {
          spawnGhostBurst(clickEvent.clientX, clickEvent.clientY, 3);
        }
      }

      // Member in Live Cloud Mode -> PATCH /api/kumbara/pay (no PIN needed, server updates ONLY payment status)
      if (isMemberAction && isCloudMode && !isPreviewReadonly) {
        renderAll();
        try {
          const res = await fetch('/api/kumbara/pay', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              eventId: evt.id,
              kind,
              targetKey,
              paid: nextPaid
            })
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok || !json.ok) {
            // Revert on failure
            if (kind === 'family') evt.paidMap[targetKey] = currentPaid;
            else evt.transferPaidMap[targetKey] = currentPaid;
            renderAll();
            showToast(json.error || 'Ödeme durumu kaydedilemedi.', 3400);
            return;
          }
          cloudUpdatedAt = json.updatedAt || new Date().toISOString();
          renderAll();
          showToast(nextPaid ? '✅ Ödeme kaydedildi ve herkese yansıdı!' : '⏳ Ödeme durumu güncellendi.');
        } catch (_) {
          if (kind === 'family') evt.paidMap[targetKey] = currentPaid;
          else evt.transferPaidMap[targetKey] = currentPaid;
          renderAll();
          showToast('Bağlantı hatası: ödeme kaydedilemedi.', 3400);
        }
        return;
      }

      // Admin or preview/local mode
      if (!isPreviewReadonly) {
        saveState();
      }
      renderAll();
    }

    // Payment Status Toggle (Simple Mode)
    document.getElementById('paymentsList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-toggle-paid]');
      if (!btn) return;
      togglePaymentStatus('family', btn.dataset.togglePaid, e);
    });

    // Settlement Transfer Paid Toggle
    document.getElementById('settlementList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-toggle-transfer]');
      if (!btn) return;
      togglePaymentStatus('transfer', btn.dataset.toggleTransfer, e);
    });

    document.getElementById('markAllTransfersPaidBtn').addEventListener('click', () => {
      const evt = getActiveEvent();
      const calc = calculateEvent(evt, state.families);
      evt.transferPaidMap = evt.transferPaidMap || {};
      calc.transfers.forEach((t) => {
        evt.transferPaidMap[t.key] = true;
      });
      saveState();
      renderAll();
      showToast('Tüm mahsup transferleri ödendi olarak işaretlendi.');
    });

    document.getElementById('resetTransfersPaidBtn').addEventListener('click', () => {
      const evt = getActiveEvent();
      evt.transferPaidMap = {};
      saveState();
      renderAll();
      showToast('Transfer ödeme işaretleri sıfırlandı.');
    });

    // Mark All Paid / Unpaid (Simple Mode)
    document.getElementById('markAllPaidBtn').addEventListener('click', () => {
      const evt = getActiveEvent();
      evt.paidMap = evt.paidMap || {};
      (evt.activeFamilyIds || []).forEach((id) => {
        evt.paidMap[id] = true;
      });
      saveState();
      renderAll();
      showToast('Tüm aileler ödendi olarak işaretlendi.');
    });

    document.getElementById('markAllUnpaidBtn').addEventListener('click', () => {
      const evt = getActiveEvent();
      evt.paidMap = {};
      saveState();
      renderAll();
      showToast('Ödeme işaretleri sıfırlandı.');
    });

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
        const summary = calculateAllEventsSummary(state.events, state.families);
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
        showToast('🔓 Yönetici modu açıldı! Değişiklikleriniz buluta canlı kaydedilir.');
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
      showToast('🔒 Yönetici oturumu kapatıldı.');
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
          parsed.events.forEach(normalizeEvent);
          state = parsed;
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
        ['familiesModal', 'cardModal', 'backupModal', 'adminLoginModal'].forEach(closeModal);
      }
    });
  }

  // ---------- Init ----------
  initTheme();
  initFloatingGhosts();
  initGhostsPreference();
  loadState();
  bindEvents();
  renderAll();
  triggerCardEntrance();
  refreshFromCloud(false);
})();
