# Universal Meeting Recorder & Slide-to-PDF

Chrome Extension (Manifest V3) ที่บันทึกเสียงประชุมเป็น **MP3** และเก็บสไลด์เป็น PDF บน **ทุกเว็บไซต์**
(Google Meet, Zoom Web, MS Teams Web, YouTube, webinars ฯลฯ) — ทำงาน **100% local**
ไม่มี backend, ไม่มีการเรียก API ภายนอกตอนรันไทม์

## 🔒 Privacy

- ทำงาน **100% local** — เสียง, สไลด์ และ PDF ทั้งหมดถูกประมวลผลและเก็บในเครื่องคุณเท่านั้น
- **ไม่มี backend / ไม่มี telemetry / ไม่มีการเรียก API ภายนอกตอนรันไทม์** — ข้อมูลไม่เคยออกจากเครื่อง
- ข้อมูลเก็บใน **IndexedDB** ของเบราว์เซอร์ และไฟล์ที่ดาวน์โหลดลง **Downloads** ของคุณเอง
- ลบข้อมูลได้ตลอด: กด **🗑** ที่ toolbar เพื่อล้างเซสชันปัจจุบัน หรือลบจากหน้า **History** (📂)
  (หน้า History ยังแสดงพื้นที่ IndexedDB ที่ใช้ทั้งหมดให้ดูด้วย)

## ความเข้ากันได้ (Compatibility)

- **Chrome ≥ 116** (ตรงกับ `minimum_chrome_version` ใน `manifest.json`)

## ⚖️ หมายเหตุด้านกฎหมาย

- การบันทึกเสียง/ภาพการประชุมอาจต้องได้รับความยินยอมจากผู้เข้าร่วม ขึ้นอยู่กับกฎหมายท้องถิ่น
  และนโยบายขององค์กรของคุณ — โปรดตรวจสอบก่อนใช้งาน

## โหลด Extension (Load Unpacked — ไม่ต้อง pack)

1. เปิด `chrome://extensions`
2. เปิด **Developer mode** (มุมขวาบน)
3. กด **Load unpacked** → เลือกโฟลเดอร์ `capture/` (โฟลเดอร์ที่มี `manifest.json`)
4. ปักหมุด extension ไว้ที่แถบเครื่องมือเพื่อความสะดวก

> **ระหว่างแก้โค้ด dev:** แก้ไฟล์เสร็จ → กด **🔄 Reload** บนการ์ด extension ที่
> `chrome://extensions` (และ reload หน้าเว็บที่ inject toolbar ไปแล้ว)
>
> **ถ้าอยาก pack (.crx):** กด **Pack extension** → จะได้ `.crx` + `.pem` (private key —
> เก็บไว้ที่ปลอดภัย ถ้าหายต้องสร้าง key ใหม่) — ใช้เฉพาะตอนแจกจ่าย

## วิธีใช้

1. เปิดหน้าเว็บที่ต้องการ (ประชุม/สไลด์) → **คลิกไอคอน extension** → floating toolbar ปรากฏ
   (คลิกซ้ำ = ซ่อน/แสดง ไม่สร้างซ้ำ)
2. **● Rec** — เริ่มบันทึกเสียงเป็น **MP3** (ได้ยินเสียง tab ตามปกติผ่าน Windows default output)
   **■ Stop** — หยุดและดาวน์โหลด `audio.mp3` (อัดเป็น chunk 5 วินาทีลง IndexedDB — ทน app crash)
3. **🎯** — ลากเลือกพื้นที่สไลด์บนหน้า (ครั้งเดียว) → ทุกภาพจะถูก **crop เฉพาะบริเวณนั้น**
   ทิ้งผู้เข้าร่วมประชุม/chat ออกไป (ESC ยกเลิก, ไม่เลือก = ถ่ายทั้ง viewport)
4. **📷 Capture** — ถ่ายสไลด์ปัจจุบัน (crop ตาม region ถ้าเลือกไว้) หรือกด **Alt + Shift + S**
5. **🅰 Auto** — ถ่ายเองทุก 1 วินาทีแต่ **บันทึกเฉพาะเมื่อสไลด์เปลี่ยนจริง**
   (เปรียบเทียบเฟรม + รอให้ภาพนิ่งก่อนเก็บ — ไม่มี frame กลาง animation)
   เปิดครั้งแรกจะให้เลือกพื้นที่ก่อนเสมอ; กดซ้ำเพื่อปิด
6. **📄 PDF** — Export สไลด์ทั้งหมดเป็น PDF แนว landscape พร้อม timestamp มุมขวาล่าง
7. **📂** — เปิดหน้า **History** ดู/กู้คืนเซสชันทั้งหมด (ดูหัวข้อถัดไป)
8. **⚙64 / ⚙128** — สลับคุณภาพเสียง Mono 64 kbps ↔ Stereo 128 kbps
9. **🗑** — ล้างเซสชันปัจจุบัน (ต้องหยุดบันทึกก่อน)

