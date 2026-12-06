import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { Button, CustomSelect, cx, EmptyState, FolderActionsDropdown, formatDate, Modal } from "../components/DashboardPrimitives";
import {
  Archive,
  BarChart,
  Bookmark,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  Clipboard,
  Code,
  Database,
  Edit3,
  Eye,
  FileText,
  Folder,
  FolderOpen,
  Globe,
  GraduationCap,
  Image,
  LayoutDashboard,
  MessageSquareText,
  MonitorPlay,
  Palette,
  Rocket,
  RotateCcw,
  Search,
  Sparkles,
  Target,
  WandSparkles,
  X,
} from "../components/Icons";
import type { Lecture, LibraryFolder } from "../core/domain/lecture";

export const folderColors = [
  { name: "JotDown Violet", value: "#6247F5" },
  { name: "Midnight Navy", value: "#22265A" },
  { name: "Teal", value: "#249B91" },
  { name: "Sky Blue", value: "#4C9BE8" },
  { name: "Warm Yellow", value: "#E3B53F" },
  { name: "Peach", value: "#E98D72" },
  { name: "Soft Gray", value: "#8D92A3" },
  { name: "Lavender", value: "#9A83E8" },
];

const primaryFolderIcons = [
  { id: "folder", label: "Folder", icon: Folder },
  { id: "code", label: "Web", icon: MonitorPlay },
  { id: "layout", label: "Design", icon: LayoutDashboard },
  { id: "database", label: "Database", icon: Database },
  { id: "study", label: "Study", icon: GraduationCap },
  { id: "notes", label: "Notes", icon: BookOpen },
  { id: "archive", label: "Archive", icon: Archive },
];

const importantFolderIcon = { id: "spark", label: "Important", icon: Sparkles };

const additionalFolderIcons = [
  { id: "document", label: "Documents", icon: FileText },
  { id: "bookmark", label: "Bookmarks", icon: Bookmark },
  { id: "calendar", label: "Schedule", icon: CalendarDays },
  { id: "checklist", label: "Checklist", icon: Clipboard },
  { id: "discussion", label: "Discussion", icon: MessageSquareText },
  { id: "writing", label: "Writing", icon: Edit3 },
  { id: "programming", label: "Programming", icon: Code },
  { id: "charts", label: "Data and Charts", icon: BarChart },
  { id: "languages", label: "Languages", icon: Globe },
  { id: "goals", label: "Goals", icon: Target },
  { id: "projects", label: "Projects", icon: Rocket },
  { id: "media", label: "Media", icon: Image },
];

export const folderIcons = [...primaryFolderIcons, importantFolderIcon, ...additionalFolderIcons];

export function FolderGlyph({ name, size = 20 }: { name: string; size?: number }) {
  const Icon = folderIcons.find((item) => item.id === name)?.icon || Folder;
  return <Icon size={size} aria-hidden="true" />;
}

function LectureSearchField({ query, onQuery, placeholder, autoFocus }: {
  query: string;
  onQuery: (value: string) => void;
  placeholder: string;
  autoFocus?: boolean;
}) {
  return (
    <div className="search-box">
      <Search size={17} aria-hidden="true" />
      <input
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder.replace(/…$/, "")}
        autoFocus={autoFocus}
      />
      {query && (
        <button type="button" onClick={() => onQuery("")} aria-label="Clear search">
          <X size={15} />
        </button>
      )}
    </div>
  );
}

export function LectureSelectionCheckbox({ title, checked, disabled, onChange }: {
  title: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <input
      className="library-recording-checkbox"
      type="checkbox"
      aria-label={`Select ${title}`}
      title={disabled ? "Finish recording to select this lecture" : undefined}
      checked={checked}
      disabled={disabled}
      onChange={(event) => onChange(event.target.checked)}
    />
  );
}

