import type { Lecture, LibraryFolder } from "./lecture.ts";

type DeletionTarget = { lectureIds: string[]; deletionId: string };
// Give Undo time to finish in another dashboard before recovering an interrupted deletion.
const deletionRecoveryDelayMs = 60_000;

export type LibraryCommand =
  | { kind: "save-folder"; folder: LibraryFolder; create: boolean }
  | { kind: "reorder-folder"; folderId: string }
  | { kind: "delete-folder"; folderId: string }
  | { kind: "restore-folder"; folder: LibraryFolder; lectureIds: string[] }
  | { kind: "rename-lecture"; lectureId: string; title: string }
  | { kind: "move-lectures"; lectureIds: string[]; folderId: string | null; from?: string | null }
  | { kind: "delete-lectures"; lectureIds: string[] }
  | ({ kind: "restore-deleted-lectures" } & DeletionTarget)
  | ({ kind: "finalize-lecture-deletion" } & DeletionTarget)
  | { kind: "purge-expired-deletions" };

export type LibraryRecords = { lectures: Lecture[]; folders: LibraryFolder[] };

export type LibraryChanges = {
  lectures?: Lecture[];
  folders?: LibraryFolder[];
  deleteFolderId?: string;
  deleteAudioIds?: string[];
  undo?: LibraryCommand;
  deletion?: { undo: LibraryCommand; finalize: LibraryCommand };
  movedToBeginning?: boolean;
};

function clearPendingDeletion(lecture: Lecture): Lecture {
  const { pendingAudioDeletion: _, ...rest } = lecture;
  return rest;
}

function finalizeDeletions(lectures: Lecture[]): LibraryChanges | undefined {
  if (!lectures.length) return;
  return {
    lectures: lectures.map(clearPendingDeletion),
    deleteAudioIds: lectures.map(({ id }) => id),
  };
}

export function applyLibraryCommand(
  records: LibraryRecords,
  command: LibraryCommand,
  activeCaptureId: string | null,
  now: Date,
  createDeletionId: () => string,
): LibraryChanges | undefined {
  const folders = records.folders;
  const lectures = records.lectures.filter(({ id }) => id !== activeCaptureId);

  switch (command.kind) {
    case "save-folder": {
      const today = now.toISOString().slice(0, 10);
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
    case "delete-lectures": {
      const ids = new Set(command.lectureIds);
      const affected = lectures.filter(({ id, deleted }) => ids.has(id) && !deleted);
      if (!affected.length) return;
      const lectureIds = affected.map(({ id }) => id);
      const deletionId = createDeletionId();
      const pendingAudioDeletion = { id: deletionId, purgeAfter: now.getTime() + deletionRecoveryDelayMs };
      return {
        lectures: affected.map((lecture) => ({ ...lecture, deleted: true, pendingAudioDeletion })),
        deletion: {
          undo: { kind: "restore-deleted-lectures", lectureIds, deletionId },
          finalize: { kind: "finalize-lecture-deletion", lectureIds, deletionId },
        },
      };
    }
    case "restore-deleted-lectures":
    case "finalize-lecture-deletion": {
      const ids = new Set(command.lectureIds);
      const affected = lectures.filter(({ id, deleted, pendingAudioDeletion }) =>
        ids.has(id) && deleted && pendingAudioDeletion?.id === command.deletionId,
      );
      if (command.kind === "finalize-lecture-deletion") return finalizeDeletions(affected);
      if (!affected.length) return;
      return { lectures: affected.map((lecture) => ({ ...clearPendingDeletion(lecture), deleted: false })) };
    }
    case "purge-expired-deletions":
      return finalizeDeletions(lectures.filter(({ deleted, pendingAudioDeletion }) =>
        deleted && pendingAudioDeletion && pendingAudioDeletion.purgeAfter <= now.getTime(),
      ));
  }
}
