/* content.js — floating toolbar injected into the page inside a Shadow DOM.
 * Guarded against double injection: re-running the script just toggles the
 * existing toolbar through background.js. */

(() => {
  'use strict';

  if (window.__UMR_TOOLBAR__) {
    chrome.runtime.sendMessage({ type: 'toggle-toolbar' }).catch(() => {});
    return;
  }
  window.__UMR_TOOLBAR__ = true;

  const STYLES = `
    :host { all: initial; }
    .umr-bar {
      position: fixed; right: 16px; bottom: 16px; z-index: 2147483647;
      font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
      font-size: 13px; line-height: 1.3; color: #e6e9ef;
      background: #1c2129; border: 1px solid #333c4d; border-radius: 10px;
      box-shadow: 0 6px 24px rgba(0,0,0,.45);
      width: 172px; padding: 8px; user-select: none;
      display: flex; flex-direction: column; gap: 7px;
    }
    .umr-bar.flash {
      border-color: #4f8cff;
      box-shadow: 0 0 0 2px rgba(79,140,255,.65), 0 6px 24px rgba(0,0,0,.45);
      transition: box-shadow .35s ease;
    }
    .umr-head { display: flex; align-items: center; justify-content: space-between; cursor: move; }
    .umr-title { font-weight: 600; font-size: 12px; opacity: .85; letter-spacing: .3px; }
    .umr-row { display: flex; align-items: center; gap: 6px; }
    .umr-btn {
      font: inherit; font-size: 12px; color: #e6e9ef; cursor: pointer;
      background: #262d3a; border: 1px solid #3a4356; border-radius: 6px;
      padding: 4px 8px; flex: 1; white-space: nowrap; min-width: 0;
    }
    .umr-btn:hover { border-color: #4f8cff; }
    .umr-btn:active { transform: translateY(1px); }
    .umr-btn.icon { flex: 0 0 auto; width: 30px; padding: 4px 0; }
    .umr-btn.auto-on {
      color: #4f8cff; border-color: #4f8cff;
      animation: umr-pulse 1.1s ease-in-out infinite;
    }
    .umr-rec.recording {
      color: #ff6b70; border-color: #e5484d;
      animation: umr-pulse 1.1s ease-in-out infinite;
    }
    @keyframes umr-pulse { 0%,100% { opacity: 1; } 50% { opacity: .45; } }
    .umr-timer {
      font-variant-numeric: tabular-nums; font-size: 12px;
      background: #10141b; border-radius: 5px; padding: 3px 6px; min-width: 46px;
      text-align: center; color: #9aa3b2;
    }
    .umr-timer.live { color: #ff6b70; }
    .umr-badge {
      font-size: 11px; font-weight: 700; color: #fff;
      background: #4f8cff; border-radius: 999px; min-width: 20px;
      height: 20px; display: inline-flex; align-items: center; justify-content: center;
      padding: 0 6px;
    }
    .umr-toast {
      position: fixed; left: 50%; bottom: 8px; transform: translateX(-50%);
      background: #10141b; border: 1px solid #3a4356; color: #e6e9ef;
      font-size: 12px; padding: 6px 10px; border-radius: 6px;
      box-shadow: 0 4px 14px rgba(0,0,0,.4); max-width: 260px;
      opacity: 0; pointer-events: none; transition: opacity .2s ease;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .umr-toast.show { opacity: 1; }
    .umr-bar.collapsed .umr-body { display: none; }
  `;

  const host = document.createElement('div');
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style>${STYLES}</style>
    <div class="umr-bar" id="bar">
      <div class="umr-head" id="head">
        <span class="umr-title">🎙 UMR</span>
        <button class="umr-btn icon" id="collapseBtn" title="ย่อ/ขยาย">—</button>
      </div>
      <div class="umr-body" id="body">
        <div class="umr-row">
          <button class="umr-btn umr-rec" id="recBtn" title="บันทึก/หยุดเสียง">● Rec</button>
          <span class="umr-timer" id="timer">00:00</span>
        </div>
        <div class="umr-row">
          <button class="umr-btn" id="captureBtn" title="Capture สไลด์ (Alt+Shift+S)">📷 Capture</button>
          <button class="umr-btn icon" id="regionBtn" title="เลือกพื้นที่สไลด์ (ลากกรอบ)">🎯</button>
          <button class="umr-btn icon" id="autoBtn" title="Auto-capture เมื่อสไลด์เปลี่ยน">🅰</button>
          <span class="umr-badge" id="badge">0</span>
        </div>
        <div class="umr-row">
          <button class="umr-btn" id="pdfBtn" title="Export PDF">📄 PDF</button>
          <button class="umr-btn icon" id="historyBtn" title="ประวัติเซสชัน">📂</button>
          <button class="umr-btn icon" id="settingsBtn" title="สลับ Mono 64k / Stereo 128k">⚙</button>
          <button class="umr-btn icon" id="clearBtn" title="ล้างเซสชัน">🗑</button>
        </div>
      </div>
      <div class="umr-toast" id="toast"></div>
    </div>`;
  document.documentElement.appendChild(host);

  const $ = (id) => shadow.getElementById(id);
  const bar = $('bar');
  const recBtn = $('recBtn');
  const timerEl = $('timer');
  const badge = $('badge');
  const toastEl = $('toast');
  const settingsBtn = $('settingsBtn');

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------
  let recording = false;
  let recordingStartedAt = 0;
  let slideCount = 0;
  let settings = { stereo: false };
  let collapsed = false;
  let toastTimer = null;
  let region = null;         // {x,y,w,h} fractions of the viewport
  let autoOn = false;
  let autoInterval = null;
  let pendingAuto = false;   // auto requested, waiting for a region
  let regionOverlay = null;
  const AUTO_MS = 1000;

  const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => null);

  // -------------------------------------------------------------------------
  // UI helpers
  // -------------------------------------------------------------------------
  function toast(text) {
    toastEl.textContent = text;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3500);
  }

  function flash() {
    bar.classList.remove('flash');
    void bar.offsetWidth; // restart animation
    bar.classList.add('flash');
    setTimeout(() => bar.classList.remove('flash'), 400);
  }

  function updateRecUI() {
    recBtn.textContent = recording ? '■ Stop' : '● Rec';
    recBtn.classList.toggle('recording', recording);
    recBtn.title = recording ? 'หยุดบันทึก' : 'บันทึกเสียง';
    timerEl.classList.toggle('live', recording);
  }

  function updateBadge() {
    badge.textContent = slideCount;
  }

  function updateSettingsUI() {
    settingsBtn.textContent = settings.stereo ? '⚙128' : '⚙64';
    settingsBtn.title = settings.stereo
      ? 'Stereo 128kbps MP3 (คลิกเพื่อสลับ)'
      : 'Mono 64kbps MP3 (คลิกเพื่อสลับ)';
  }

  function tick() {
    const secs = Math.max(0, Math.floor((Date.now() - recordingStartedAt) / 1000));
    const mm = String(Math.floor(secs / 60)).padStart(2, '0');
    const ss = String(secs % 60).padStart(2, '0');
    timerEl.textContent = `${mm}:${ss}`;
  }

  function startTimer() {
    stopTimer();
    timerEl.textContent = '00:00';
    timerInterval = setInterval(tick, 500);
    tick();
  }

  function stopTimer() {
    clearInterval(timerInterval);
    timerInterval = null;
    timerEl.textContent = '00:00';
  }
  let timerInterval = null;

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------
  async function toggleRecording() {
    if (!recording) {
      const resp = await send({ type: 'start-recording' });
      if (resp && resp.ok) {
        recording = true;
        recordingStartedAt = Date.now();
        await refreshState();
        startTimer();
        toast('⏺ กำลังบันทึกเสียง');
      } else {
        toast((resp && resp.error) || 'เริ่มบันทึกไม่สำเร็จ');
      }
    } else {
      const resp = await send({ type: 'stop-recording' });
      if (resp && resp.ok) {
        recording = false;
        stopAuto(true);
        stopTimer();
        toast('⏹ บันทึกแล้ว — ไฟล์จะถูกดาวน์โหลด');
      } else {
        toast((resp && resp.error) || 'หยุดบันทึกไม่สำเร็จ');
      }
    }
    updateRecUI();
  }

  // Hide the toolbar only when it would land inside the captured region
  // (manual captures always hide; auto ticks hide only on overlap).
  function toolbarOverlapsRegion() {
    if (!region) return true;
    const t = bar.getBoundingClientRect();
    const rx = region.x * window.innerWidth;
    const ry = region.y * window.innerHeight;
    const rw = region.w * window.innerWidth;
    const rh = region.h * window.innerHeight;
    return !(t.right < rx || t.left > rx + rw || t.bottom < ry || t.top > ry + rh);
  }

  async function captureSlide(force) {
    const hide = force || toolbarOverlapsRegion();
    if (hide) {
      bar.style.visibility = 'hidden';
      await new Promise((r) => setTimeout(r, 80));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    let resp = null;
    try {
      resp = await send({ type: 'capture-slide', force });
    } finally {
      if (hide) bar.style.visibility = 'visible';
    }
    if (resp && resp.ok) {
      slideCount = resp.count;
      updateBadge();
      if (resp.saved !== false) flash(); // auto ticks flash only on a real save
    } else if (force) {
      toast((resp && resp.error) || 'Capture ไม่สำเร็จ');
    }
  }

  // -------------------------------------------------------------------------
  // Region select + auto-capture
  // -------------------------------------------------------------------------
  function startRegionSelect() {
    if (regionOverlay) return;
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;z-index:2147483647;cursor:crosshair;background:rgba(0,0,0,.12);';
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;border:2px dashed #4f8cff;background:rgba(79,140,255,.12);display:none;pointer-events:none;border-radius:4px;';
    ov.appendChild(box);
    document.documentElement.appendChild(ov);
    regionOverlay = ov;

    let sx = 0; let sy = 0; let sel = false;
    const paint = (e) => {
      const x = Math.min(sx, e.clientX); const y = Math.min(sy, e.clientY);
      box.style.left = `${x}px`; box.style.top = `${y}px`;
      box.style.width = `${Math.abs(e.clientX - sx)}px`;
      box.style.height = `${Math.abs(e.clientY - sy)}px`;
    };
    ov.addEventListener('mousedown', (e) => {
      sx = e.clientX; sy = e.clientY; sel = true;
      box.style.display = 'block'; paint(e); e.preventDefault();
    });
    ov.addEventListener('mousemove', (e) => { if (sel) paint(e); });
    ov.addEventListener('mouseup', async (e) => {
      sel = false;
      const w = Math.abs(e.clientX - sx); const h = Math.abs(e.clientY - sy);
      if (w > 10 && h > 10) {
        region = {
          x: Math.min(sx, e.clientX) / window.innerWidth,
          y: Math.min(sy, e.clientY) / window.innerHeight,
          w: w / window.innerWidth,
          h: h / window.innerHeight,
        };
        await chrome.storage.local.set({ region });
        toast('🎯 บันทึกพื้นที่สไลด์แล้ว');
        if (pendingAuto) startAutoLoop();
      }
      stopRegionSelect();
    });
    toast('🎯 ลากเลือกพื้นที่สไลด์ (ESC ยกเลิก)');
  }

  function stopRegionSelect() {
    if (regionOverlay) { regionOverlay.remove(); regionOverlay = null; }
    if (pendingAuto && !region) pendingAuto = false; // cancelled before picking
  }

  function startAutoLoop() {
    pendingAuto = false;
    autoOn = true;
    $('autoBtn').classList.add('auto-on');
    clearInterval(autoInterval);
    autoInterval = setInterval(() => captureSlide(false), AUTO_MS);
    toast('🅰 Auto-capture เปิด — บันทึกเมื่อสไลด์เปลี่ยน');
  }

  function stopAuto(silent) {
    pendingAuto = false;
    autoOn = false;
    clearInterval(autoInterval);
    autoInterval = null;
    const b = $('autoBtn');
    if (b) b.classList.remove('auto-on');
    if (!silent) toast('🅰 Auto-capture ปิด');
  }

  function toggleAuto() {
    if (autoOn) { stopAuto(); return; }
    if (region) { startAutoLoop(); return; }
    pendingAuto = true;
    startRegionSelect();
  }

  async function exportPdf() {
    const resp = await send({ type: 'export-pdf' });
    if (resp && resp.ok) toast('📄 กำลังดาวน์โหลด PDF');
    else toast((resp && resp.error) || 'Export PDF ล้มเหลว');
  }

  async function clearSession() {
    if (!confirm('ล้างสไลด์ในเซสชันปัจจุบันทั้งหมด?')) return;
    const resp = await send({ type: 'clear-session' });
    if (resp && resp.ok) {
      slideCount = 0;
      updateBadge();
      toast('🗑 ล้างเซสชันแล้ว');
    } else {
      toast((resp && resp.error) || 'ล้างเซสชันไม่สำเร็จ');
    }
  }

  async function openHistory() {
    await send({ type: 'open-history' });
  }

  async function toggleStereo() {
    const next = { stereo: !settings.stereo };
    await send({ type: 'set-settings', settings: next });
    settings = next;
    updateSettingsUI();
    toast(settings.stereo ? '⚙ Stereo 128kbps' : '⚙ Mono 64kbps');
  }

  async function refreshState() {
    const resp = await send({ type: 'get-state' });
    if (!resp || !resp.ok) return;
    recording = resp.recording;
    recordingStartedAt = resp.recordingStartedAt || 0;
    slideCount = resp.slidesCount || 0;
    settings = resp.settings || settings;
    region = resp.region || region;
    updateRecUI();
    updateBadge();
    updateSettingsUI();
    if (recording) startTimer();
    else stopTimer();
    if (!recording && resp.hasCrashed) {
      toast('พบงานค้างจากรอบก่อน — กด 📂 เพื่อกู้คืน');
    }
  }

  // -------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------
  recBtn.addEventListener('click', toggleRecording);
  $('captureBtn').addEventListener('click', () => captureSlide(true));
  $('regionBtn').addEventListener('click', startRegionSelect);
  $('autoBtn').addEventListener('click', toggleAuto);
  $('pdfBtn').addEventListener('click', exportPdf);
  $('historyBtn').addEventListener('click', openHistory);
  settingsBtn.addEventListener('click', toggleStereo);
  $('clearBtn').addEventListener('click', clearSession);
  $('collapseBtn').addEventListener('click', () => {
    collapsed = !collapsed;
    bar.classList.toggle('collapsed', collapsed);
    $('collapseBtn').textContent = collapsed ? '+' : '—';
  });

  // Draggable (via the header)
  let dragging = false;
  let dragOffX = 0;
  let dragOffY = 0;
  $('head').addEventListener('mousedown', (e) => {
    if (e.target.closest('button')) return;
    dragging = true;
    const rect = bar.getBoundingClientRect();
    dragOffX = e.clientX - rect.left;
    dragOffY = e.clientY - rect.top;
    e.preventDefault();
  });
  document.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    let x = e.clientX - dragOffX;
    let y = e.clientY - dragOffY;
    x = Math.max(0, Math.min(x, window.innerWidth - bar.offsetWidth));
    y = Math.max(0, Math.min(y, window.innerHeight - bar.offsetHeight));
    bar.style.right = 'auto';
    bar.style.bottom = 'auto';
    bar.style.left = `${x}px`;
    bar.style.top = `${y}px`;
  });
  document.addEventListener('mouseup', () => { dragging = false; });

  // Keyboard shortcut: Alt + Shift + S
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && regionOverlay) { stopRegionSelect(); return; }
    if (e.altKey && e.shiftKey && (e.key === 'S' || e.key === 's')) {
      e.preventDefault();
      e.stopPropagation();
      captureSlide(true);
    }
  }, true);

  // Messages from background
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || msg.target !== 'content') return;
    if (msg.type === 'ping') {
      sendResponse({ ok: true });
      return;
    }
    if (msg.type === 'toggle-toolbar') {
      const hiding = bar.style.display !== 'none';
      bar.style.display = hiding ? 'none' : 'flex';
      if (hiding) stopAuto(true);
    }
  });

  // Initial position (bottom-right) after first layout
  requestAnimationFrame(() => {
    bar.style.right = '16px';
    bar.style.bottom = '16px';
  });

  refreshState();
})();