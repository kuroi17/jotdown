import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  Button,
  cx,
  EmptyState,
  formatDate,
  RenameModal,
  RowActionsDropdown,
  SlideArtwork,
  type Toast,
} from "../components/DashboardPrimitives";
import DeleteConfirmation from "../components/DeleteConfirmation";
import BackButton from "../components/BackButton";
import { SearchResultCard } from "../components/SearchResultCard";
import {
  Bookmark,
  CalendarDays,
  Clock3,
  FileText,
  FolderOpen,
  Plus,
  Trash2,
  X,
} from "../components/Icons";
import type { Bookmark as BookmarkType, Lecture, LibraryFolder } from "../data";
import { jotdownApp } from "../composition/container";
import type { LibraryChanges, LibraryCommand } from "../core/domain/libraryOrganization";
import {
  AddLecturesModal,
  FolderCard,
  folderColors,
  FolderEditorModal,
  LectureSelectionCheckbox,
  LibraryToolbar,
  MoveLectureModal,
} from "./LibraryModals";
import type { ReviewTarget } from "./ReviewPage";

const recordingMonthFormatter = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

type LectureAction = { kind: "move" | "delete"; ids: string[]; bulk?: boolean };

const defaultSearch = { query: "", sort: "updated" };

export function LibraryPage({
  visible,
  resultsScrollRef,
  lectures,
  bookmarks,
  folders,
  openFolderId,
  onFolderChange,
  activeCaptureId,
  onOpenLecture,
  onCapture,
  onCommand,
  toast,
}: {
  visible: boolean;
  resultsScrollRef: RefObject<HTMLDivElement | null>;
  lectures: Lecture[];
  bookmarks: BookmarkType[];
  folders: LibraryFolder[];
  openFolderId: string | null;
  onFolderChange: (id: string | null) => void;
  activeCaptureId: string | null;
  onOpenLecture: (lectureId: string, slideId?: string, target?: ReviewTarget) => void;
  onCapture: () => void;
  onCommand: (command: LibraryCommand) => Promise<LibraryChanges | undefined>;
  toast: (toast: Toast) => void;
}) {
  const [searchByFolder, setSearchByFolder] = useState(() => new Map<string | null, typeof defaultSearch>());
  const [folderSort, setFolderSort] = useState("updated");
  const [libraryView, setLibraryView] = useState<"recordings" | "folders">("recordings");
  const [editor, setEditor] = useState<"create" | "edit" | null>(null);
  const [editingFolder, setEditingFolder] = useState<LibraryFolder | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[] | null>(null);
  const selectionToggleRef = useRef<HTMLButtonElement>(null);
  const addLecturesRef = useRef<HTMLButtonElement>(null);
  const [addingToFolder, setAddingToFolder] = useState<string | null>(null);
  const [lectureAction, setLectureAction] = useState<LectureAction | null>(null);
  const [renameLectureTarget, setRenameLectureTarget] = useState<Lecture | null>(null);
  const [deleteFolderTarget, setDeleteFolderTarget] = useState<LibraryFolder | null>(null);
  const { query, sort } = searchByFolder.get(openFolderId) ?? defaultSearch;

  const updateSearch = (changes: Partial<typeof defaultSearch>) => {
    setSearchByFolder((current) => {
      const next = new Map(current);
      next.set(openFolderId, { ...(current.get(openFolderId) ?? defaultSearch), ...changes });
      return next;
    });
  };
  const changeRecordingSort = (sort: string) => {
    resultsScrollRef.current?.scrollTo(0, 0);
    updateSearch({ sort });
  };

  useEffect(() => {
    setSelectedIds(null);
    setAddingToFolder(null);
  }, [openFolderId]);

  useEffect(() => {
    if (!visible) {
      setSelectedIds(null);
      setAddingToFolder(null);
    }
  }, [visible]);

  const active = useMemo(() => lectures.filter((lecture) => !lecture.deleted), [lectures]);
  const titleQuery = query.trim().toLowerCase();
  const searching = Boolean(titleQuery);
  const orderedFolders = [...folders].sort((a, b) => a.order - b.order);
  const currentFolder = folders.find((folder) => folder.id === openFolderId);
  const folderRecordings = useMemo(
    () => active.filter((lecture) => lecture.folderId === openFolderId),
    [active, openFolderId],
  );
  const unassignedRecordings = active.filter(
    (lecture) => !lecture.folderId || !folders.some((folder) => folder.id === lecture.folderId),
  );
  const searchScope = openFolderId ? folderRecordings : active;
  const visibleRecordings = (searching || openFolderId ? searchScope : unassignedRecordings)
    .filter((lecture) => lecture.title.toLowerCase().includes(titleQuery))
    .sort((a, b) =>
      sort === "name"
        ? a.title.localeCompare(b.title)
        : b.date.localeCompare(a.date) || b.id.localeCompare(a.id),
    );
  const recordingsByMonth = new Map<string, Lecture[]>();
  if (!openFolderId && !searching) {
    for (const lecture of visibleRecordings) {
      const month = lecture.date.slice(0, 7);
      const recordings = recordingsByMonth.get(month);
      if (recordings) {
        recordings.push(lecture);
      } else {
        recordingsByMonth.set(month, [lecture]);
      }
    }
  }
  const recordingMonths = [...recordingsByMonth].sort(([a], [b]) => b.localeCompare(a));

  const folderLectures = (folderId: string) =>
    active.filter((lecture) =>
      folderId === "recordings"
        ? !lecture.folderId || !folders.some((folder) => folder.id === lecture.folderId)
        : lecture.folderId === folderId,
    );

  const visibleFolders = [...orderedFolders]
    .sort((a, b) => {
      if (folderSort === "name") return a.name.localeCompare(b.name);
      if (folderSort === "count") return folderLectures(b.id).length - folderLectures(a.id).length;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  const browsingFolders = !openFolderId && libraryView === "folders" && !searching;
  const showRecordings = searching ? visibleRecordings.length > 0 : !browsingFolders;
  const canSort = browsingFolders ? visibleFolders.length > 1 : showRecordings && visibleRecordings.length > 1;
  const canSelect = showRecordings && visibleRecordings.filter(({ id }) => id !== activeCaptureId).length > 1;
  const selecting = canSelect && selectedIds !== null;
  const isSelected = (id: string) => selecting && id !== activeCaptureId && selectedIds.includes(id);
  const selected = visibleRecordings.filter(({ id }) => isSelected(id));

  useEffect(() => {
    if (!canSelect) setSelectedIds(null);
  }, [canSelect]);

  const exitSelection = () => setSelectedIds(null);
  const changeQuery = (value: string) => {
    resultsScrollRef.current?.scrollTo(0, 0);
    updateSearch({ query: value });
    setSelectedIds((ids) => ids === null ? null : []);
  };
  const closeLectureAction = () => {
    setLectureAction(null);
    exitSelection();
  };
  const lectureCheckbox = (lecture: Lecture) => (
    <label className="library-recording-select">
      <LectureSelectionCheckbox
        title={lecture.title}
        disabled={lecture.id === activeCaptureId}
        checked={isSelected(lecture.id)}
        onChange={(checked) => {
          setSelectedIds((ids) => ids && (checked ? [...ids, lecture.id] : ids.filter((id) => id !== lecture.id)));
        }}
      />
    </label>
  );
  const selectionToggle = canSelect && (
    <Button
      ref={selectionToggleRef}
      type="button"
      variant="secondary"
      className="library-selection-toggle"
      aria-expanded={selecting}
      onClick={() => setSelectedIds((ids) => ids === null ? [] : null)}
    >
      {selecting ? "Cancel" : "Select"}
    </Button>
  );
  const selectionBar = selecting && (
    <div className="library-selection-bar" role="group" aria-label="Selected recordings">
      <span role="status">{selected.length} selected</span>
      <Button
        variant="secondary"
        icon={FolderOpen}
        disabled={selected.length === 0}
        onClick={() => setLectureAction({ kind: "move", ids: selected.map(({ id }) => id), bulk: true })}
      >
        Move to Folder
      </Button>
      <Button
        variant="secondary"
        icon={Trash2}
        disabled={selected.length === 0}
        onClick={() => setLectureAction({ kind: "delete", ids: selected.map(({ id }) => id), bulk: true })}
      >
        Delete
      </Button>
      <button
        type="button"
        className="icon-btn"
        aria-label="Exit selection mode"
        title="Exit selection mode"
        onClick={() => {
          exitSelection();
          selectionToggleRef.current?.focus();
        }}
      >
        <X size={16} />
      </button>
    </div>
  );

  const startCreate = () => {
    const now = new Date().toISOString().slice(0, 10);
    setEditingFolder({
      id: `folder-${Date.now()}`,
      name: "",
      description: "",
      color: folderColors[0].value,
      icon: "folder",
      createdAt: now,
      updatedAt: now,
      order: (orderedFolders[orderedFolders.length - 1]?.order ?? -1) + 1,
    });
    setEditor("create");
  };

  const startEdit = (folder: LibraryFolder) => {
    setEditingFolder({ ...folder });
    setEditor("edit");
  };

  const saveFolder = async (folder: LibraryFolder) => {
    const create = editor === "create";
    const saved = await onCommand({ kind: "save-folder", folder, create });
    if (!saved) return;
    toast({ tone: "success", message: create ? `“${folder.name.trim()}” created and saved locally.` : "Folder appearance updated." });
    setEditor(null);
    setEditingFolder(null);
  };

  const reorderFolder = async (folder: LibraryFolder) => {
    const changes = await onCommand({ kind: "reorder-folder", folderId: folder.id });
    if (!changes) return;
    toast({
      tone: "success",
      message: `${folder.name} moved ${changes.movedToBeginning ? "to the beginning" : "one position"}.`,
    });
  };

  const confirmDeleteFolder = async (folder: LibraryFolder) => {
    const changes = await onCommand({ kind: "delete-folder", folderId: folder.id });
    if (!changes?.undo) return;
    const { undo } = changes;
    if (openFolderId === folder.id) onFolderChange(null);
    toast({
      tone: "success",
      message: changes.lectures?.length
        ? "Folder deleted. Lectures returned to Recordings."
        : "Folder deleted.",
      action: "Undo",
      onAction: () => { void onCommand(undo); },
    });
  };

  const saveRenameLecture = async (lecture: Lecture, newTitle: string) => {
    if (await onCommand({ kind: "rename-lecture", lectureId: lecture.id, title: newTitle })) {
      toast({ tone: "success", message: "Lecture renamed." });
    }
  };

  const actionLectures = lectureAction
    ? active.filter((lecture) => lectureAction.ids.includes(lecture.id) &&
        (!lectureAction.bulk || lecture.id !== activeCaptureId))
    : [];
  const actionIds = new Set(actionLectures.map(({ id }) => id));

  const moveLectures = async (folderId: string | null, ids: ReadonlySet<string>) => {
    if (!ids.size) return;
    const changes = await onCommand({ kind: "move-lectures", folderId, lectureIds: [...ids] });
    const count = changes?.lectures?.length ?? 0;
    if (!count) return;
    const destination = folders.find((folder) => folder.id === folderId)?.name || "Recordings";
    toast({
      tone: "success",
      message: count === 1
        ? `${openFolderId ? "Lecture" : "Recording"} moved to ${destination}.`
        : `${count} recordings moved to ${destination}.`,
    });
  };

  const removeFromFolder = async ({ id, folderId }: Lecture) => {
    if (!folderId) return;
    const changes = await onCommand({ kind: "move-lectures", lectureIds: [id], folderId: null, from: folderId });
    if (!changes?.undo) return;
    const { undo } = changes;
    setSelectedIds((current) => current?.filter((selectedId) => selectedId !== id) ?? null);
    toast({
      tone: "success",
      message: "Lecture removed from folder",
      action: "Undo",
      onAction: () => { void onCommand(undo); },
    });
  };

  const confirmDeleteLectures = async () => {
    const changes = await onCommand({ kind: "set-deleted", lectureIds: [...actionIds], deleted: true, deleteAudio: true });
    if (!changes?.undo) return;
    const { undo } = changes;
    const count = changes.lectures?.length ?? 0;
    toast({
      tone: "success",
      message: count === 1 ? "Lecture deleted." : `${count} lectures deleted.`,
      action: "Undo",
      onAction: () => { void onCommand(undo); },
    });
  };

  const exportLectureMarkdown = (lecture: Lecture) => {
    jotdownApp.exporting.exportLectureMarkdown(lecture, { mode: "both", bookmarks });
    toast({ tone: "success", message: "Lecture exported as Markdown (.md)." });
  };

  const exportLecturePdf = (lecture: Lecture) => {
    jotdownApp.exporting.printLecturePdf(lecture, { mode: "both", bookmarks });
  };

  const recordingActions = (lecture: Lecture, className?: string) => (
    <RowActionsDropdown
      className={className}
      onReview={() => onOpenLecture(lecture.id)}
      onEdit={() => setRenameLectureTarget(lecture)}
      onMove={() => setLectureAction({ kind: "move", ids: [lecture.id] })}
      onRemoveFromFolder={folders.some(({ id }) => id === lecture.folderId)
        ? () => removeFromFolder(lecture)
        : undefined}
      onExportPdf={() => exportLecturePdf(lecture)}
      onExportMarkdown={() => exportLectureMarkdown(lecture)}
      onDelete={() => setLectureAction({ kind: "delete", ids: [lecture.id] })}
    />
  );
  const lectureSearchResults = searching && (
    <ul className="search-result-list" aria-label="Matching lectures" role="list">
      {visibleRecordings.map((lecture) => {
        const slide = lecture.slides[0];
        const caption = slide?.transcript?.find(({ correctedText, text }) => (correctedText || text).trim());
        const snippet = slide?.points?.filter((point) => point.trim()).join(" · ") || lecture.announcement?.trim()
          || caption?.correctedText || caption?.text
          || `${lecture.slideCount} ${lecture.slideCount === 1 ? "slide" : "slides"} · ${lecture.duration}`;
        const folderName = folders.find((folder) => folder.id === lecture.folderId)?.name;
        return (
          <SearchResultCard
            key={lecture.id}
            kind="Lecture"
            lecture={lecture}
            title={lecture.title}
            slide={slide}
            timestamp={slide?.time}
            detail={<><span>{formatDate(lecture.date)}</span>{folderName && <span>{folderName}</span>}</>}
            snippet={snippet}
            terms={[titleQuery]}
            selected={isSelected(lecture.id)}
            selection={selecting && lectureCheckbox(lecture)}
            menu={recordingActions(lecture)}
            onOpen={() => onOpenLecture(lecture.id, slide?.id)}
          />
        );
      })}
    </ul>
  );

  const lectureActionModal = actionLectures.length > 0 && (
    lectureAction?.kind === "delete" ? (
      <DeleteConfirmation
        title={actionLectures.length > 1 ? `Delete ${actionLectures.length} recordings?` : "Delete this recording?"}
        description={actionLectures.length > 1
          ? "This will delete the selected recordings and their notes and slides."
          : `This will delete “${actionLectures[0].title}” and its notes and slides.`}
        onClose={closeLectureAction}
        onConfirm={confirmDeleteLectures}
      />
    ) : (
      <MoveLectureModal
        lectures={actionLectures}
        folders={orderedFolders}
        onClose={closeLectureAction}
        onMove={(folderId) => {
          void moveLectures(folderId, actionIds);
          closeLectureAction();
        }}
      />
    )
  );
  const deleteFolderModal = deleteFolderTarget && (
    <DeleteConfirmation
      title="Delete this folder?"
      description={folderLectures(deleteFolderTarget.id).length
        ? `“${deleteFolderTarget.name}” will be deleted. Its recordings will move back to Recordings.`
        : `This will delete the empty folder “${deleteFolderTarget.name}”.`}
      onClose={() => setDeleteFolderTarget(null)}
      onConfirm={() => confirmDeleteFolder(deleteFolderTarget)}
    />
  );

  const searchEmpty = searching && !showRecordings && (
    <EmptyState
      showJot
      title="No matching lectures"
      text="Try a different lecture title."
      action={<Button variant="secondary" onClick={() => changeQuery("")}>Clear search</Button>}
    />
  );

  if (openFolderId) {
    return (
      <div className="library-page results-page">
        <h1 className="sr-only">{currentFolder?.name || "Folder"}</h1>
        <div className="results-controls">
          <BackButton destination="Library" onBack={() => onFolderChange(null)} />
          <LibraryToolbar
            query={query}
            onQuery={changeQuery}
            sort={canSort ? sort : undefined}
            onSort={changeRecordingSort}
            placeholder="Search lecture titles in this folder…"
            lectureMode
            actions={selectionToggle}
          />
          {selectionBar}
        </div>
        <div className="results-scroll" ref={visible ? resultsScrollRef : undefined}>
          {visibleRecordings.length > 0 && (
            <section className="library-result-group" aria-label="Lectures">
              {searching && <h2>Lectures</h2>}
              {searching ? lectureSearchResults : <div className="document-collection">
                {visibleRecordings.map((lecture) => (
                  <article className={cx("document-card", isSelected(lecture.id) && "library-recording-selected")} key={lecture.id}>
                    {selecting && lectureCheckbox(lecture)}
                    <button className="document-open" onClick={() => onOpenLecture(lecture.id)}>
                      <span className="document-thumb">
                        {lecture.slides[0] ? (
                          <SlideArtwork slide={lecture.slides[0]} compact />
                        ) : (
                          <FileText size={24} />
                        )}
                        <i>{lecture.slideCount} slides</i>
                      </span>
                      <span className="document-copy">
                        <strong>{lecture.title}</strong>
                        <span>{formatDate(lecture.date)}</span>
                        <small>
                          <Clock3 size={12} /> {lecture.duration}
                        </small>
                        {bookmarks.some((item) => item.lectureId === lecture.id) && (
                          <em>
                            <Bookmark size={11} />
                            {bookmarks.filter((item) => item.lectureId === lecture.id).length} bookmarks
                          </em>
                        )}
                      </span>
                    </button>
                    {recordingActions(lecture, "document-menu")}
                  </article>
                ))}
              </div>}
            </section>
          )}
          {folderRecordings.length > 0 && searchEmpty}
          {folderRecordings.length === 0 && currentFolder && (
            <EmptyState
              showJot
              title="This folder is empty"
              text="Add lectures from your library to start organizing this folder."
              action={<Button ref={addLecturesRef} onClick={() => setAddingToFolder(currentFolder.id)}>Add Lectures</Button>}
            />
          )}
        </div>
        {visible && currentFolder && addingToFolder === currentFolder.id && (
          <AddLecturesModal
            folder={currentFolder}
            lectures={active.filter((lecture) => lecture.id !== activeCaptureId && lecture.folderId !== currentFolder.id)}
            folders={folders}
            onClose={() => {
              setAddingToFolder(null);
              addLecturesRef.current?.focus();
            }}
            onMove={(ids) => {
              void moveLectures(currentFolder.id, ids);
              if (query) changeQuery("");
              setAddingToFolder(null);
            }}
            onCapture={() => {
              setAddingToFolder(null);
              onCapture();
            }}
          />
        )}
        {editor && editingFolder && (
          <FolderEditorModal
            mode={editor}
            folder={editingFolder}
            onChange={setEditingFolder}
            onClose={() => setEditor(null)}
            onSave={saveFolder}
          />
        )}
        {lectureActionModal}
        {renameLectureTarget && (
          <RenameModal
            title="Rename Lecture"
            initialValue={renameLectureTarget.title}
            onClose={() => setRenameLectureTarget(null)}
            onSave={(newTitle) => saveRenameLecture(renameLectureTarget, newTitle)}
          />
        )}
        {deleteFolderModal}
      </div>
    );
  }

  const renderRecordingList = (recordings: Lecture[]) => (
    <div className="unorganized-list">
      {recordings.map((lecture) => (
        <article className={cx("unorganized-recording", isSelected(lecture.id) && "library-recording-selected")} key={lecture.id}>
          {selecting && lectureCheckbox(lecture)}
          <button type="button" className="unorganized-main" onClick={() => onOpenLecture(lecture.id)}>
            <span className="recording-icon">
              <FileText size={19} aria-hidden="true" />
            </span>
            <span className="recording-copy">
              <strong>{lecture.title}</strong>
              <small className="recording-slide-count">
                {lecture.slideCount} {lecture.slideCount === 1 ? "slide" : "slides"}
              </small>
            </span>
            <span className="recording-meta">
              <span className="recording-date">
                <CalendarDays size={13} aria-hidden="true" /> {formatDate(lecture.date)}
              </span>
              <span className="recording-duration">
                <Clock3 size={13} aria-hidden="true" /> {lecture.duration}
              </span>
            </span>
          </button>
          {recordingActions(lecture, "unorganized-menu")}
        </article>
      ))}
    </div>
  );

  return (
    <div className="library-page results-page">
      <h1 className="sr-only">My Library</h1>
      <div className="results-controls">
        <div className="library-view-switch" role="tablist" aria-label="Library view">
          <button
            className={libraryView === "recordings" ? "active" : ""}
            onClick={() => {
              setLibraryView("recordings");
              changeQuery("");
              exitSelection();
            }}
            role="tab"
            aria-selected={libraryView === "recordings"}
          >
            <FileText size={16} />
            Recordings
            <span>{unassignedRecordings.length}</span>
          </button>
          <button
            className={libraryView === "folders" ? "active" : ""}
            onClick={() => {
              setLibraryView("folders");
              changeQuery("");
              exitSelection();
            }}
            role="tab"
            aria-selected={libraryView === "folders"}
          >
            <FolderOpen size={16} />
            Folders
            <span>{folders.length}</span>
          </button>
        </div>
        <LibraryToolbar
          query={query}
          onQuery={changeQuery}
          sort={canSort ? (browsingFolders ? folderSort : sort) : undefined}
          onSort={browsingFolders ? (value) => {
            resultsScrollRef.current?.scrollTo(0, 0);
            setFolderSort(value);
          } : changeRecordingSort}
          placeholder="Search lecture titles…"
          lectureMode={!browsingFolders}
          actions={selectionToggle}
        />
        {selectionBar}
      </div>
      <div role="tabpanel" className="library-results results-scroll" ref={visible ? resultsScrollRef : undefined}>
        {showRecordings && (
          <section className={searching ? "library-result-group" : "recordings-view"} aria-label={searching ? "Lectures" : "Recordings"}>
            {searching && <h2>Lectures</h2>}
            {searching ? lectureSearchResults : recordingMonths.length ? (
              recordingMonths.map(([month, recordings]) => (
                <section className="recording-month" key={month}>
                  <h2>{recordingMonthFormatter.format(new Date(`${month}-01T00:00:00Z`))}</h2>
                  {renderRecordingList(recordings)}
                </section>
              ))
            ) : (
              <EmptyState
                showJot
                title={active.length ? "No recordings here yet" : "No recordings yet"}
                text={
                  active.length
                    ? "Find your saved recordings in the Folders tab."
                    : "Capture your first lecture with JotDown to see its slides and notes here."
                }
              />
            )}
          </section>
        )}
        {searchEmpty}
        {browsingFolders && (
          <section className="library-folder-results" aria-label="Folders">
            <div className="folder-grid">
              {visibleFolders.map((folder) => (
                <FolderCard
                  key={folder.id}
                  folder={folder}
                  lectures={folderLectures(folder.id)}
                  onOpen={() => onFolderChange(folder.id)}
                  onEdit={() => startEdit(folder)}
                  onReorder={() => reorderFolder(folder)}
                  onDelete={() => setDeleteFolderTarget(folder)}
                />
              ))}
              <button className="new-folder-tile" onClick={startCreate}>
                <span><Plus size={22} /></span>
                <strong>New Folder</strong>
                <small>Create a custom lecture collection</small>
              </button>
            </div>
          </section>
        )}
      </div>
      {editor && editingFolder && (
        <FolderEditorModal
          mode={editor}
          folder={editingFolder}
          onChange={setEditingFolder}
          onClose={() => setEditor(null)}
          onSave={saveFolder}
        />
      )}
      {lectureActionModal}
      {renameLectureTarget && (
        <RenameModal
          title="Rename Lecture"
          initialValue={renameLectureTarget.title}
          onClose={() => setRenameLectureTarget(null)}
          onSave={(newTitle) => saveRenameLecture(renameLectureTarget, newTitle)}
        />
      )}
      {deleteFolderModal}
    </div>
  );
}
