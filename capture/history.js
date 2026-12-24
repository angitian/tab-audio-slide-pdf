/* history.js — Session History & Recovery page (Master–Detail layout).
 * Left sidebar lists sessions (newest first); right pane shows the selected
 * session's sticky header (rename / badge / meta / actions) plus a slide
 * gallery with lightbox. Downloads run directly from this extension page
 * (blob URL revoked only after the download completes). */

(() => {
  'use strict';

  const STATUS_MAP = {
    active: { label: 'Recording', cls: 'badge-rec' },
    stopped: { label: 'Completed', cls: 'badge-ok' },
    crashed: { label: 'Recovered / Unfinished', cls: 'badge-warn' },
  };

  const $ = (id) => document.getElementById(id);
  const listEl = $('session-list');
  const detailEl = $('detail');
  const lightboxEl = $('lightbox');
  const lbImg = $('lb-img');
  const lbCaption = $('lb-caption');

  let sessions = [];
  let selectedId = null;
  let filterText = '';
  let lightboxSlides = [];
  let lightboxIdx = 0;
  let detailSeq = 0; // guards against stale async gallery renders

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function formatDuration(ms) {
    const total = Math.round(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const mm = String(m).padStart(2, '0');
    const ss = String(s).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  function formatDateTime(ms) {
    const d = new Date(ms);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function formatTime(ms) {
    const d = new Date(ms);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  /** Display title: custom rename wins, otherwise readable date-time. */
  function sessionTitle(s) {
    return (s.title && s.title !== s.id) ? s.title : formatDateTime(s.createdAt || Date.now());
  }

  function duration(s) {
    return s.audioChunkCount > 0 ? formatDuration(s.audioChunkCount * 5000) : '—';
  }

  function metaLine(s) {
    return `${s.slideCount} สไลด์ · ${duration(s)}`;
  }

  function detailMetaLine(s) {
    const dur = s.audioChunkCount > 0 ? `~${duration(s)}` : '—';
    return `${s.slideCount} สไลด์ · ${dur} · ${s.audioChunkCount} chunks`;
  }

  function setBusy(el, busy) {
    el.classList.toggle('busy', busy);
  }

  function selectedSession() {
    return sessions.find((s) => s.id === selectedId) || null;
  }

  async function showStorage() {
    try {
      const est = await navigator.storage.estimate();
      const mb = (n) => `${(n / (1024 * 1024)).toFixed(1)} MB`;
      $('storage-info').textContent = `ใช้พื้นที่: ${mb(est.usage || 0)} / ${mb(est.quota || 0)}`;
    } catch (_) {
      $('storage-info').textContent = '';
    }
  }

  // -------------------------------------------------------------------------
  // Sidebar
  // -------------------------------------------------------------------------
  async function load() {
    sessions = await SlidesDB.getSessions();
    if (!sessions.some((s) => s.id === selectedId)) {
      selectedId = sessions.length ? sessions[0].id : null; // auto-select newest
    }
    renderSidebar();
    await renderDetail();
  }

  function renderSidebar() {
    listEl.innerHTML = '';
    const q = filterText.trim().toLowerCase();
    const shown = sessions.filter((s) => !q
      || sessionTitle(s).toLowerCase().includes(q)
      || formatDateTime(s.createdAt || 0).includes(q)
      || String(s.id).toLowerCase().includes(q));

    if (!shown.length) {
      listEl.innerHTML = `<p class="empty">${sessions.length
        ? 'ไม่พบเซสชันที่ตรงกับการค้นหา'
        : 'ยังไม่มีเซสชันที่บันทึกไว้'}</p>`;
      return;
    }
    for (const s of shown) listEl.appendChild(sessionRow(s));
  }

  function sessionRow(s) {
    const st = STATUS_MAP[s.status] || STATUS_MAP.stopped;
    const row = document.createElement('button');
    row.className = 'row' + (s.id === selectedId ? ' active' : '');
    row.dataset.id = s.id;
    row.title = s.id;
    row.innerHTML = `
      <span class="row-top">
        <span class="row-title">${esc(sessionTitle(s))}</span>
        <span class="badge ${st.cls}">${st.label}</span>
      </span>
      <span class="row-meta">${esc(metaLine(s))}</span>`;
    row.addEventListener('click', () => selectSession(s.id));
    return row;
  }

  async function selectSession(id) {
    selectedId = id;
    for (const r of listEl.querySelectorAll('.row')) {
      r.classList.toggle('active', r.dataset.id === id);
    }
    await renderDetail();
  }

  // -------------------------------------------------------------------------
  // Detail pane
  // -------------------------------------------------------------------------
  async function renderDetail() {
    const seq = ++detailSeq;
    const s = selectedSession();
    detailEl.innerHTML = '';
    if (!s) {
      detailEl.innerHTML = '<div class="empty-detail">เลือกเซสชันจากรายการทางซ้าย</div>';
      return;
    }

    detailEl.appendChild(detailHead(s));

    if (!s.slideCount) {
      const empty = document.createElement('div');
      empty.className = 'empty-detail';
      empty.innerHTML = '<p>เซสชั่นนี้มีเฉพาะไฟล์เสียง — ไม่มีสไลด์ที่บันทึกไว้</p>';
      const btn = document.createElement('button');
      btn.className = 'primary';
      btn.textContent = '⬇️ ดาวน์โหลดเสียง';
      btn.disabled = !s.audioChunkCount;
      btn.addEventListener('click', () => downloadAudio(s.id));
      empty.appendChild(btn);
      detailEl.appendChild(empty);
      return;
    }

    const slides = (await SlidesDB.getSlides(s.id))
      .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
    if (seq !== detailSeq) return; // selection changed while fetching
    renderGallery(s, slides);
  }

  function detailHead(s) {
    const st = STATUS_MAP[s.status] || STATUS_MAP.stopped;
    const head = document.createElement('div');
    head.className = 'detail-head';
    head.innerHTML = `
      <div class="dh-top">
        <input class="title" value="${esc(sessionTitle(s))}" title="คลิกเพื่อเปลี่ยนชื่อ" />
        <span class="badge ${st.cls}">${st.label}</span>
      </div>
      <div class="dh-meta">
        <span class="sid">${esc(s.id)}</span>
        <span class="meta-line">${esc(detailMetaLine(s))}</span>
      </div>
      <div class="dh-actions">
        <button data-act="audio" ${s.audioChunkCount ? '' : 'disabled'}>⬇️ ดาวน์โหลดเสียง</button>
        <button data-act="pdf" ${s.slideCount ? '' : 'disabled'}>📄 Export PDF</button>
        <button data-act="del" class="danger">🗑 ลบเซสชั่น</button>
      </div>`;

    head.querySelector('.title').addEventListener('change', async (e) => {
      const title = e.target.value.trim();
      s.title = title || s.id;
      await SlidesDB.updateSession(s.id, { title: s.title });
      if (!title) e.target.value = sessionTitle(s);
      renderSidebar();
    });
    head.querySelector('[data-act="audio"]').addEventListener('click', () => downloadAudio(s.id));
    head.querySelector('[data-act="pdf"]').addEventListener('click', () => exportPdf(s.id));
    head.querySelector('[data-act="del"]').addEventListener('click', () => deleteSession(s));
    return head;
  }

  function renderGallery(s, slides) {
    const g = document.createElement('div');
    g.className = 'gallery';
    slides.forEach((sl, i) => {
      const item = document.createElement('figure');
      item.className = 'slide';
      item.innerHTML = `
        <img loading="lazy" alt="สไลด์ ${i + 1}" src="${sl.dataUrl}" />
        <span class="slide-time">${formatTime(sl.timestamp)}</span>
        <button class="slide-del" title="ลบรูปนี้">✕</button>`;
      item.querySelector('img').addEventListener('click', () => openLightbox(slides, i));
      item.querySelector('.slide-del').addEventListener('click', () => deleteSlide(s, sl, slides, i, item));
      g.appendChild(item);
    });
    detailEl.appendChild(g);
  }

  async function deleteSlide(s, sl, slides, i, item) {
    await SlidesDB.deleteSlide(sl.id);
    const cur = await SlidesDB.getSession(s.id);
    const left = Math.max(0, (cur ? cur.slideCount : s.slideCount) - 1);
    if (cur) await SlidesDB.updateSession(s.id, { slideCount: left });
    s.slideCount = left;
    slides.splice(i, 1);
    item.remove();
    refreshMeta(s);
    if (!left) await renderDetail(); // fall through to audio-only empty state
  }

  /** Sync slide-count display everywhere after a slide delete. */
  function refreshMeta(s) {
    const meta = detailEl.querySelector('.meta-line');
    if (meta) meta.textContent = detailMetaLine(s);
    const pdfBtn = detailEl.querySelector('[data-act="pdf"]');
    if (pdfBtn) pdfBtn.disabled = !s.slideCount;
    const row = listEl.querySelector(`.row[data-id="${s.id}"] .row-meta`);
    if (row) row.textContent = metaLine(s);
  }

  async function deleteSession(s) {
    if (!confirm(`ลบเซสชัน "${sessionTitle(s)}" (${s.slideCount} สไลด์, ${s.audioChunkCount} chunks)?`)) return;
    setBusy(detailEl, true);
    try {
      await SlidesDB.deleteSession(s.id);
      sessions = sessions.filter((x) => x.id !== s.id);
      selectedId = sessions.length ? sessions[0].id : null;
      renderSidebar();
      await renderDetail();
      await showStorage();
    } finally {
      setBusy(detailEl, false);
    }
  }

  // -------------------------------------------------------------------------
  // Lightbox
  // -------------------------------------------------------------------------
  function openLightbox(slides, i) {
    lightboxSlides = slides;
    lightboxIdx = i;
    updateLightbox();
    lightboxEl.hidden = false;
  }

  function updateLightbox() {
    if (!lightboxSlides.length) return closeLightbox();
    lightboxIdx = Math.min(lightboxIdx, lightboxSlides.length - 1);
    const sl = lightboxSlides[lightboxIdx];
    lbImg.src = sl.dataUrl;
    lbCaption.textContent = `${lightboxIdx + 1} / ${lightboxSlides.length} · ${formatDateTime(sl.timestamp)}`;
  }

  function stepLightbox(d) {
    lightboxIdx = (lightboxIdx + d + lightboxSlides.length) % lightboxSlides.length;
    updateLightbox();
  }

  function closeLightbox() {
    lightboxEl.hidden = true;
    lbImg.removeAttribute('src');
  }

  // -------------------------------------------------------------------------
  // Downloads (direct from this extension page; revoke only after completion)
  // -------------------------------------------------------------------------
  async function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    try {
      const id = await chrome.downloads.download({ url, filename, saveAs: false });
      const listener = (delta) => {
        if (delta.id !== id) return;
        const cur = delta.state && delta.state.current;
        if (cur === 'complete' || cur === 'interrupted') {
          chrome.downloads.onChanged.removeListener(listener);
          URL.revokeObjectURL(url);
        }
      };
      chrome.downloads.onChanged.addListener(listener);
      setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000); // safety net
    } catch (err) {
      URL.revokeObjectURL(url);
      alert('ดาวน์โหลดล้มเหลว: ' + ((err && err.message) || err));
    }
  }

  async function downloadAudio(sessionId) {
    const s = await SlidesDB.getSession(sessionId);
    if (!s) return;
    const chunks = await SlidesDB.getAudioChunks(sessionId);
    if (!chunks.length) {
      alert('เซสชันนี้ไม่มี audio chunks');
      return;
    }
    setBusy(detailEl, true);
    try {
      const blob = new Blob(chunks.map((c) => c.blob), { type: s.mimeType || 'audio/mpeg' });
      await downloadBlob(blob, `meeting-audio_${SlidesDB.tsFile(s.createdAt || Date.now())}.mp3`);
    } finally {
      setBusy(detailEl, false);
    }
  }

  async function exportPdf(sessionId) {
    setBusy(detailEl, true);
    try {
      const blob = await exportSlidesToPdf(sessionId);
      const s = await SlidesDB.getSession(sessionId);
      await downloadBlob(blob, `meeting-slides_${SlidesDB.tsFile(s && s.createdAt ? s.createdAt : Date.now())}.pdf`);
    } catch (err) {
      alert('Export PDF ล้มเหลว: ' + ((err && err.message) || err));
    } finally {
      setBusy(detailEl, false);
    }
  }

  // -------------------------------------------------------------------------
  // Global listeners & boot
  // -------------------------------------------------------------------------
  $('refresh').addEventListener('click', async () => {
    await load();
    await showStorage();
  });

  $('filter').addEventListener('input', (e) => {
    filterText = e.target.value;
    renderSidebar();
  });

  lightboxEl.addEventListener('click', (e) => {
    if (e.target === lightboxEl) closeLightbox();
  });
  lightboxEl.querySelector('.lb-close').addEventListener('click', closeLightbox);
  document.addEventListener('keydown', (e) => {
    if (lightboxEl.hidden) return;
    if (e.key === 'Escape') closeLightbox();
    else if (e.key === 'ArrowLeft') stepLightbox(-1);
    else if (e.key === 'ArrowRight') stepLightbox(1);
  });

  load().then(showStorage);
})();
