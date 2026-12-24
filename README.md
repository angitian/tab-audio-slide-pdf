# Tab Audio & Slide-to-PDF (`tab-audio-slide-pdf`)

**Chrome Extension (Manifest V3)** สำหรับบันทึกเสียงประชุมออนไลน์เป็น **MP3** และจับภาพสไลด์รวมเป็น **PDF** จาก **ทุกเว็บไซต์** (Google Meet, Zoom Web, MS Teams Web, YouTube, เว็บสัมมนา ฯลฯ) — ทำงาน **100% Local** ในเครื่อง ไม่มี backend และไม่ส่งข้อมูลออกนอกเครื่อง

เหมาะอย่างยิ่งสำหรับนำไฟล์ **`audio.mp3` + `slides.pdf`** ไปใช้สรุปงานต่อใน **NotebookLM / Gemini Notebook** หรือ Whisper

---

## ✨ ฟีเจอร์หลัก
* **บันทึกเสียงแท็บเป็น MP3 โดยตรง:** ใช้ `AudioWorklet` + `lamejs` เลือกคุณภาพได้ (Mono 64 kbps / Stereo 128 kbps) พร้อม Audio Pass-through ให้เสียงออกหูฟัง/ลำโพงตาม Windows Default Output ปกติ
* **กันเสียงหายเมื่อ Chrome แครช:** หั่นเสียงเป็น chunk ทุก 5 วินาทีลง `IndexedDB` — หากแท็บปิดหรือเบราว์เซอร์ค้าง กู้คืนไฟล์ MP3 กลับมาได้จากหน้า History
* **Crop + Auto-Capture อัจฉริยะ:** ลากกรอบเลือกเฉพาะพื้นที่สไลด์ (ตัดหน้าคน/แชทออก) ระบบตรวจจับการเปลี่ยนเฟรมและรอให้ภาพนิ่งก่อนบันทึกอัตโนมัติ (ไม่มีภาพเบลอกลาง animation)
* **Gallery คัดรูป + Export PDF:** เปิดดูรูปสไลด์ในหน้า History ลบรูปซ้ำ/รูปเสียรายรูปก่อน Export เป็น PDF แนวนอนพร้อม timestamp
* **ชื่อไฟล์จับคู่ตามเวลาเริ่มประชุม:** `meeting-audio_YYYY-MM-DD_HH-mm.mp3` และ `meeting-slides_YYYY-MM-DD_HH-mm.pdf`

---

## 🚀 วิธีติดตั้ง (Load Unpacked)
1. Clone หรือดาวน์โหลด ZIP ของ repo นี้ลงเครื่อง
2. เปิด Chrome ไปที่ `chrome://extensions`
3. เปิด **Developer mode** (มุมขวาบน)
4. กด **Load unpacked** → เลือกโฟลเดอร์ **`capture/`** (โฟลเดอร์ที่มี `manifest.json`)
5. ปักหมุดไอคอน Extension ไว้บนแถบเครื่องมือ

> ดูคู่มือการใช้งานละเอียด โครงสร้างไฟล์ และหมายเหตุทางเทคนิคเพิ่มเติมได้ที่ [`capture/README.md`](capture/README.md)  
> ดูเอกสารออกแบบระบบได้ที่ [`capture/docs/design.md`](capture/docs/design.md)

---

## 🔒 Privacy & Compatibility
* **100% Local:** เสียง รูปภาพ และไฟล์ PDF ทั้งหมดอยู่ใน `IndexedDB` และโฟลเดอร์ `Downloads` บนเครื่องของคุณเท่านั้น ไม่มี telemetry, analytics หรือ backend ใดๆ
* **Compatibility:** ต้องใช้ **Chrome ≥ 116** (ตาม `minimum_chrome_version` ของ Manifest V3 Offscreen API)
* **ข้อควรระวัง:** กรุณาตรวจสอบกฎหมายและนโยบายขององค์กรก่อนบันทึกเสียงการประชุมที่มีบุคคลอื่นร่วมด้วย

---

## 📄 License
โค้ดของโปรเจกต์นี้อยู่ภายใต้ [MIT License](LICENSE)

Third-party libraries ที่รวมไว้ใน `capture/lib/`:
* [jsPDF](https://github.com/parallax/jsPDF) v2.5.1 — MIT (`capture/lib/LICENSES/jspdf-LICENSE.txt`)
* [lamejs](https://github.com/zhuker/lamejs) v1.2.1 — **LGPL-3.0** (`capture/lib/LICENSES/lamejs-LICENSE.txt`) ใช้งาน LAME MP3 encoder ([lame.sourceforge.net](https://lame.sourceforge.net)) โดยโหลดเป็นไฟล์แยก `lame.min.js`

---

## 🐛 แจ้งปัญหา / ข้อเสนอแนะ
เปิด Issue ได้ที่ [GitHub Issues](https://github.com/angitian/tab-audio-slide-pdf/issues)