/* history.js — Session History & Recovery page.
 * Lists sessions from IndexedDB, allows rename / audio download (recovery for
 * crashed sessions) / PDF export / delete. Extension pages have full chrome.*
 * access, so downloads run directly here (blob URL revoked only after the
 * download completes). */

(() => {
  'use strict';

  const STATUS_MAP = {
    active: { label: 'Recording', cls: 'badge-rec' },
    stopped: { label: 'Completed', cls: 'badge-ok' },
    crashed: { label: 'Recovered / Unfinished', cls: 'badge-warn' },
  };

  const $ = (id) => document.getElementById(id);
  const sessionsEl = $('sessions');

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

  function setBusy(card, busy) {
    card.classList.toggle('busy', busy);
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

  async function render() {
    const sessions = await SlidesDB.getSessions();
    sessionsEl.innerHTML = '';
    if (!sessions.length) {
      sessionsEl.innerHTML = '<p class="empty">ยังไม่มีเซสชันที่บันทึกไว้</p>';
      return;
    }
    for (const s of sessions) sessionsEl.appendChild(await card(s));
  }

  async function card(s) {
    const el = document.createElement('div');
    el.className = 'card';
    const st = STATUS_MAP[s.status] || STATUS_MAP.stopped;
    const duration = s.audioChunkCount > 0 ? formatDuration(s.audioChunkCount * 5000) : '—';

    el.innerHTML = `
      <div class="card-head">
        <input class="title" value="${esc(s.title)}" title="คลิกเพื่อเปลี่ยนชื่อ" />
        <span class="badge ${st.cls}">${st.label}</span>
      </div>
      <div class="meta">
        <span>🖼 ${s.slideCount} สไลด์</span>
        <span>🎧 ${s.audioChunkCount} chunks (~${duration})</span>
        <span>📅 ${formatDateTime(s.createdAt || Date.now())}</span>
      </div>
      <div class="actions">
        <button data-act="gallery">🖼 สไลด์ (${s.slideCount})</button>
        <button data-act="audio">⬇️ ดาวน์โหลดเสียง</button>
        <button data-act="pdf">📄 Export PDF</button>
        <button data-act="del" class="danger">🗑 ลบ</button>
      </div>
    `;

    el.querySelector('.title').addEventListener('change', async (e) => {
      const title = e.target.value.trim();
      await SlidesDB.updateSession(s.id, { title: title || s.id });
      if (!title) e.target.value = s.id;
    });

    el.querySelector('[data-act="gallery"]').addEventListener('click', () => toggleGallery(s, el));
    el.querySelector('[data-act="audio"]').addEventListener('click', () => downloadAudio(s.id, el));
    el.querySelector('[data-act="pdf"]').addEventListener('click', () => exportPdf(s.id, el));
    el.querySelector('[data-act="del"]').addEventListener('click', async () => {
      if (!confirm(`ลบเซสชัน "${s.title}" (${s.slideCount} สไลด์, ${s.audioChunkCount} chunks)?`)) return;
      setBusy(el, true);
      try {
        await SlidesDB.deleteSession(s.id);
        await render();
        await showStorage();
      } finally {
        setBusy(el, false);
      }
    });

    return el;
  }

  // -------------------------------------------------------------------------
  // Slide gallery: view / delete individual slides before exporting
  // -------------------------------------------------------------------------
  async function toggleGallery(s, el) {
    const existing = el.querySelector('.gallery');
    if (existing) { existing.remove(); return; }
    const slides = await SlidesDB.getSlides(s.id);
    const g = document.createElement('div');
    g.className = 'gallery';
    if (!slides.length) {
      g.innerHTML = '<p class="empty-sm">ไม่มีสไลด์ในเซสชันนี้</p>';
    }
    for (const sl of slides) {
      const item = document.createElement('div');
      item.className = 'slide';
      item.innerHTML = `<img loading="lazy" alt="" src="${sl.dataUrl}"><button class="slide-del" title="ลบรูปนี้">✕</button>`;
      item.querySelector('.slide-del').addEventListener('click', async () => {
        await SlidesDB.deleteSlide(sl.id);
        const cur = await SlidesDB.getSession(s.id);
        if (cur) await SlidesDB.updateSession(s.id, { slideCount: Math.max(0, cur.slideCount - 1) });
        const left = Math.max(0, (cur ? cur.slideCount : s.slideCount) - 1);
        s.slideCount = left;
        item.remove();
        const meta = el.querySelector('.meta span');
        if (meta) meta.textContent = `🖼 ${left} สไลด์`;
        const gal = el.querySelector('[data-act="gallery"]');
        if (gal) gal.textContent = `🖼 สไลด์ (${left})`;
      });
      g.appendChild(item);
    }
    el.appendChild(g);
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

  async function downloadAudio(sessionId, cardEl) {
    const s = await SlidesDB.getSession(sessionId);
    if (!s) return;
    const chunks = await SlidesDB.getAudioChunks(sessionId);
    if (!chunks.length) {
      alert('เซสชันนี้ไม่มี audio chunks');
      return;
    }
    setBusy(cardEl, true);
    try {
      const blob = new Blob(chunks.map((c) => c.blob), { type: s.mimeType || 'audio/mpeg' });
      await downloadBlob(blob, `meeting-audio_${SlidesDB.tsFile(s.createdAt || Date.now())}.mp3`);
    } finally {
      setBusy(cardEl, false);
    }
  }

  async function exportPdf(sessionId, cardEl) {
    setBusy(cardEl, true);
    try {
      const blob = await exportSlidesToPdf(sessionId);
      const s = await SlidesDB.getSession(sessionId);
      await downloadBlob(blob, `meeting-slides_${SlidesDB.tsFile(s && s.createdAt ? s.createdAt : Date.now())}.pdf`);
    } catch (err) {
      alert('Export PDF ล้มเหลว: ' + ((err && err.message) || err));
    } finally {
      setBusy(cardEl, false);
    }
  }

  // -------------------------------------------------------------------------
  $('refresh').addEventListener('click', async () => {
    await render();
    await showStorage();
  });

  render().then(showStorage);
})();