import {
  ArchiveIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  BackpackIcon,
  BarChartIcon,
  BellIcon,
  BlendingModeIcon,
  BookmarkFilledIcon,
  BookmarkIcon,
  CalendarIcon,
  ChatBubbleIcon,
  CheckCircledIcon,
  CheckIcon,
  ClipboardIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  CodeIcon,
  CopyIcon,
  Cross2Icon,
  DashboardIcon,
  DesktopIcon,
  DotsHorizontalIcon,
  DownloadIcon,
  ExclamationTriangleIcon,
  ExternalLinkIcon,
  EyeOpenIcon,
  FileTextIcon,
  FontBoldIcon,
  FontItalicIcon,
  GearIcon,
  GlobeIcon,
  HamburgerMenuIcon,
  ImageIcon,
  InfoCircledIcon,
  LayersIcon,
  Link2Icon,
  ListBulletIcon,
  LockClosedIcon,
  MagicWandIcon,
  MagnifyingGlassIcon,
  MixerHorizontalIcon,
  PauseIcon,
  Pencil1Icon,
  Pencil2Icon,
  PersonIcon,
  PlayIcon,
  PlusIcon,
  QuestionMarkCircledIcon,
  ReaderIcon,
  ResetIcon,
  RocketIcon,
  SquareIcon,
  TargetIcon,
  TrashIcon,
  UploadIcon,
} from "@radix-ui/react-icons";
import type { ComponentType } from "react";

export { FontBoldIcon, FontItalicIcon, Link2Icon, ListBulletIcon };

export type IconProps = {
  className?: string;
  size?: number;
  fill?: string;
  color?: string;
  "aria-hidden"?: boolean | "true" | "false";
};

function rIcon(Component: ComponentType<{ className?: string; width?: number; height?: number }>) {
  return function WrappedIcon({ className, size = 15, ...props }: IconProps) {
    return <Component width={size} height={size} className={className} {...props} />;
  };
}

function FolderIconSvg({ className, size = 15 }: { className?: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 15 15"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M1.5 3.5A1 1 0 0 1 2.5 2.5h3l1.5 2h5.5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-10a1 1 0 0 1-1-1v-8Z" />
    </svg>
  );
}

export const Search = rIcon(MagnifyingGlassIcon);
export const Bookmark = rIcon(BookmarkIcon);
export const BookmarkCheck = rIcon(BookmarkFilledIcon);
export const Clock3 = rIcon(ClockIcon);
export const DotsHorizontal = rIcon(DotsHorizontalIcon);
export const MoreHorizontal = rIcon(DotsHorizontalIcon);
export const X = rIcon(Cross2Icon);
export const ChevronDown = rIcon(ChevronDownIcon);
export const ChevronLeft = rIcon(ChevronLeftIcon);
export const ChevronRight = rIcon(ChevronRightIcon);
export const CircleHelp = rIcon(QuestionMarkCircledIcon);
export const FileText = rIcon(FileTextIcon);
export const FileDown = rIcon(DownloadIcon);
export const FileJson = rIcon(CodeIcon);
export const Download = rIcon(DownloadIcon);
export const Upload = rIcon(UploadIcon);
export const Trash2 = rIcon(TrashIcon);
export const Edit3 = rIcon(Pencil1Icon);
export const ExternalLink = rIcon(ExternalLinkIcon);
export const Eye = rIcon(EyeOpenIcon);
export const Check = rIcon(CheckIcon);
export const CheckCircle2 = rIcon(CheckCircledIcon);
export const Play = rIcon(PlayIcon);
export const Pause = rIcon(PauseIcon);
export const Settings2 = rIcon(GearIcon);
export const SlidersHorizontal = rIcon(MixerHorizontalIcon);
export const Sparkles = rIcon(MagicWandIcon);
export const WandSparkles = rIcon(MagicWandIcon);
export const Info = rIcon(InfoCircledIcon);
export const AlertCircle = rIcon(ExclamationTriangleIcon);
export const ArrowLeft = rIcon(ArrowLeftIcon);
export const ArrowRight = rIcon(ArrowRightIcon);
export const MoveRight = rIcon(ArrowRightIcon);
export const Archive = rIcon(ArchiveIcon);
export const HardDrive = rIcon(ArchiveIcon);
export const Database = rIcon(LayersIcon);
export const LayoutDashboard = rIcon(DashboardIcon);
export const MonitorPlay = rIcon(DesktopIcon);
export const Laptop = rIcon(DesktopIcon);
export const GraduationCap = rIcon(BackpackIcon);
export const BookOpen = rIcon(ReaderIcon);
export const MessageSquareText = rIcon(ChatBubbleIcon);
export const CalendarDays = rIcon(CalendarIcon);
export const Plus = rIcon(PlusIcon);
export const RotateCcw = rIcon(ResetIcon);
export const ShieldCheck = rIcon(CheckCircledIcon);
export const LockKeyhole = rIcon(LockClosedIcon);
export const Menu = rIcon(HamburgerMenuIcon);
export const Bell = rIcon(BellIcon);
export const Palette = rIcon(BlendingModeIcon);
export const UserRound = rIcon(PersonIcon);
export const Square = rIcon(SquareIcon);
export const Copy = rIcon(CopyIcon);
export const Printer = rIcon(DownloadIcon);
export const CloudOff = rIcon(Cross2Icon);
export const Highlighter = rIcon(Pencil2Icon);
export const BarChart = rIcon(BarChartIcon);
export const Clipboard = rIcon(ClipboardIcon);
export const Code = rIcon(CodeIcon);
export const Globe = rIcon(GlobeIcon);
export const Image = rIcon(ImageIcon);
export const Rocket = rIcon(RocketIcon);
export const Target = rIcon(TargetIcon);
export const Folder = rIcon(FolderIconSvg);
export const FolderOpen = rIcon(FolderIconSvg);
