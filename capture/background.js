/* background.js — Service Worker
 * Coordinates content.js <-> offscreen.js, manages sessions, captures slides,
 * and triggers downloads (offscreen can only use chrome.runtime). */

importScripts('db.js');

// ---------------------------------------------------------------------------
// State (chrome.storage.session survives service-worker restarts)
// ---------------------------------------------------------------------------
let state = {
  recording: false,
  recordingStartedAt: 0,
  currentSessionId: null,
  tabId: null,
  exporting: false,
};

async function saveState(patch) {
  state = { ...state, ...patch };
  await chrome.storage.session.set({ state });
}

async function loadState() {
  try {
    const res = await chrome.storage.session.get('state');
    if (res.state) state = { ...state, ...res.state };
  } catch (err) {
    console.warn('[bg] loadState failed', err);
  }
}

async function getSettings() {
  const res = await chrome.storage.local.get('settings');
  return res.settings || { stereo: false };
}

// ---------------------------------------------------------------------------
// Time helpers
// ---------------------------------------------------------------------------
function pad2(n) { return String(n).padStart(2, '0'); }

function tsCompact(d = new Date()) {
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}_` +
    `${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
}

// ---------------------------------------------------------------------------
// Offscreen document management (only ONE offscreen doc may be open at a time)
// ---------------------------------------------------------------------------
async function ensureOffscreen(reason) {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (contexts.length > 0) return; // reuse the open document (any reason)
  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: [reason],
    justification: 'Record tab audio locally and assemble PDF exports',
  });
}

