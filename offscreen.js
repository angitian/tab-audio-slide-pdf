/* offscreen.js — hidden worker document.
 * Captures the tab's audio (getUserMedia + chromeMediaSource 'tab'), keeps the
 * user hearing it via an AudioContext pass-through, and encodes it to MP3 with
 * lamejs via an AudioWorklet. Encoded parts persist to IndexedDB every ~5s so
 * long recordings survive crashes. Blob downloads are requested from
 * background.js (offscreen has no chrome.downloads access). */

(() => {
  'use strict';

  const CHUNK_SECONDS = 5;
  const REVOKE_SAFETY_MS = 5 * 60 * 1000;
  const SLIDE_DIFF_THRESH = 4; // mean abs gray diff (0-255) that counts as "changed"

  let audioContext = null;
  let captureStream = null;
  let workletNode = null;
  let sinkNode = null;
  let encoder = null;
  let activeSessionId = null;
  let chunkSeq = 0;
  let recording = false;
  let recordChannels = 1;
  let audioSampleRate = 48000;
  let pcmPending = [[], []];     // [left, right] pending Float32Array lists
  let pcmPendingLen = 0;
  let chunkSamples = 0;
  let finalizing = false;
  let finalizePromise = null;   // completed finalization (incl. download request)
  let lastChunkWrite = Promise.resolve(); // chain so finalize sees the last chunk
  const mintedUrls = new Map(); // url -> mintedAt (revoked via background ack or safety timeout)

  function sendBackground(msg) {
    return chrome.runtime.sendMessage(msg).catch(() => null);
  }

  function revokeUrl(url) {
    if (mintedUrls.has(url)) {
      try { URL.revokeObjectURL(url); } catch (_) {}
      mintedUrls.delete(url);
    }
  }

  // Safety net: never let a blob URL outlive its usefulness.
  setInterval(() => {
    const now = Date.now();
    for (const [url, t] of [...mintedUrls]) {
      if (now - t > REVOKE_SAFETY_MS) revokeUrl(url);
    }
  }, 60 * 1000);

  function mintUrl(blob) {
    const url = URL.createObjectURL(blob);
    mintedUrls.set(url, Date.now());
    return url;
  }

  // -------------------------------------------------------------------------
  // PCM helpers
  // -------------------------------------------------------------------------
  function concatF32(list, len) {
    const out = new Float32Array(len);
    let o = 0;
    for (const a of list) { out.set(a, o); o += a.length; }
    return out;
  }

  function floatTo16(f32) {
    const out = new Int16Array(f32.length);
    for (let i = 0; i < f32.length; i++) {
      const s = Math.max(-1, Math.min(1, f32[i]));
      out[i] = s < 0 ? s * 32768 : s * 32767;
    }
    return out;
  }

  function concatU8(parts) {
    const nonEmpty = parts.filter((p) => p && p.length);
    const total = nonEmpty.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(total);
    let o = 0;
    for (const p of nonEmpty) { out.set(p, o); o += p.length; }
    return out;
  }

  // -------------------------------------------------------------------------
  // Recording (PCM -> lamejs MP3, chunked ~5s)
  // -------------------------------------------------------------------------
  async function startRecording(msg) {
    if (recording || finalizePromise) await stopRecording();

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: msg.streamId } },
      video: false,
    });
    captureStream = stream;

    // Audio pass-through: keep routing the captured tab audio to the system's
    // default output device (Windows device switching keeps working).
    audioContext = new AudioContext();
    const source = audioContext.createMediaStreamSource(stream);
    source.connect(audioContext.destination);
    try { await audioContext.resume(); } catch (_) {} // autoplay-policy guard

    if (typeof lamejs === 'undefined' || !lamejs.Mp3Encoder) {
      cleanupMedia();
      throw new Error('lamejs ไม่ได้โหลด — ตรวจ lib/lame.min.js');
    }

    // PCM tap: the same stream feeds a worklet -> lamejs -> IndexedDB.
    await audioContext.audioWorklet.addModule('pcm-worklet.js');
    workletNode = new AudioWorkletNode(audioContext, 'pcm-capture', { numberOfInputs: 1, numberOfOutputs: 1 });
    sinkNode = audioContext.createGain();
    sinkNode.gain.value = 0; // pull the graph without feeding audio back to output
    source.connect(workletNode);
    workletNode.connect(sinkNode).connect(audioContext.destination);

    audioSampleRate = audioContext.sampleRate;
    recordChannels = msg.channels || 1;
    // lamejs expects kbps; the setting arrives as bps (e.g. 64000 -> 64).
    encoder = new lamejs.Mp3Encoder(recordChannels, audioSampleRate, Math.round(msg.bitrate / 1000));
    activeSessionId = msg.sessionId;
    chunkSeq = 0;
    pcmPending = [[], []];
    pcmPendingLen = 0;
    chunkSamples = Math.ceil(audioSampleRate * CHUNK_SECONDS);
    recording = true;

    workletNode.port.onmessage = (e) => onPcm(e.data);

    // Auto-stop when the tab capture ends (tab closed/navigated).
    const track = stream.getAudioTracks()[0];
    if (track) track.onended = () => { stopRecording().catch(() => {}); };

    await SlidesDB.updateSession(activeSessionId, { status: 'active', mimeType: 'audio/mpeg' });
    return { ok: true };
  }

  function onPcm(frames) {
    if (!recording || !activeSessionId || !Array.isArray(frames)) return;
    for (const chans of frames) {
      if (!chans[0] || !chans[0].length) continue;
      pcmPending[0].push(chans[0]);
      pcmPending[1].push(chans[1] || chans[0]);
      pcmPendingLen += chans[0].length;
    }
    if (pcmPendingLen >= chunkSamples) {
      const sid = activeSessionId;
      lastChunkWrite = lastChunkWrite
        .then(() => emitPcmChunk(sid, false))
        .catch((err) => console.error('[offscreen] chunk persist failed', err));
    }
  }

  async function emitPcmChunk(sid, isFinal) {
    const left = floatTo16(concatF32(pcmPending[0], pcmPendingLen));
    const right = recordChannels === 2 ? floatTo16(concatF32(pcmPending[1], pcmPendingLen)) : undefined;
    pcmPending = [[], []];
    pcmPendingLen = 0;
    const parts = [];
    if (left.length) parts.push(encoder.encodeBuffer(left, right));
    if (isFinal) parts.push(encoder.flush());
    const data = concatU8(parts);
    if (data.length) await persistChunk(sid, new Blob([data], { type: 'audio/mpeg' }));
  }

  async function persistChunk(sid, blob) {
    await SlidesDB.addAudioChunk(sid, chunkSeq++, blob, Date.now());
    const s = await SlidesDB.getSession(sid);
    await SlidesDB.updateSession(sid, {
      audioChunkCount: (s ? s.audioChunkCount : 0) + 1,
    });
  }

  async function stopRecording() {
    if (!recording && !finalizePromise) return { ok: true, already: true };
    if (recording) finalizeRecording();
    if (finalizePromise) await finalizePromise;
    return { ok: true };
  }

  function finalizeRecording() {
    if (!finalizePromise) {
      finalizePromise = doFinalize().finally(() => { finalizePromise = null; });
    }
    return finalizePromise;
  }

  async function doFinalize() {
    if (finalizing) return;
    finalizing = true;
    recording = false;
    const sessionId = activeSessionId;
    activeSessionId = null;
    try {
      // Flush the remaining PCM + encoder tail as the final chunk BEFORE teardown.
      if (encoder && pcmPendingLen > 0) {
        lastChunkWrite = lastChunkWrite.then(() => emitPcmChunk(sessionId, true)).catch(() => {});
      } else if (encoder) {
        const tail = encoder.flush();
        if (tail && tail.length) {
          lastChunkWrite = lastChunkWrite.then(() =>
            persistChunk(sessionId, new Blob([tail], { type: 'audio/mpeg' }))).catch(() => {});
        }
      }
      await lastChunkWrite; // wait for the final chunk to land in IndexedDB
      const chunks = await SlidesDB.getAudioChunks(sessionId);
      const s = await SlidesDB.getSession(sessionId);
      const type = (s && s.mimeType) || 'audio/mpeg';
      const blob = new Blob(chunks.map((c) => c.blob), { type });
      const url = mintUrl(blob);
      await sendBackground({
        type: 'download-file',
        url,
        filename: `meeting-audio_${SlidesDB.tsFile(s && s.createdAt ? s.createdAt : Date.now())}.mp3`,
      });
      await SlidesDB.updateSession(sessionId, { status: 'stopped', audioChunkCount: chunks.length });
    } catch (err) {
      console.error('[offscreen] finalize error', err);
      try { await SlidesDB.updateSession(sessionId, { status: 'stopped' }); } catch (_) {}
    }
    cleanupMedia();
    finalizing = false;
    await sendBackground({ type: 'recording-stopped', sessionId });
  }

  function cleanupMedia() {
    if (workletNode) {
      try { workletNode.port.onmessage = null; } catch (_) {}
      try { workletNode.disconnect(); } catch (_) {}
      workletNode = null;
    }
    if (sinkNode) {
      try { sinkNode.disconnect(); } catch (_) {}
      sinkNode = null;
    }
    if (captureStream) {
      captureStream.getTracks().forEach((t) => t.stop());
      captureStream = null;
    }
    if (audioContext) {
      try { audioContext.close(); } catch (_) {}
      audioContext = null;
    }
    encoder = null;
    pcmPending = [[], []];
    pcmPendingLen = 0;
  }

  // -------------------------------------------------------------------------
  // PDF export (jsPDF bundled in offscreen.html)
  // -------------------------------------------------------------------------
  async function exportPdf(sessionId) {
    const blob = await exportSlidesToPdf(sessionId);
    const s = await SlidesDB.getSession(sessionId);
    const url = mintUrl(blob);
    await sendBackground({
      type: 'download-file',
      url,
      filename: `meeting-slides_${SlidesDB.tsFile(s && s.createdAt ? s.createdAt : Date.now())}.pdf`,
    });
    return { ok: true };
  }

  // -------------------------------------------------------------------------
  // Slide processing: crop to the user-selected region + change detection.
  // Runs here (not in the SW) because we need a real canvas (toDataURL).
  // -------------------------------------------------------------------------
  let slideSessionId = null;  // session the compare-state belongs to
  let lastCommitted = null;   // thumbnail data (Uint8ClampedArray) of last saved slide
  let pendingSlide = null;    // { thumb, dataUrl, width, height } awaiting stability

  function decodeDataUrl(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('decode dataUrl ไม่สำเร็จ'));
      img.src = dataUrl;
    });
  }

  function grayMeanDiff(a, b) {
    if (!a || !b || a.length !== b.length) return Infinity;
    let sum = 0;
    for (let i = 0; i < a.length; i += 4) {
      const ga = a[i] * 0.299 + a[i + 1] * 0.587 + a[i + 2] * 0.114;
      const gb = b[i] * 0.299 + b[i + 1] * 0.587 + b[i + 2] * 0.114;
      sum += Math.abs(ga - gb);
    }
    return sum / (a.length / 4);
  }

  async function processSlide(msg) {
    if (msg.sessionId !== slideSessionId) {
      slideSessionId = msg.sessionId;
      lastCommitted = null;
      pendingSlide = null;
    }
    const img = await decodeDataUrl(msg.dataUrl);
    const srcW = img.naturalWidth;
    const srcH = img.naturalHeight;

    // Crop rect from region fractions of the viewport image.
    let rx = 0; let ry = 0; let rw = srcW; let rh = srcH;
    const r = msg.region;
    if (r && r.w > 0 && r.h > 0) {
      rx = Math.round(r.x * srcW);
      ry = Math.round(r.y * srcH);
      rw = Math.min(srcW - rx, Math.round(r.w * srcW));
      rh = Math.min(srcH - ry, Math.round(r.h * srcH));
      if (rw < 8 || rh < 8 || rx < 0 || ry < 0) { rx = 0; ry = 0; rw = srcW; rh = srcH; }
    }
    const canvas = document.createElement('canvas');
    canvas.width = rw;
    canvas.height = rh;
    canvas.getContext('2d').drawImage(img, rx, ry, rw, rh, 0, 0, rw, rh);

    // Small grayscale thumbnail for change detection.
    const tw = 96;
    const thh = Math.max(1, Math.round((rh / rw) * tw));
    const tcan = document.createElement('canvas');
    tcan.width = tw;
    tcan.height = thh;
    const tctx = tcan.getContext('2d');
    tctx.drawImage(canvas, 0, 0, tw, thh);
    const thumb = tctx.getImageData(0, 0, tw, thh).data;

    const commit = () => {
      lastCommitted = thumb;
      pendingSlide = null;
      return { ok: true, changed: true, dataUrl: canvas.toDataURL('image/jpeg', 0.85), width: rw, height: rh };
    };

    if (msg.force || !lastCommitted) return commit(); // manual capture / first frame
    if (grayMeanDiff(thumb, lastCommitted) <= SLIDE_DIFF_THRESH) {
      pendingSlide = null; // drifted back to the committed slide
      return { ok: true, changed: false };
    }
    // Changed vs committed: only commit once two consecutive frames agree
    // (drops mid-animation shots). Otherwise keep the newest as candidate.
    if (pendingSlide && grayMeanDiff(thumb, pendingSlide.thumb) <= SLIDE_DIFF_THRESH) return commit();
    pendingSlide = { thumb, dataUrl: canvas.toDataURL('image/jpeg', 0.85), width: rw, height: rh };
    return { ok: true, changed: false };
  }

  // -------------------------------------------------------------------------
  // Message router (background -> offscreen)
  // -------------------------------------------------------------------------
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || msg.target !== 'offscreen') return false;
    (async () => {
      switch (msg.type) {
        case 'start-recording': return startRecording(msg);
        case 'stop-recording': return stopRecording();
        case 'export-pdf': return exportPdf(msg.sessionId);
        case 'process-slide': return processSlide(msg);
        case 'revoke-url': revokeUrl(msg.url); return { ok: true };
        case 'get-recording-state': return { recording };
        case 'get-slide-count':
          return { count: msg.sessionId ? await SlidesDB.countSlides(msg.sessionId) : 0 };
        default:
          return { ok: false, error: `unknown offscreen type: ${msg.type}` };
      }
    })().then(sendResponse, (err) => {
      console.error('[offscreen]', msg.type, err);
      sendResponse({ ok: false, error: String((err && err.message) || err) });
    });
    return true;
  });
})();