> ครั้งแรกต้อง**คลิกไอคอนก่อน**เพื่อให้ได้ `activeTab` — ถ้ากด Alt+Shift+S ก่อนคลิก
> extension อาจยัง capture ไม่ได้

## หน้า History (📂)

เปิดจาก toolbar หรือ `chrome-extension://<id>/history.html`:

- รายการเซสชันทั้งหมด (ใหม่สุดก่อน) พร้อม **rename ชื่อ** ได้ตรงๆ
- **Status badge**: `Recording` (กำลังอัด) / `Completed` / `Recovered / Unfinished` (ค้างจาก crash)
- **🖼 สไลด์** — เปิด gallery ดูภาพทีละรูปและลบรูปขยะ (frame ซ้ำ/กลาง animation) ก่อน export
- **⬇️ ดาวน์โหลดเสียง** — ประกอบ `audio.mp3` จาก chunks ที่เก็บไว้ (ใช้กู้คืนเซสชันที่ค้างได้)
- **📄 Export PDF** — สร้าง PDF ต่อสไลด์ของเซสชันนั้น
- **🗑 ลบ** — ลบ session + สไลด์ + chunks (คืนพื้นที่ IndexedDB)
- ด้านบนแสดงพื้นที่ IndexedDB ที่ใช้ทั้งหมด (`navigator.storage.estimate()`)

**Crash recovery:** ถ้า Chrome/แท็บปิดกลางการบันทึก เซสชันจะถูก mark เป็น
`Recovered / Unfinished` — เปิด History แล้วกด **⬇️ ดาวน์โหลดเสียง** เพื่อเอาคลิป MP3 ที่อัดไว้กลับมา
(toolbar จะมี toast เตือน "พบงานค้างจากรอบก่อน" ให้ด้วย)

## ไฟล์ที่ดาวน์โหลด

ไฟล์ถูกบันทึกลง Downloads ตรงๆ ชื่อเป็น **วันที่-เวลาที่เริ่มบันทึกเซสชัน** (อ่านง่าย):

```
Downloads/meeting-audio_2026-12-24_14-30.mp3
Downloads/meeting-slides_2026-12-24_14-30.pdf
```

## โครงสร้างไฟล์

| ไฟล์ | หน้าที่ |
|---|---|
| `manifest.json` | MV3, permissions: activeTab, tabCapture, offscreen, downloads, scripting, storage |
| `background.js` | Service Worker: สร้าง/จัดการ session, captureVisibleTab → IndexedDB, เปิด offscreen, สั่ง `chrome.downloads.download`, เก็บ state ใน `chrome.storage.session`, mark เซสชันค้างเป็น crashed |
| `content.js` | Floating toolbar ใน Shadow DOM: บันทึก/หยุด + timer, capture + badge, 🎯 เลือกพื้นที่, 🅰 auto-capture, PDF, History, Clear, settings, ลากได้, Alt+Shift+S, กัน double-injection |
| `offscreen.html/js` | รับ streamId → `getUserMedia(chromeMediaSource:'tab')` → **AudioContext pass-through** (ได้ยินเสียงปกติ) + PCM tap → `pcm-worklet.js` → lamejs → chunk 5s ลง IndexedDB; `process-slide`: crop ตาม region + change detection |
| `pcm-worklet.js` | AudioWorklet เก็บ PCM Float32 จาก stream แล้ว postMessage ให้ lamejs encode |
| `db.js` | IndexedDB Schema v2: `sessions` / `slides` / `audioChunks` + cascade delete + `markDanglingSessionsAsCrashed()` |
| `pdf-export.js` | `exportSlidesToPdf(sessionId)` — jsPDF landscape ตาม aspect ratio + timestamp |
| `history.html/js` | หน้า Session History & Recovery (rename / download / PDF / delete / storage estimate) |
| `lib/jspdf.umd.min.js` | jsPDF v2.5.1 (bundle — ดาวน์โหลดใหม่ได้จาก `https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js`) |
| `lib/lame.min.js` | lamejs v1.2.1 MP3 encoder (bundle — ดาวน์โหลดใหม่ได้จาก `https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js`) |
| `icons/` | ไอคอน 16/48/128 (สร้างได้ใหม่: `node tools/gen-icons.js`) |
| `tools/gen-icons.js` | สคริปต์สร้าง PNG โดยไม่พึ่ง dependency |
| `.gitignore` | กันไฟล์ `.pem`/`.crx` (private key ของ extension), IDE และ OS junk ไม่ให้เข้าสู่ git |
| `LICENSE` | สัญญา MIT ของ extension นี้ |
| `docs/design.md` | เอกสารออกแบบ/สเปกต้นฉบับ (สำหรับนักพัฒนา) |
| `lib/LICENSES/` | ไฟล์ license ของ third-party libs (`lamejs-LICENSE.txt`, `jspdf-LICENSE.txt`) |