export function LibraryToolbar({
  query,
  onQuery,
  sort,
  onSort,
  placeholder,
  lectureMode = false,
  actions,
}: {
  query: string;
  onQuery: (value: string) => void;
  sort?: string;
  onSort?: (value: string) => void;
  placeholder: string;
  lectureMode?: boolean;
  actions?: ReactNode;
}) {
  return (
    <div className="library-tools library-toolbar">
      <LectureSearchField query={query} onQuery={onQuery} placeholder={placeholder} />
      {(sort !== undefined || actions) && (
        <div className="library-toolbar-actions">
          {sort !== undefined && onSort && (
            <CustomSelect
              value={sort}
              onChange={onSort}
              viewportMenu
              options={[
                { value: "updated", label: lectureMode ? "Newest Lecture" : "Recently Updated" },
                { value: "name", label: "Name" },
                ...(!lectureMode ? [{ value: "count", label: "Number of Lectures" }] : []),
              ]}
            />
          )}
          {actions}
        </div>
      )}
    </div>
  );
}

export function FolderCard({
  folder,
  lectures,
  onOpen,
  onEdit,
  onReorder,
  onDelete,
  system = false,
  preview = false,
}: {
  folder: LibraryFolder;
  lectures: Lecture[];
  onOpen?: () => void;
  onEdit?: () => void;
  onReorder?: () => void;
  onDelete?: () => void;
  system?: boolean;
  preview?: boolean;
}) {
  const description = folder.description?.trim();
  const latest =
    lectures
      .map((lecture) => lecture.date)
      .sort()
      .reverse()[0] || folder.updatedAt;
  return (
    <article
      className={cx("physical-folder", preview && "folder-preview-card")}
      style={{ "--folder-color": folder.color } as CSSProperties}
    >
      <button
        className="folder-open-area"
        onClick={onOpen}
        disabled={preview}
        aria-label={`Open ${folder.name || "folder"} folder`}
      >
        <span className="folder-tab" aria-hidden="true" />
        <span className="folder-papers" aria-hidden="true">
          <i />
          <i />
          <i>
            {lectures.slice(0, 3).map((lecture, index) => (
              <b key={lecture.id || index} style={{ width: `${72 - index * 8}%` }} />
            ))}
          </i>
        </span>
        <span className="folder-body">
          <span className="folder-accent">
            <FolderGlyph name={folder.icon} size={18} />
          </span>
          <span className="folder-copy">
            <strong>{folder.name || "New Folder"}</strong>
            {description && <span>{description}</span>}
            <small>
              {lectures.length} recorded lecture{lectures.length === 1 ? "" : "s"}
              {latest && <> · Updated {formatDate(latest)}</>}
            </small>
          </span>
        </span>
      </button>
      {!preview && !system && (
        <FolderActionsDropdown
          className="folder-menu"
          onOpen={onOpen || (() => {})}
          onEdit={onEdit || (() => {})}
          onReorder={onReorder || (() => {})}
          onDelete={onDelete || (() => {})}
        />
      )}
    </article>
  );
}