async function sendOffscreen(msg) {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (contexts.length === 0) return null;
  try {
    return await chrome.runtime.sendMessage({ target: 'offscreen', ...msg });
  } catch (err) {
    console.warn('[bg] offscreen message failed', msg.type, err);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Downloads (blob URLs minted by offscreen; revoke only after completion)
// ---------------------------------------------------------------------------
let pendingDownloads = []; // [{ downloadId, url, filename }]

async function persistPending() {
  try { await chrome.storage.session.set({ pendingDownloads }); } catch (_) {}
}

async function loadPending() {
  try {
    const res = await chrome.storage.session.get('pendingDownloads');
    if (Array.isArray(res.pendingDownloads)) pendingDownloads = res.pendingDownloads;
  } catch (_) {}
}

chrome.downloads.onChanged.addListener((delta) => {
  const cur = delta.state && delta.state.current;
  if (cur !== 'complete' && cur !== 'interrupted') return;
  const idx = pendingDownloads.findIndex((p) => p.downloadId === delta.id);
  if (idx === -1) return;
  const [p] = pendingDownloads.splice(idx, 1);
  persistPending();
  sendOffscreen({ type: 'revoke-url', url: p.url }).then(() => scheduleOffscreenClose());
});

async function handleDownloadFile(msg) {
  const { url, filename } = msg;
  const downloadId = await chrome.downloads.download({
    url,
    filename,
    saveAs: false,
    conflictAction: 'uniquify',
  });
  pendingDownloads.push({ downloadId, url, filename });
  await persistPending();
  scheduleOffscreenClose();
  return { ok: true, downloadId };
}

// ---------------------------------------------------------------------------
// Offscreen close scheduling (only when idle: not recording, not exporting,
// and no pending blob-URL downloads)
// ---------------------------------------------------------------------------
let closeTimer = null;

function scheduleOffscreenClose() {
  clearTimeout(closeTimer);
  closeTimer = setTimeout(async () => {
    if (state.recording || state.exporting || pendingDownloads.length > 0) {
      scheduleOffscreenClose();
      return;
    }
    try {
      const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
      if (contexts.length > 0) await chrome.offscreen.closeDocument();
    } catch (_) {}
  }, 10000);
}

// ---------------------------------------------------------------------------
// Crash recovery: flag leftover 'active' sessions when no live recording
// ---------------------------------------------------------------------------
let crashChecked = false;

async function maybeMarkCrashed() {
  if (crashChecked) return;
  const off = await sendOffscreen({ type: 'get-recording-state' });
  if (off && off.recording) { crashChecked = true; return; } // live recording — don't touch
  try {
    await SlidesDB.markDanglingSessionsAsCrashed();
  } catch (err) {
    console.warn('[bg] markDangling failed', err);
  }
  crashChecked = true;
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------
async function handleStartRecording(tabId) {
  if (state.recording) await handleStopRecording(); // single recorder

  // Reuse the working session when it has no audio yet (e.g. slides captured
  // before recording); otherwise start a fresh session.
  let sessionId = state.currentSessionId;
  if (sessionId) {
    const s = await SlidesDB.getSession(sessionId);
    if (s && s.audioChunkCount === 0) { // no audio yet -> attach recording to it
      await SlidesDB.updateSession(sessionId, { status: 'active' });
    } else {
      sessionId = null;
    }
  }
  if (!sessionId) {
    sessionId = tsCompact();
    await SlidesDB.createSession({ id: sessionId, title: SlidesDB.tsTitle(Date.now()), status: 'active' });
  }

  const settings = await getSettings();
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
  await ensureOffscreen('USER_MEDIA');
  const resp = await sendOffscreen({
    type: 'start-recording',
    sessionId,
    streamId,
    bitrate: settings.stereo ? 128000 : 64000, // MP3 needs more than opus for speech
    channels: settings.stereo ? 2 : 1,
  });
  if (!resp || !resp.ok) {
    throw new Error((resp && resp.error) || 'ไม่สามารถเริ่มบันทึกได้');
  }
  await saveState({ recording: true, recordingStartedAt: Date.now(), currentSessionId: sessionId, tabId });
  return { ok: true, sessionId };
}

async function handleStopRecording() {
  if (!state.recording) return { ok: true, already: true };
  await sendOffscreen({ type: 'stop-recording' });
  await saveState({ recording: false, recordingStartedAt: 0 });
  scheduleOffscreenClose();
  return { ok: true };
}

async function handleCaptureSlide(tabId, force) {
  let sessionId = state.currentSessionId;
  if (!sessionId) {
    sessionId = tsCompact();
    await SlidesDB.createSession({ id: sessionId, title: SlidesDB.tsTitle(Date.now()), status: 'stopped' }); // slides-only
    await saveState({ currentSessionId: sessionId });
  }
  const tab = await chrome.tabs.get(tabId);
  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 85 });
  const { region } = await chrome.storage.local.get('region');
  await ensureOffscreen('BLOBS');
  let proc = await sendOffscreen({ type: 'process-slide', sessionId, dataUrl, region: region || null, force: !!force });
  if (!proc) { // doc may still be booting its scripts on first use
    await new Promise((r) => setTimeout(r, 300));
    proc = await sendOffscreen({ type: 'process-slide', sessionId, dataUrl, region: region || null, force: !!force });
  }
  if (!proc || !proc.ok) throw new Error((proc && proc.error) || 'process-slide ล้มเหลว');
  if (!proc.changed) {
    const count = await SlidesDB.countSlides(sessionId);
    return { ok: true, saved: false, count };
  }
  await SlidesDB.addSlide(sessionId, proc.dataUrl, proc.width, proc.height, Date.now());
  const s = await SlidesDB.getSession(sessionId);
  await SlidesDB.updateSession(sessionId, { slideCount: (s ? s.slideCount : 0) + 1 });
  const count = await SlidesDB.countSlides(sessionId);
  return { ok: true, saved: true, count, sessionId };
}

async function handleExportPdf() {
  const sessionId = state.currentSessionId;
  if (!sessionId) return { ok: false, error: 'ยังไม่มีสไลด์ในเซสชันนี้' };
  const count = await SlidesDB.countSlides(sessionId);
  if (!count) return { ok: false, error: 'ยังไม่มีสไลด์ที่ capture ไว้' };
  await ensureOffscreen('BLOBS');
  await saveState({ exporting: true });
  try {
    const resp = await sendOffscreen({ type: 'export-pdf', sessionId });
    return resp || { ok: false, error: 'Export PDF ล้มเหลว' };
  } finally {
    await saveState({ exporting: false });
    scheduleOffscreenClose();
  }
}

async function handleClearSession() {
  if (state.recording) return { ok: false, error: 'หยุดบันทึกก่อน Clear Session' };
  if (!state.currentSessionId) return { ok: true, count: 0 };
  await SlidesDB.deleteSession(state.currentSessionId);
  await saveState({ currentSessionId: null });
  return { ok: true, count: 0 };
}

async function handleGetState() {
  await maybeMarkCrashed();
  // Reconcile: SW may have died while the offscreen doc already stopped.
  if (state.recording) {
    const off = await sendOffscreen({ type: 'get-recording-state' });
    if (off && !off.recording) await saveState({ recording: false, recordingStartedAt: 0 });
  }
  const sessionId = state.currentSessionId;
  const slidesCount = sessionId ? await SlidesDB.countSlides(sessionId) : 0;
  const sessions = await SlidesDB.getSessions();
  const hasCrashed = sessions.some((s) => s.status === 'crashed');
  const settings = await getSettings();
  const { region } = await chrome.storage.local.get('region');
  return {
    ok: true,
    recording: state.recording,
    recordingStartedAt: state.recordingStartedAt,
    currentSessionId: sessionId,
    slidesCount,
    hasCrashed,
    settings,
    region: region || null,
  };
}

async function handleOpenHistory() {
  await maybeMarkCrashed();
  await chrome.tabs.create({ url: chrome.runtime.getURL('history.html') });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Message router
// ---------------------------------------------------------------------------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target === 'offscreen') return false; // offscreen-bound
  const tabId = sender.tab ? sender.tab.id : null;
  (async () => {
    switch (msg.type) {
      case 'start-recording': return handleStartRecording(tabId);
      case 'stop-recording': return handleStopRecording();
      case 'capture-slide': return handleCaptureSlide(tabId, msg.force);
      case 'export-pdf': return handleExportPdf();
      case 'clear-session': return handleClearSession();
      case 'get-state': return handleGetState();
      case 'open-history': return handleOpenHistory();
      case 'set-settings':
        await chrome.storage.local.set({ settings: msg.settings });
        return { ok: true };
      case 'toggle-toolbar': // content.js re-injected; forward to the sender tab
        if (tabId != null) await chrome.tabs.sendMessage(tabId, { target: 'content', type: 'toggle-toolbar' });
        return { ok: true };
      case 'download-file': // from offscreen (blob URL minted there)
        return handleDownloadFile(msg);
      case 'recording-stopped': // offscreen finished on its own (track ended)
        await saveState({ recording: false, recordingStartedAt: 0 });
        scheduleOffscreenClose();
        return { ok: true };
      default:
        return { ok: false, error: `unknown message type: ${msg.type}` };
    }
  })().then(sendResponse, (err) => {
    console.error('[bg]', msg.type, err);
    sendResponse({ ok: false, error: String((err && err.message) || err) });
  });
  return true; // async response
});

