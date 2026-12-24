Build a Chrome Extension (Manifest V3) named "Universal Meeting Recorder & Slide-to-PDF" that works on ALL websites (Google Meet, Zoom Web, MS Teams Web, YouTube, webinars, etc.), runs 100% locally (no backend, no external API calls), and keeps each file clean, modular, and under 500 lines.

### Architecture & File Structure
- `manifest.json` (MV3)
  - Permissions: `activeTab`, `tabCapture`, `offscreen`, `downloads`, `scripting`, `storage`
  - Action icon click toggles/injects the floating toolbar on the active tab (so `activeTab` is granted before capture).
- `background.js` (Service Worker)
  - Coordinates messaging between `content.js` and `offscreen.html`.
  - Handles `chrome.tabs.captureVisibleTab()` (JPEG quality 0.85) and returns the captured image to be stored in IndexedDB (or stores it directly via a helper).
  - Calls `chrome.tabCapture.getMediaStreamId({ targetTabId })` and creates/manages the offscreen document (`offscreen.html`) with reason `USER_MEDIA`.
  - Handles `chrome.downloads.download()` for saving `.webm` audio and `.pdf` files.
- `offscreen.html` & `offscreen.js`
  - Receives the `streamId` from `background.js`.
  - Uses `navigator.mediaDevices.getUserMedia` with `chromeMediaSource: 'tab'` and `chromeMediaSourceId: streamId`.
  - **CRITICAL (Audio Pass-through):** Route the captured audio stream through an `AudioContext` (`createMediaStreamSource` -> `audioCtx.destination`) so the user still hears the tab audio normally through the **Windows default output device** (switching headphones/speakers in Windows will work automatically).
  - Uses `MediaRecorder` with default AI-transcription-optimized preset:
    - MimeType: `audio/webm;codecs=opus`
    - Channels: 1 (Mono)
    - AudioBitsPerSecond: `48000` (48 kbps, ideal for Gemini Notebook / NotebookLM / Whisper; keep a clean constant or optional toggle for 96 kbps stereo).
  - On stop, convert recorded Blob to downloadable object URL / send trigger to download as `meeting-audio_YYYYMMDD_HHmm.webm`.
- `content.js` (Injected Floating Toolbar UI)
  - Inject UI inside a **Shadow DOM** so page CSS never interferes.
  - `position: fixed`, dark-mode friendly, draggable anywhere on screen, with a Collapse/Expand toggle button.
  - Controls on toolbar:
    1. **Record / Stop Audio** (`● Rec` / `■ Stop`) + live timer (`MM:SS`)
    2. **Capture Screen** (`📷 Capture`) + slide count badge + keyboard shortcut (`Alt + Shift + S`)
    3. **Export PDF** (`📄 PDF`)
    4. **Clear Session** (with simple confirm)
  - **Capture UX:** When capturing, temporarily hide the floating toolbar (`visibility: hidden` or `opacity: 0`) for ~80ms before calling `captureVisibleTab`, then restore it and flash a subtle border to confirm capture.
- `db.js` (IndexedDB helper)
  - Stores captured slide images sequentially inside a session store (`slides` object store with `id`, `dataUrl`, `timestamp`, `width`, `height`) so long sessions with 50–100+ slides don't exhaust RAM.
- `pdf-export.js`
  - Uses bundled offline `lib/jspdf.umd.min.js` (create a clear note or placeholder instruction on downloading `jspdf.umd.min.js` into `lib/`).
  - Builds a **Landscape PDF** matching each captured image's aspect ratio (e.g., 16:9), adds a small subtle timestamp in the bottom-right corner, and triggers download as `meeting-slides_YYYYMMDD_HHmm.pdf`.

### Important Implementation Details
- Ensure proper cleanup when recording stops or the tab closes (stop all MediaStream tracks, close `AudioContext`, close offscreen document if idle).
- Guard against double-injection of `content.js` when clicking the extension icon multiple times (toggle visibility instead of duplicating DOM).
- Include clear step-by-step instructions at the end for loading the unpacked extension in `chrome://extensions` and where to place `jspdf.umd.min.js` in `lib/`.