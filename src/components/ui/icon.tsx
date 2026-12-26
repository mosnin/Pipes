"use client";

/**
 * The one icon set: Jiggicons. Every icon in Pipes is imported from here so a
 * change of set stays a one-file decision (anti-slop.md, rule 9 exception).
 *
 * The drawings are built into `@/components/jiggicons` from jiggicons.icons.json
 * by scripts/sync-jiggicons.mjs and never committed; without a licence key the
 * remaining controls render local outlines with the same runtime. A new icon is a new id in the manifest
 * and a new name below.
 *
 * Podium's sizes (docs/DESIGN.md, Iconography): 15 to 18px in navigation, 16px
 * in buttons, one icon per row. Outline by default, solid for the active row.
 * An icon inside a control moves on hover; anywhere else pass animate="none".
 * Sparkle and lightning icons are banned (tests/unit/icon-guard.test.ts).
 */
import type { JiggiconComponent, JiggiconHandle, JiggiconProps } from "jiggicons-react";

export type { JiggiconComponent, JiggiconHandle, JiggiconProps };
export type Icon = JiggiconComponent;
export type IconProps = JiggiconProps;

export {
  Add,
  Agents,
  Archive,
  Bell,
  Briefcase,
  Folder,
  Map as MapIcon,
  Saved,
  ArrowCounterclockwise,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowSort,
  ArrowUndo,
  ArrowUp,
  BookOpen,
  Bot,
  BoxMultiple,
  Branch,
  Checkmark,
  CheckmarkCircle,
  ChevronDoubleLeft,
  ChevronDoubleRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUpDown,
  Circle,
  CircleDashes,
  ClipboardBulletList,
  Clock,
  Code,
  CommentAdd,
  Copy,
  DarkTheme,
  Dashboard,
  DataBarVertical,
  Delete,
  Dismiss,
  DocumentArrowRight,
  DocumentQuestionMark,
  DocumentSearch,
  Download,
  Edit,
  ErrorCircle,
  Flowchart,
  Gauge,
  Grid,
  History,
  Info,
  Key,
  LifeRing,
  Lock,
  More,
  Navigation,
  NumberSymbol,
  Options,
  PanelLeft,
  Payment,
  People,
  Person,
  PlayCircle,
  PlugConnected,
  Pulse,
  RadioButton,
  Rocket,
  Route,
  Search,
  Send,
  ShieldCheckmark,
  SignOut,
  SpinnerArc,
  Stamp,
  Star,
  Subtract,
  Tag,
  Target,
  TaskList,
  Timer,
  Warning,
  WeatherMoon,
  WeatherSunny,
  Webhook
} from "@/components/jiggicons";