// ---------------------------------------------------------------------------
// Action icon: inject (or toggle) the floating toolbar on the active tab.
// Clicking grants `activeTab`, needed for captureVisibleTab + getMediaStreamId.
// ---------------------------------------------------------------------------
chrome.action.onClicked.addListener(async (tab) => {
  await maybeMarkCrashed();
  try {
    await chrome.tabs.sendMessage(tab.id, { target: 'content', type: 'ping' });
    await chrome.tabs.sendMessage(tab.id, { target: 'content', type: 'toggle-toolbar' });
  } catch (_) {
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    } catch (err) {
      console.warn('[bg] cannot inject content script (restricted page?)', err);
    }
  }
});

// ---------------------------------------------------------------------------
// Cleanup when the recorded tab is closed or navigates away
// ---------------------------------------------------------------------------
chrome.tabs.onRemoved.addListener(async (tabId) => {
  if (state.recording && state.tabId === tabId) {
    await sendOffscreen({ type: 'stop-recording' });
    await saveState({ recording: false, recordingStartedAt: 0 });
    scheduleOffscreenClose();
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (info.url && state.recording && state.tabId === tabId) {
    await sendOffscreen({ type: 'stop-recording' });
    await saveState({ recording: false, recordingStartedAt: 0 });
    scheduleOffscreenClose();
  }
});

// ---------------------------------------------------------------------------
// Startup: restore state, re-check pending downloads, flag crashed sessions.
// ---------------------------------------------------------------------------
(async function init() {
  await loadState();
  await loadPending();
  // Recover downloads that completed while the SW was asleep.
  for (const p of [...pendingDownloads]) {
    try {
      const items = await chrome.downloads.search({ id: p.downloadId });
      const it = items[0];
      if (it && (it.state === 'complete' || it.state === 'interrupted')) {
        pendingDownloads = pendingDownloads.filter((x) => x.downloadId !== p.downloadId);
        await sendOffscreen({ type: 'revoke-url', url: p.url });
      }
    } catch (_) {}
  }
  await persistPending();
  await maybeMarkCrashed();
})();

chrome.runtime.onStartup.addListener(() => {
  crashChecked = false;
  maybeMarkCrashed();
});