import type { Lecture, LibraryFolder } from "./lecture.ts";

export type LibraryCommand =
  | { kind: "save-folder"; folder: LibraryFolder; create: boolean }
  | { kind: "reorder-folder"; folderId: string }
  | { kind: "delete-folder"; folderId: string }
  | { kind: "restore-folder"; folder: LibraryFolder; lectureIds: string[] }
  | { kind: "rename-lecture"; lectureId: string; title: string }
  | { kind: "move-lectures"; lectureIds: string[]; folderId: string | null; from?: string | null }
  | { kind: "set-deleted"; lectureIds: string[]; deleted: boolean; deleteAudio?: boolean };

export type LibraryRecords = { lectures: Lecture[]; folders: LibraryFolder[] };

export type LibraryChanges = {
  lectures?: Lecture[];
  folders?: LibraryFolder[];
  deleteFolderId?: string;
  deleteAudioIds?: string[];
  undo?: LibraryCommand;
  movedToBeginning?: boolean;
};

export function applyLibraryCommand(
  records: LibraryRecords,
  command: LibraryCommand,
  activeCaptureId: string | null,
  today: string,
): LibraryChanges | undefined {
  const folders = records.folders;
  const lectures = records.lectures.filter(({ id }) => id !== activeCaptureId);

  switch (command.kind) {
    case "save-folder": {
      const name = command.folder.name.trim();
      const existing = folders.find(({ id }) => id === command.folder.id);
      if (!name || command.create === Boolean(existing)) return;
      const folder = {
        ...command.folder, name, updatedAt: today,
        createdAt: existing?.createdAt ?? command.folder.createdAt,
        order: existing?.order ?? folders.reduce((highest, folder) => Math.max(highest, folder.order ?? -1), -1) + 1,
      };
      return { folders: [folder] };
    }
    case "reorder-folder": {
      const list = [...folders].sort((a, b) => a.order - b.order);
      const index = list.findIndex(({ id }) => id === command.folderId);
      if (index < 0) return;
      const nextIndex = (index + 1) % list.length;
      const [moved] = list.splice(index, 1);
      list.splice(nextIndex, 0, moved);
      return { folders: list.map((folder, order) => ({ ...folder, order })), movedToBeginning: nextIndex === 0 };
    }
    case "delete-folder": {
      const folder = folders.find(({ id }) => id === command.folderId);
      if (!folder) return;
      const affected = lectures.filter(({ folderId }) => folderId === folder.id);
      return {
        deleteFolderId: folder.id,
        lectures: affected.map((lecture) => ({ ...lecture, folderId: null })),
        undo: { kind: "restore-folder", folder, lectureIds: affected.map(({ id }) => id) },
      };
    }
    case "restore-folder": {
      if (folders.some(({ id }) => id === command.folder.id)) return;
      const ids = new Set(command.lectureIds);
      return {
        folders: [command.folder],
        lectures: lectures.filter(({ id, folderId }) => ids.has(id) && folderId === null)
          .map((lecture) => ({ ...lecture, folderId: command.folder.id })),
      };
    }
    case "rename-lecture": {
      const title = command.title.trim();
      const lecture = lectures.find(({ id, deleted }) => id === command.lectureId && !deleted);
      if (!lecture || !title) return;
      return { lectures: [{ ...lecture, title }] };
    }
    case "move-lectures": {
      if (command.folderId !== null && !folders.some(({ id }) => id === command.folderId)) return;
      const ids = new Set(command.lectureIds);
      const affected = lectures.filter(({ id, folderId, deleted }) =>
        ids.has(id) && !deleted && folderId !== command.folderId && (command.from === undefined || folderId === command.from),
      );
      if (!affected.length) return;
      const undo = command.from === undefined ? undefined : {
        kind: "move-lectures" as const, lectureIds: affected.map(({ id }) => id), folderId: command.from, from: command.folderId,
      };
      return { lectures: affected.map((lecture) => ({ ...lecture, folderId: command.folderId })), undo };
    }
    case "set-deleted": {
      const ids = new Set(command.lectureIds);
      const affected = lectures.filter(({ id, deleted }) => ids.has(id) && Boolean(deleted) !== command.deleted);
      if (!affected.length) return;
      const lectureIds = affected.map(({ id }) => id);
      return {
        lectures: affected.map((lecture) => ({ ...lecture, deleted: command.deleted })),
        deleteAudioIds: command.deleted && command.deleteAudio ? lectureIds : undefined,
        undo: { kind: "set-deleted", lectureIds, deleted: !command.deleted },
      };
    }
  }
}