## หมายเหตุทางเทคนิค

- **เสียงเป็น MP3** (รองรับ NotebookLM/Whisper ฯลฯ): Chrome ไม่มี MP3 encoder ใน MediaRecorder
  จึงใช้ `AudioWorklet` → `lamejs` (lame.min.js pure JS ~150KB) encode เป็น chunk ~5 วินาที
  ลง IndexedDB — ไฟล์สุดท้ายประกอบจาก chunk เหล่านั้น
- **Offscreen document เข้าถึงได้เฉพาะ `chrome.runtime`** (ไม่มี `chrome.downloads`) →
  offscreen สร้าง `blob:` URL แล้วส่ง URL string ให้ service worker สั่งดาวน์โหลด
  (เลี่ยง message size limit ~64MB สำหรับประชุมยาวหลายชั่วโมง)
- **Blob URL จะถูก revoke ต่อเมื่อ `chrome.downloads.onChanged` รายงาน `complete`/`interrupted`**
  เท่านั้น — กันไฟล์พังกลางดาวน์โหลด (มี safety timeout 5 นาทีใน offscreen)
- ปิด offscreen document อัตโนมัติเมื่อว่าง (ไม่บันทึก + ไม่ export + ไม่มี download ค้าง) ~10 วิ
- เปิด offscreen ได้ครั้งละ 1 เอกสาร → งานทุกอย่าง (record/export PDF) ใช้เอกสารเดียว
  กด PDF ระหว่างกำลังบันทึกได้เลย
- **Crop + change detection ทำใน offscreen** (มี canvas จริง, SW ไม่มี `toDataURL`):
  SW ส่ง `dataUrl` → offscreen crop ตาม region (fraction ของ viewport) → เทียบ thumbnail
  96px (mean abs gray diff > 4) + รอ 2 เฟรมตรงกันก่อนบันทึก (กัน frame กลาง animation)
- **lamejs รับ bitrate เป็น kbps** (64/128) — ระวังอย่าส่ง bps (จะถูก clamp เป็น 320 kbps)
- `captureVisibleTab` `quality` ต้องเป็น **integer 0–100** (ใช้ `85`)
- บันทึกใหม่จะหยุดการบันทึกเดิมอัตโนมัติ (single recorder)

## ข้อจำกัด

- หน้า `chrome://*` และ Chrome Web Store ฉีด script ไม่ได้ (คลิกไอคอนแล้วไม่มีอะไร)
- Audio pass-through เล่นเสียง tab ผ่านลำโพง — ในห้องประชุมแนะนำใช้หูฟังกัน echo
- `captureVisibleTab` เก็บเฉพาะ viewport ปัจจุบัน (รวม scroll) — ต้องเลื่อนเองก่อน Capture
- Region เป็น fraction ของ viewport — ถ้า resize หน้าต่างกลางคันให้กด 🎯 เลือกใหม่
- อัปเกรดจาก schema v1 (ถ้ามีข้อมูลเก่า) จะถูกทิ้ง — extension ยังไม่ release จึงไม่มีข้อมูลจริง

## คำสั่งตรวจสอบ

```bash
# syntax check ทุกไฟล์ JS
for f in db.js background.js offscreen.js pdf-export.js history.js content.js tools/gen-icons.js; do node --check "$f"; done

# สร้าง icons ใหม่ (ถ้าต้องการ)
node tools/gen-icons.js
```

## Feedback / Bug Reports

พบปัญหาหรือมีข้อเสนอแนะ? เปิด Issue ได้ที่
[https://github.com/angitian/tab-audio-slide-pdf/issues](https://github.com/angitian/tab-audio-slide-pdf/issues)

## License

โค้ดของ extension นี้อยู่ภายใต้สัญญา **MIT** — ดูรายละเอียดที่ [LICENSE](LICENSE)

Third-party libraries (อยู่ในโฟลเดอร์ `lib/`):

| Library | เวอร์ชัน | License | ไฟล์ license |
|---|---|---|---|
| [jsPDF](https://github.com/parallax/jsPDF) | 2.5.1 | MIT | `lib/LICENSES/jspdf-LICENSE.txt` |
| [lamejs](https://github.com/zhuker/lamejs) | 1.2.1 | **LGPL-3.0** | `lib/LICENSES/lamejs-LICENSE.txt` |

- lamejs เป็น JavaScript port ของ **LAME** MP3 encoder ([lame.sourceforge.net](https://lame.sourceforge.net))
  โดย `lib/lame.min.js` ถูก bundle เป็นไฟล์แยกแบบไม่แก้ไข ตามเงื่อนไขของ LGPL-3.0
  (โหลดแบบ dynamic/separate file จึงไม่ทำให้ extension ทั้งหมดต้องอยู่ภายใต้ LGPL)