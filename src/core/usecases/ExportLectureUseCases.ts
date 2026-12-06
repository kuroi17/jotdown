import {
  buildLectureMarkdown,
  buildLibraryMarkdown,
  type LectureExportOptions,
} from "../domain/exportDocument.ts";
import type { Bookmark, Lecture } from "../domain/lecture.ts";
import { serializeLibraryBackup } from "../domain/libraryBackup.ts";
import type { ExportPort } from "../ports/ExportPort.ts";
import type { LectureRepositoryPort } from "../ports/LectureRepositoryPort.ts";

export class ExportLectureUseCases {
  private readonly exporter: ExportPort;
  private readonly repo: LectureRepositoryPort;

  constructor(exporter: ExportPort, repo: LectureRepositoryPort) {
    this.exporter = exporter;
    this.repo = repo;
  }

  exportLectureMarkdown(lecture: Lecture, options: LectureExportOptions = {}): { filename: string; content: string } {
    const doc = buildLectureMarkdown(lecture, options);
    this.exporter.downloadFile(doc.filename, "text/markdown;charset=utf-8", doc.content);
    return doc;
  }

  printLecturePdf(lecture: Lecture, options: LectureExportOptions = {}): void {
    this.exporter.printLecture(lecture, options);
  }

  exportLibraryMarkdown(lectures: Lecture[]): { filename: string; content: string } {
    const doc = buildLibraryMarkdown(lectures);
    this.exporter.downloadFile(doc.filename, "text/markdown;charset=utf-8", doc.content);
    return doc;
  }

  printLibraryPdf(lectures: Lecture[], bookmarks?: Bookmark[]): void {
    this.exporter.printLibrary(lectures, bookmarks);
  }

  async downloadJsonBackup(): Promise<string> {
    const json = serializeLibraryBackup(await this.repo.readSnapshot(), new Date().toISOString());
    this.exporter.downloadFile("jotdown-backup.json", "application/json", json);
    return json;
  }
}
