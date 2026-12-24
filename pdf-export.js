/* pdf-export.js — builds a landscape PDF from a session's captured slides.
 * Exposes global `exportSlidesToPdf(sessionId)` -> Blob. Requires db.js
 * (SlidesDB) and lib/jspdf.umd.min.js (window.jspdf) to be loaded first. */

(() => {
  'use strict';

  const MAX_W = 960; // longest side target, px

  function pad2(n) { return String(n).padStart(2, '0'); }

  function formatTimestamp(ms) {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ` +
      `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  async function exportSlidesToPdf(sessionId) {
    const slides = await SlidesDB.getSlides(sessionId);
    if (!slides.length) throw new Error('ไม่มีสไลด์ในเซสชันนี้');

    const { jsPDF } = window.jspdf;
    let doc = null;

    slides.forEach((slide, i) => {
      const scale = MAX_W / slide.width;
      const w = Math.round(slide.width * scale);
      const h = Math.round(slide.height * scale);
      const orientation = w >= h ? 'landscape' : 'portrait';
      if (i === 0) {
        doc = new jsPDF({ orientation, unit: 'px', format: [w, h], compress: true });
      } else {
        doc.addPage([w, h], orientation);
      }
      doc.addImage(slide.dataUrl, 'JPEG', 0, 0, w, h);
      // subtle timestamp, bottom-right corner
      doc.setFontSize(8);
      doc.setTextColor(150, 150, 150);
      doc.text(formatTimestamp(slide.timestamp), w - 10, h - 8, { align: 'right' });
    });

    return doc.output('blob');
  }

  globalThis.exportSlidesToPdf = exportSlidesToPdf;
})();