export function FolderEditorModal({
  mode,
  folder,
  onChange,
  onClose,
  onSave,
}: {
  mode: "create" | "edit";
  folder: LibraryFolder;
  onChange: (folder: LibraryFolder) => void;
  onClose: () => void;
  onSave: (folder: LibraryFolder) => void;
}) {
  const iconPickerId = useId();
  const [iconsExpanded, setIconsExpanded] = useState(() =>
    additionalFolderIcons.some((option) => option.id === folder.icon),
  );
  const renderIconOption = ({ id, label, icon: Icon }: (typeof folderIcons)[number]) => (
    <button
      key={id}
      type="button"
      onClick={() => onChange({ ...folder, icon: id })}
      title={label}
      aria-label={label}
      aria-pressed={folder.icon === id}
    >
      <Icon size={18} aria-hidden="true" />
    </button>
  );

  return (
    <Modal onClose={onClose} width="1000px">
      <div className="folder-editor">
        <div className="folder-editor-head">
          {mode === "create" ? (
            <h2>Create New Folder</h2>
          ) : (
            <>
              <span className="modal-icon"><WandSparkles size={23} /></span>
              <div>
                <h2>Customize Appearance</h2>
                <p>Make this folder easy to recognize without changing its lecture contents.</p>
              </div>
            </>
          )}
        </div>
        <div className="folder-editor-grid">
          <div className="folder-form">
            <label>
              <span>Folder Name *</span>
              <input
                value={folder.name}
                onChange={(e) => onChange({ ...folder, name: e.target.value })}
                placeholder="e.g. Midterm Review"
                autoFocus
              />
            </label>
            <label>
              <span>
                Short Description <i>Optional</i>
              </span>
              <textarea
                value={folder.description}
                onChange={(e) => onChange({ ...folder, description: e.target.value })}
                placeholder="What will you keep in this folder?"
                maxLength={80}
              />
            </label>
            <fieldset>
              <legend>Folder Color</legend>
              <div className="folder-swatches">
                {folderColors.map((color) => (
                  <button
                    key={color.name}
                    className={folder.color === color.value ? "active" : ""}
                    style={{ "--swatch": color.value } as CSSProperties}
                    onClick={() => onChange({ ...folder, color: color.value })}
                    title={color.name}
                    aria-label={color.name}
                  >
                    {folder.color === color.value && <Check size={14} />}
                  </button>
                ))}
                <label className="custom-color" title="Custom color">
                  <Palette size={15} />
                  <input
                    type="color"
                    value={folder.color}
                    onChange={(e) => onChange({ ...folder, color: e.target.value })}
                  />
                </label>
              </div>
            </fieldset>
            <fieldset>
              <legend>Folder Icon</legend>
              <div className="folder-icon-picker">
                {primaryFolderIcons.map(renderIconOption)}
                <div className="folder-icon-trigger-group">
                  {renderIconOption(importantFolderIcon)}
                  <button
                    type="button"
                    className="folder-icon-toggle"
                    aria-controls={iconPickerId}
                    aria-expanded={iconsExpanded}
                    onClick={() => setIconsExpanded((expanded) => !expanded)}
                  >
                    {iconsExpanded ? "Show Less" : "See More"}
                    <ChevronDown size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div
                id={iconPickerId}
                className={cx("folder-icon-disclosure", iconsExpanded && "is-expanded")}
                inert={!iconsExpanded}
                role="group"
                aria-label="Additional folder icons"
              >
                <div className="folder-icon-disclosure-content">
                  <div className="folder-icon-picker folder-icon-grid">
                    {additionalFolderIcons.map(renderIconOption)}
                  </div>
                </div>
              </div>
            </fieldset>
          </div>
          <div className="folder-live-preview">
            <p className="folder-preview-label">Live folder preview</p>
            <FolderCard
              folder={folder}
              lectures={[{ id: "p1" } as Lecture, { id: "p2" } as Lecture, { id: "p3" } as Lecture]}
              preview
            />
            <p>
              <Eye size={14} /> Colors are softened automatically to keep folder titles readable.
            </p>
          </div>
        </div>
        <div className="folder-editor-actions">
          {mode === "edit" && (
            <Button
              variant="ghost"
              icon={RotateCcw}
              onClick={() => onChange({ ...folder, color: folderColors[0].value, icon: "folder", description: "" })}
            >
              Restore Default Appearance
            </Button>
          )}
          <span />
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!folder.name.trim()} onClick={() => onSave(folder)}>
            {mode === "create" ? "Create Folder" : "Save Changes"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function MoveLectureModal({
  lectures,
  folders,
  onClose,
  onMove,
}: {
  lectures: Lecture[];
  folders: LibraryFolder[];
  onClose: () => void;
  onMove: (folderId: string | null) => void;
}) {
  const titleId = useId();
  const multiple = lectures.length > 1;
  const sourceFolder = !multiple && folders.find((folder) => folder.id === lectures[0]?.folderId);
  const options = folders.map((folder) => ({ value: folder.id, label: folder.name }));
  if (lectures.some((lecture) => lecture.folderId && folders.some((folder) => folder.id === lecture.folderId))) {
    options.push({ value: "recordings", label: "Recordings" });
  }
  const [destination, setDestination] = useState(sourceFolder ? sourceFolder.id : options[0]?.value);
  const selectedDestination = options.find((option) => option.value === destination);
  return (
    <Modal onClose={onClose} width="440px" labelledBy={titleId}>
      <div className="move-lecture-modal" onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}>
        <span className="modal-icon">
          <FolderOpen size={23} />
        </span>
        <h2 id={titleId}>Move to Folder</h2>
        <p>
          {multiple
            ? `Choose a destination for ${lectures.length} recordings.`
            : <>Move “{lectures[0]?.title}” without changing its transcript, slides, notes, or bookmarks.</>}
        </p>
        {options.length ? (
          <div className="mt-3 text-left">
            <span className="text-xs font-medium text-slate-700 block mb-1.5">Destination</span>
            <CustomSelect
              value={destination ?? ""}
              onChange={setDestination}
              options={options}
              className="w-full"
            />
          </div>
        ) : (
          <div className="move-empty-note">
            <Folder size={17} />
            <span>Create a folder to move recordings into.</span>
          </div>
        )}
        <div className="modal-actions">
          <Button variant="secondary" onClick={onClose} autoFocus>
            Cancel
          </Button>
          <Button
            disabled={!selectedDestination}
            onClick={() => {
              if (selectedDestination) onMove(selectedDestination.value === "recordings" ? null : selectedDestination.value);
            }}
          >
            {multiple ? "Move Lectures" : "Move Lecture"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function AddLecturesModal({ folder, lectures, folders, onClose, onMove, onCapture }: {
  folder: LibraryFolder;
  lectures: Lecture[];
  folders: LibraryFolder[];
  onClose: () => void;
  onMove: (ids: ReadonlySet<string>) => void;
  onCapture: () => void;
}) {
  const titleId = useId();
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState(() => new Set<string>());
  const search = query.trim().toLowerCase();
  const visibleLectures = lectures.filter(({ title }) => title.toLowerCase().includes(search))
    .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
  const selection = new Set(lectures.filter(({ id }) => selectedIds.has(id)).map(({ id }) => id));
  const folderNames = new Map(folders.map(({ id, name }) => [id, name]));

  return (
    <Modal onClose={onClose} width="520px" labelledBy={titleId}>
      <div className="dialog-content add-lectures-dialog" onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}>
        <h2 className="dialog-title" id={titleId}>Add Lectures</h2>
        <p className="dialog-description">Choose lectures from My Library to move to “{folder.name}”.</p>
        {lectures.length ? (
          <div className="add-lectures-picker">
            <LectureSearchField query={query} onQuery={setQuery} placeholder="Search lecture titles…" autoFocus />
            {visibleLectures.length ? (
              <ul className="add-lectures-list" aria-label="Available lectures" role="list">
                {visibleLectures.map((lecture) => {
                  const sourceFolder = lecture.folderId ? folderNames.get(lecture.folderId) : undefined;
                  return (
                    <li key={lecture.id}>
                      <label className="add-lectures-row">
                        <LectureSelectionCheckbox
                          title={lecture.title}
                          checked={selection.has(lecture.id)}
                          onChange={(checked) => setSelectedIds((current) => {
                            const next = new Set(current);
                            if (checked) next.add(lecture.id);
                            else next.delete(lecture.id);
                            return next;
                          })}
                        />
                        <span>
                          <strong>{lecture.title}</strong>
                          <small>{formatDate(lecture.date)}{sourceFolder && ` · ${sourceFolder}`}</small>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="add-lectures-no-results" role="status">No lectures match your search.</p>}
          </div>
        ) : (
          <EmptyState
            showJot
            title="No saved lectures yet"
            text="Capture your first lecture to start building your library."
            action={<Button onClick={onCapture}>Capture Lecture</Button>}
          />
        )}
        <div className="modal-actions">
          {lectures.length > 0 && <span className="add-lectures-count" role="status">{selection.size} selected</span>}
          <Button variant="secondary" onClick={onClose} autoFocus={!lectures.length}>Cancel</Button>
          <Button disabled={!selection.size} onClick={() => onMove(selection)}>Move to Folder</Button>
        </div>
      </div>
    </Modal>
  );
}
