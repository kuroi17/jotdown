import { useId, useState } from "react";
import { Button, Modal } from "./DashboardPrimitives";
import type { AnnotationKind } from "../core/domain/annotations";

export default function AnnotationEditor({
  kind,
  text,
  passage,
  creating = false,
  onSave,
  onClose,
}: {
  kind: AnnotationKind;
  text: string;
  passage?: string;
  creating?: boolean;
  onSave: (text: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const titleId = useId();
  const [draft, setDraft] = useState(text);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const isNote = kind === "note";
  const valid = !isNote || Boolean(draft.trim());

  return (
    <Modal width="360px" labelledBy={titleId} onClose={saving ? undefined : onClose}>
      <form
        className="dialog-content"
        onSubmit={async (event) => {
          event.preventDefault();
          if (saving || !valid) return;
          setSaving(true);
          setError(false);
          try {
            if (await onSave(draft)) {
              onClose();
              return;
            }
          } catch {
            // Keep the current draft available to retry.
          }
          setError(true);
          setSaving(false);
        }}
      >
        <h2 id={titleId} className="dialog-title">
          {creating ? (isNote ? "Add Note" : "Add Bookmark") : (isNote ? "Edit quick note" : "Edit bookmark note")}
        </h2>
        {passage && <blockquote className="annotation-passage">{passage}</blockquote>}
        <textarea
          className="dialog-field"
          aria-label={isNote ? "Quick note" : "Bookmark note"}
          placeholder={isNote ? "Add a description…" : "What makes this moment important?"}
          rows={3}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          readOnly={saving}
          autoFocus
        />
        {error && <p className="bookmark-note-error" role="alert">
          {creating && !isNote ? "Could not save the bookmark. Try again." : "Could not save the note. Try again."}
        </p>}
        <div className="modal-actions">
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" disabled={saving || !valid}>{creating && !isNote ? "Save Bookmark" : "Save Note"}</Button>
        </div>
      </form>
    </Modal>
  );
}
