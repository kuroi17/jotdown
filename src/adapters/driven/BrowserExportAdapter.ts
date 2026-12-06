import {
  cleanPolishedHtml,
  formatSlideHeading,
  isPlaceholderPolished,
  stripHtmlToText,
  type Bookmark,
  type Lecture,
} from "../../core/domain/lecture";
import {
  formatIsoDateLabel,
  type LectureExportOptions,
} from "../../core/domain/exportDocument";
import type { ExportPort } from "../../core/ports/ExportPort";
import { printLecturePdf } from "./printLecturePdf";

export class BrowserExportAdapter implements ExportPort {
  downloadFile(filename: string, mimeType: string, content: string): void {
    const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  printLecture(lecture: Lecture, options?: LectureExportOptions): void {
    printLecturePdf(lecture, options);
  }

  printLibrary(lectures: Lecture[], _bookmarks?: Bookmark[]): void {
    const savedLectures = lectures.filter((lecture) => !lecture.deleted);
    const frame = document.createElement("iframe");
    frame.className = "settings-print-frame";
    frame.title = "JotDown Notes";
    document.body.appendChild(frame);
    const printWindow = frame.contentWindow;
    if (!printWindow) {
      frame.remove();
      return;
    }

    const doc = printWindow.document;
    doc.title = frame.title;
    const style = doc.createElement("style");
    style.textContent =
      "body{font-family:system-ui,-apple-system,sans-serif;color:#1e1b2e;line-height:1.55;max-width:780px;margin:24px auto;padding:0 16px}" +
      "h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:20px 0 6px;border-bottom:1px solid #e5e0f0;padding-bottom:4px}" +
      "small{color:#666}.seg{margin:4px 0;font-size:13px}.seg time{font-weight:700;color:#5b21b6;margin-right:6px}" +
      "hr{border:0;border-top:1px solid #ddd;margin:24px 0}";
    doc.head.append(style);

    savedLectures.forEach((lecture, idx) => {
      if (idx > 0) doc.body.append(doc.createElement("hr"));
      const h1 = doc.createElement("h1");
      h1.textContent = lecture.title;
      const dateEl = doc.createElement("small");
      dateEl.textContent = formatIsoDateLabel(lecture.date);
      doc.body.append(h1, dateEl);

      lecture.slides.forEach((slide) => {
        const h2 = doc.createElement("h2");
        h2.textContent = `${formatSlideHeading(slide)} (${slide.time})`;
        doc.body.append(h2);

        const polishedText = stripHtmlToText(cleanPolishedHtml(slide.polished));
        if (polishedText && !isPlaceholderPolished(slide.polished)) {
          const p = doc.createElement("p");
          p.textContent = polishedText;
          doc.body.append(p);
        }

        slide.transcript.forEach((entry) => {
          const row = doc.createElement("div");
          row.className = "seg";
          const time = doc.createElement("time");
          time.textContent = entry.time;
          const txt = doc.createElement("span");
          txt.textContent = `${entry.speaker}: ${entry.correctedText || entry.text}`;
          row.append(time, txt);
          doc.body.append(row);
        });
      });
    });

    const cleanup = () => frame.remove();
    printWindow.addEventListener("afterprint", cleanup, { once: true });
    printWindow.print();
    window.setTimeout(cleanup, 60000);
  }
}
