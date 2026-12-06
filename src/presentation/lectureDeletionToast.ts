import type { Toast } from "../components/feedback";
import type { LibraryChanges, LibraryCommand } from "../core/domain/libraryOrganization";

export function lectureDeletionToast(
  message: string,
  { undo, finalize }: NonNullable<LibraryChanges["deletion"]>,
  onCommand: (command: LibraryCommand) => Promise<LibraryChanges | undefined>,
): Toast {
  return {
    message,
    tone: "success",
    action: "Undo",
    onAction: () => { void onCommand(undo); },
    onDismiss: () => { void onCommand(finalize); },
  };
}
