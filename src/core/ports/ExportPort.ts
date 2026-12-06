import type { Bookmark, Lecture } from "../domain/lecture.ts";
import type { LectureExportOptions } from "../domain/exportDocument.ts";

export interface ExportPort {
  downloadFile(filename: string, mimeType: string, content: string): void;
  printLecture(lecture: Lecture, options?: LectureExportOptions): void;
  printLibrary(lectures: Lecture[], bookmarks?: Bookmark[]): void;
}
