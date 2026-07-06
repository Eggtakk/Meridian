import { useState, useMemo, useRef, useEffect } from "react";
import { motion } from "motion/react";
import {
  Home, CalendarDays, Search, Settings, Plus, ChevronLeft, ChevronRight,
  Clock, Bell, X, Trash2, Sun, Moon, User, Tag, Check,
  Repeat, FileText, ChevronDown, ArrowLeft, Edit2, GripVertical, Merge, ListChecks
} from "lucide-react";
import {
  format, startOfMonth, endOfMonth, startOfWeek, endOfWeek,
  eachDayOfInterval, isSameDay, isSameMonth, addMonths, subMonths,
  addWeeks, subWeeks, addDays, subDays, addYears, isToday, isBefore, isAfter,
  parseISO, differenceInCalendarDays
} from "date-fns";
import { supabase, supabaseConfigured } from "../lib/supabase";

// ─── Types ────────────────────────────────────────────────────────────────────

type AppScreen = "splash" | "login" | "app";
type ActiveTab = "home" | "calendar" | "search" | "categories" | "settings";
type CalView = "month" | "week" | "day";

interface Category {
  id: string;
  name: string;
  color: string;
  emoji: string;
  parentId?: string; // present only for a single level of nesting (child categories)
}

interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

interface CalEvent {
  id: string;
  title: string;
  date: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  allDay: boolean;
  categoryId: string;
  notes?: string;
  reminder?: string;
  repeat?: string;
  repeatUntil?: string; // last date the recurrence is allowed to land on; unset = repeats indefinitely
  seriesId?: string;    // set only on a *generated* recurrence occurrence — points back to the real stored event's id
  checklist?: ChecklistItem[];
  // Per-occurrence checklist completion for recurring events, keyed by that
  // occurrence's date (yyyy-MM-dd) then by checklist item id. Without this,
  // every occurrence would share one checklist state — checking something off
  // this week would also check it off for every other week.
  checklistDone?: Record<string, Record<string, boolean>>;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const HOUR_HEIGHT = 56;
const DAY_START = 6;
const DAY_END = 22;
const PRIMARY = "#5D94FD";
const ACCENT = "#FEE4B3";
const REMINDER_OPTIONS = ["None", "5 minutes", "15 minutes", "30 minutes", "1 hour", "1 day"];
const REPEAT_OPTIONS = ["Never", "Daily", "Weekly", "Monthly", "Yearly"];
// Soft, calm palette in the spirit of the primary/secondary brand colors — avoids
// saturated "dashboard" hues so the category picker still reads as calm & minimal.
const PALETTE = [
  "#5D94FD", "#B3CDFE", "#9AE6B4", "#A7D8D0", "#FDE68A",
  "#FEE4B3", "#F5B8B0", "#F4B8D6", "#D6BCFA", "#B8C4D9",
  "#C9D6C0", "#E2C9A0",
];

// ─── Sample Data ──────────────────────────────────────────────────────────────

const INIT_CATEGORIES: Category[] = [
  { id: "work",     name: "Work",     color: "#5D94FD", emoji: "💼" },
  { id: "personal", name: "Personal", color: "#B3CDFE", emoji: "🌟" },
  { id: "health",   name: "Health",   color: "#9AE6B4", emoji: "💪" },
  { id: "fitness",  name: "Fitness",  color: "#C9D6C0", emoji: "🏋️", parentId: "health" },
  { id: "social",   name: "Social",   color: "#F5B8B0", emoji: "🎉" },
  { id: "learning", name: "Learning", color: "#FDE68A", emoji: "📚" },
];

const INIT_EVENTS: CalEvent[] = [
  { id: "1",  title: "Team Standup",          date: "2026-07-05", startTime: "09:00", endTime: "09:30", allDay: false, categoryId: "work",     notes: "Daily sync — engineering team" },
  { id: "2",  title: "Gym Session",            date: "2026-07-05", startTime: "07:00", endTime: "08:00", allDay: false, categoryId: "health" },
  { id: "3",  title: "Lunch with Sara",        date: "2026-07-05", startTime: "12:30", endTime: "13:30", allDay: false, categoryId: "social",   notes: "Catch up at Nobu" },
  { id: "4",  title: "Project Review",         date: "2026-07-05", startTime: "15:00", endTime: "16:00", allDay: false, categoryId: "work" },
  { id: "5",  title: "Read: Atomic Habits",    date: "2026-07-05", startTime: "21:00", endTime: "22:00", allDay: false, categoryId: "learning" },
  { id: "6",  title: "Yoga Class",             date: "2026-07-06", startTime: "08:00", endTime: "09:00", allDay: false, categoryId: "health" },
  { id: "7",  title: "Design Sprint",          date: "2026-07-07", startTime: "10:00", endTime: "17:00", allDay: false, categoryId: "work" },
  { id: "8",  title: "Morning Run",            date: "2026-07-08", startTime: "06:30", endTime: "07:30", allDay: false, categoryId: "health" },
  { id: "9",  title: "Dentist Appointment",    date: "2026-07-09", startTime: "14:00", endTime: "15:00", allDay: false, categoryId: "health",   reminder: "1 hour" },
  { id: "10", title: "Book Club",              date: "2026-07-10", startTime: "19:00", endTime: "21:00", allDay: false, categoryId: "learning" },
  { id: "11", title: "Coffee with Jamie",      date: "2026-07-11", startTime: "10:00", endTime: "11:00", allDay: false, categoryId: "social" },
  { id: "12", title: "Birthday Party — Alex",  date: "2026-07-12", allDay: true, categoryId: "social" },
  { id: "13", title: "Q3 Planning",            date: "2026-07-14", startTime: "09:00", endTime: "12:00", allDay: false, categoryId: "work" },
  { id: "14", title: "Flight to NYC",          date: "2026-07-15", startTime: "08:00", endTime: "11:00", allDay: false, categoryId: "personal", notes: "Terminal B, Gate 22" },
  { id: "15", title: "React Workshop",         date: "2026-07-16", startTime: "10:00", endTime: "16:00", allDay: false, categoryId: "learning" },
  { id: "16", title: "Dinner with Parents",    date: "2026-07-18", startTime: "19:00", endTime: "21:30", allDay: false, categoryId: "social" },
  { id: "17", title: "Annual Review",          date: "2026-07-22", startTime: "11:00", endTime: "12:00", allDay: false, categoryId: "work" },
  { id: "18", title: "Vacation starts",        date: "2026-07-28", allDay: true, categoryId: "personal" },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

const uid = () => Math.random().toString(36).slice(2, 11);

// Real authentication now lives in Supabase (email + password, hashed and
// verified server-side — not just a local device lock like before). Signing
// in on any device with the same account restores the same account_id, which
// is what lets the cloud sync below find the right data.

// Local cache of the signed-in account's data — used for an instant paint on
// load and as an offline fallback when there's no network. The Supabase
// `user_data` table (keyed by account id) is the real source of truth once
// signed in; see the sync effect in App() further down.
const EVENTS_KEY = "meridian_events";
const CATEGORIES_KEY = "meridian_categories";
const DARK_MODE_KEY = "meridian_dark_mode";
const NOTIFS_KEY = "meridian_notifs_enabled";

function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function saveJSON(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

const parseTimeMins = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

const fmtTime = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
};

// True when `day` falls anywhere within an event's date → endDate span (inclusive).
const isEventOnDay = (e: CalEvent, day: Date) => {
  const ds = format(day, "yyyy-MM-dd");
  return ds >= e.date && ds <= (e.endDate || e.date);
};

const eventsForDay = (events: CalEvent[], day: Date) => {
  return events.filter(e => isEventOnDay(e, day)).sort((a, b) => {
    if (a.allDay && !b.allDay) return -1;
    if (!a.allDay && b.allDay) return 1;
    return (a.startTime || "").localeCompare(b.startTime || "");
  });
};

const greeting = (d: Date) => {
  const h = d.getHours();
  if (h < 5)  return { text: "Good night",      emoji: "🌙" };
  if (h < 12) return { text: "Good morning",     emoji: "☀️" };
  if (h < 18) return { text: "Good afternoon",   emoji: "🌤️" };
  return         { text: "Good evening",     emoji: "🌆" };
};

// ─── Recurrence expansion ──────────────────────────────────────────────────────
//
// Events are stored once (with a `repeat` rule and optional `repeatUntil` stop
// date) — they are never duplicated in state. Whenever a screen needs to show a
// date range, it calls expandEvents() to materialize the individual occurrences
// that fall inside that range. The very first occurrence keeps the event's real
// id/object so editing, deleting, and dragging it behaves exactly like a normal
// event. Every later occurrence is a lightweight copy tagged with `seriesId`
// pointing back to the real event, since editing/dragging a single future
// occurrence isn't supported — clicking one opens the real (series) event.
function firstOccurrenceOnOrAfter(base: Date, rangeStart: Date, repeat: string): Date {
  if (!isBefore(base, rangeStart)) return base;
  let candidate = base;
  switch (repeat) {
    case "Daily":
      return addDays(base, differenceInCalendarDays(rangeStart, base));
    case "Weekly": {
      const weeks = Math.floor(differenceInCalendarDays(rangeStart, base) / 7);
      candidate = addWeeks(base, Math.max(0, weeks));
      while (isBefore(candidate, rangeStart)) candidate = addWeeks(candidate, 1);
      return candidate;
    }
    case "Monthly": {
      const months = (rangeStart.getFullYear() - base.getFullYear()) * 12 + (rangeStart.getMonth() - base.getMonth());
      candidate = addMonths(base, Math.max(0, months - 1));
      while (isBefore(candidate, rangeStart)) candidate = addMonths(candidate, 1);
      return candidate;
    }
    case "Yearly": {
      const years = rangeStart.getFullYear() - base.getFullYear();
      candidate = addYears(base, Math.max(0, years - 1));
      while (isBefore(candidate, rangeStart)) candidate = addYears(candidate, 1);
      return candidate;
    }
    default:
      return base;
  }
}

// Computes the checklist as it should appear for one specific occurrence date
// of a recurring event. `checklistDone` (keyed by occurrence date, then item
// id) is the source of truth once an occurrence has been touched; before
// that, the anchor occurrence (the event's own stored date) falls back to
// whatever was saved directly on the template — every other occurrence
// starts fresh/unchecked instead of inheriting anyone else's progress.
function checklistForOccurrence(ev: CalEvent, occurrenceDate: string, isAnchor: boolean): ChecklistItem[] | undefined {
  if (!ev.checklist) return undefined;
  const overrides = ev.checklistDone?.[occurrenceDate];
  return ev.checklist.map(item => ({
    ...item,
    done: overrides ? (overrides[item.id] ?? false) : (isAnchor ? item.done : false),
  }));
}

// Builds the object EventDetail should actually render for a clicked
// occurrence — correct date/end date and correct per-occurrence checklist —
// without touching the real stored event (which keeps its own anchor date so
// editing/deleting still applies to the whole series, not just one occurrence).
function occurrenceDisplayEvent(ev: CalEvent, occurrenceDate: string): CalEvent {
  if (!ev.repeat || ev.repeat === "Never") return ev;
  const isAnchor = occurrenceDate === ev.date;
  const durationDays = ev.endDate ? differenceInCalendarDays(parseISO(ev.endDate), parseISO(ev.date)) : 0;
  return {
    ...ev,
    date: occurrenceDate,
    endDate: durationDays > 0 ? format(addDays(parseISO(occurrenceDate), durationDays), "yyyy-MM-dd") : undefined,
    checklist: checklistForOccurrence(ev, occurrenceDate, isAnchor),
  };
}

function expandEvents(events: CalEvent[], rangeStart: Date, rangeEnd: Date): CalEvent[] {
  const out: CalEvent[] = [];
  for (const ev of events) {
    if (!ev.repeat || ev.repeat === "Never") {
      out.push(ev);
      continue;
    }
    const base = parseISO(ev.date);
    const durationDays = ev.endDate ? differenceInCalendarDays(parseISO(ev.endDate), base) : 0;
    const seriesEnd = ev.repeatUntil ? parseISO(ev.repeatUntil) : addYears(rangeEnd, 2);
    const genEnd = isBefore(seriesEnd, rangeEnd) ? seriesEnd : rangeEnd;

    let cursor = firstOccurrenceOnOrAfter(base, rangeStart, ev.repeat);
    let guard = 0;
    while (!isAfter(cursor, genEnd) && guard < 400) {
      const occEnd = durationDays > 0 ? addDays(cursor, durationDays) : cursor;
      if (!isBefore(occEnd, rangeStart) && !isAfter(cursor, rangeEnd)) {
        const dateStr = format(cursor, "yyyy-MM-dd");
        const isAnchor = isSameDay(cursor, base);
        out.push({
          ...ev,
          id: isAnchor ? ev.id : `${ev.id}::${dateStr}`,
          seriesId: isAnchor ? undefined : ev.id,
          date: dateStr,
          endDate: durationDays > 0 ? format(occEnd, "yyyy-MM-dd") : undefined,
          checklist: checklistForOccurrence(ev, dateStr, isAnchor),
        });
      }
      switch (ev.repeat) {
        case "Daily":   cursor = addDays(cursor, 1); break;
        case "Weekly":  cursor = addWeeks(cursor, 1); break;
        case "Monthly": cursor = addMonths(cursor, 1); break;
        case "Yearly":  cursor = addYears(cursor, 1); break;
        default: guard = 400; break;
      }
      guard++;
    }
  }
  return out;
}

// ─── Toggle ───────────────────────────────────────────────────────────────────

function Toggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      className="w-11 h-6 rounded-full transition-all relative flex-shrink-0"
      style={{ backgroundColor: on ? PRIMARY : "var(--switch-background)" }}
    >
      <span
        className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-all"
        style={{ left: on ? "calc(100% - 22px)" : "2px" }}
      />
    </button>
  );
}

// ─── Dropdown (minimal, borderless — replaces native <select>) ──────────────

function Dropdown({
  value, options, labels, onChange, align = "right",
}: {
  value: string;
  options: string[];
  labels?: Record<string, string>;
  onChange: (v: string) => void;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  return (
    <div ref={ref} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        className="flex items-center gap-1 text-sm font-medium transition-colors"
        style={{ color: "var(--muted-foreground)" }}
      >
        {labels?.[value] ?? value}
        <ChevronDown size={13} style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform 0.15s" }} />
      </button>
      {open && (
        <div
          className="absolute top-full mt-1.5 z-30 rounded-2xl shadow-lg border py-1 min-w-[150px] overflow-hidden"
          style={{ backgroundColor: "var(--popover)", borderColor: "var(--border)", [align]: 0 } as React.CSSProperties}
        >
          {options.map(opt => (
            <button
              key={opt}
              type="button"
              onClick={() => { onChange(opt); setOpen(false); }}
              className="w-full text-left px-3.5 py-2 text-sm flex items-center justify-between gap-3 transition-colors"
              style={{ color: opt === value ? PRIMARY : "var(--popover-foreground)", fontWeight: opt === value ? 700 : 500 }}
              onMouseEnter={e => (e.currentTarget.style.backgroundColor = "var(--muted)")}
              onMouseLeave={e => (e.currentTarget.style.backgroundColor = "transparent")}
            >
              {labels?.[opt] ?? opt}
              {opt === value && <Check size={13} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── CategoryChip ─────────────────────────────────────────────────────────────

function CategoryChip({
  cat, selected, onClick,
}: { cat: Category; selected?: boolean; onClick?: () => void }) {
  return (
    <button
      onClick={onClick}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all flex-shrink-0"
      style={{
        backgroundColor: selected ? cat.color + "30" : "var(--muted)",
        color: selected ? cat.color : "var(--muted-foreground)",
        outline: selected ? `1.5px solid ${cat.color}60` : "none",
      }}
    >
      <span>{cat.emoji}</span>
      <span>{cat.name}</span>
      {selected && <Check size={10} />}
    </button>
  );
}

// ─── ChecklistProgress ────────────────────────────────────────────────────────
// Shown only on the Home screen's Today/Upcoming rows and the Calendar screen's
// selected-day agenda — everywhere else stays clutter-free per design.

function ChecklistProgress({ checklist }: { checklist: ChecklistItem[] }) {
  const done = checklist.filter(i => i.done).length;
  const total = checklist.length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <div className="mt-1.5 flex items-center gap-2">
      <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: "var(--muted)" }}>
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: PRIMARY }} />
      </div>
      <span className="text-[10px] font-semibold flex-shrink-0" style={{ color: "var(--muted-foreground)" }}>{pct}%</span>
    </div>
  );
}

// ─── EventRow ─────────────────────────────────────────────────────────────────

function EventRow({
  event, cat, onClick, compact, showProgress,
}: { event: CalEvent; cat?: Category; onClick: () => void; compact?: boolean; showProgress?: boolean }) {
  const color = cat?.color || PRIMARY;
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-3 text-left rounded-2xl border transition-all hover:shadow-sm active:scale-[0.99]"
      style={{
        padding: compact ? "10px 12px" : "12px 14px",
        backgroundColor: "var(--card)",
        borderColor: "var(--border)",
      }}
    >
      <div className="w-1 self-stretch rounded-full flex-shrink-0" style={{ backgroundColor: color }} />
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-sm truncate flex items-center gap-1.5" style={{ color: "var(--foreground)" }}>
          {event.title}
          {event.repeat && event.repeat !== "Never" && <Repeat size={10} className="flex-shrink-0" style={{ color: "var(--muted-foreground)" }} />}
          {event.reminder && <Bell size={10} className="flex-shrink-0" style={{ color: "var(--accent-foreground)" }} />}
        </p>
        <p className="text-xs mt-0.5" style={{ color: "var(--muted-foreground)" }}>
          {event.allDay ? "All day" : event.startTime ? fmtTime(event.startTime) : ""}
          {!event.allDay && event.endTime ? ` – ${fmtTime(event.endTime)}` : ""}
          {event.endDate ? ` · until ${format(parseISO(event.endDate), "MMM d")}` : ""}
        </p>
        {showProgress && event.checklist && event.checklist.length > 0 && (
          <ChecklistProgress checklist={event.checklist} />
        )}
      </div>
      {cat && (
        <span
          className="text-xs px-2 py-0.5 rounded-full font-medium flex-shrink-0"
          style={{ backgroundColor: color + "20", color }}
        >
          {cat.emoji}
        </span>
      )}
    </button>
  );
}

// ─── MiniCalendar (shared date picker) ───────────────────────────────────────

function MiniCalendar({
  value, onChange, events,
}: { value: string; onChange: (d: string) => void; events?: CalEvent[] }) {
  const [month, setMonth] = useState(() => startOfMonth(value ? parseISO(value) : new Date()));
  const days = eachDayOfInterval({ start: startOfWeek(month), end: endOfWeek(endOfMonth(month)) });
  const expanded = useMemo(
    () => (events ? expandEvents(events, days[0], days[days.length - 1]) : undefined),
    [events, days[0]?.getTime(), days[days.length - 1]?.getTime()]
  );

  return (
    <div className="rounded-2xl overflow-hidden p-3" style={{ backgroundColor: "var(--muted)" }}>
      <div className="flex items-center justify-between mb-3">
        <button onClick={() => setMonth(m => subMonths(m, 1))} className="p-1 rounded-lg hover:bg-white/20 transition-colors">
          <ChevronLeft size={15} style={{ color: "var(--foreground)" }} />
        </button>
        <span className="text-sm font-semibold" style={{ color: "var(--foreground)" }}>
          {format(month, "MMMM yyyy")}
        </span>
        <button onClick={() => setMonth(m => addMonths(m, 1))} className="p-1 rounded-lg hover:bg-white/20 transition-colors">
          <ChevronRight size={15} style={{ color: "var(--foreground)" }} />
        </button>
      </div>
      <div className="grid grid-cols-7 mb-1">
        {["S","M","T","W","T","F","S"].map((d, i) => (
          <span key={i} className="text-center text-[10px] font-semibold py-1" style={{ color: "var(--muted-foreground)" }}>{d}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-px">
        {days.map((day, i) => {
          const ds = format(day, "yyyy-MM-dd");
          const sel = ds === value;
          const tod = isToday(day);
          const inM = isSameMonth(day, month);
          const hasEv = expanded?.some(e => isEventOnDay(e, day));
          return (
            <button
              key={i}
              onClick={() => onChange(ds)}
              className="aspect-square flex flex-col items-center justify-center rounded-full text-xs font-medium transition-all relative"
              style={{
                backgroundColor: sel ? PRIMARY : tod && !sel ? PRIMARY + "15" : undefined,
                color: sel ? "#fff" : tod ? PRIMARY : inM ? "var(--foreground)" : "var(--muted-foreground)",
                opacity: inM ? 1 : 0.3,
              }}
            >
              {format(day, "d")}
              {hasEv && !sel && (
                <span className="absolute bottom-0.5 w-1 h-1 rounded-full" style={{ backgroundColor: PRIMARY }} />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ─── EventModal ───────────────────────────────────────────────────────────────

interface EventModalProps {
  event: CalEvent | null;
  initialDate: Date;
  categories: Category[];
  events: CalEvent[];
  onSave: (e: CalEvent) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

function EventModal({ event, initialDate, categories, events, onSave, onDelete, onClose }: EventModalProps) {
  const [title,      setTitle]      = useState(event?.title || "");
  const [allDay,     setAllDay]     = useState(event?.allDay ?? true);
  const [date,       setDate]       = useState(event?.date || format(initialDate, "yyyy-MM-dd"));
  const [startTime,  setStartTime]  = useState(event?.startTime || "09:00");
  const [endTime,    setEndTime]    = useState(event?.endTime || "10:00");
  const [catId,      setCatId]      = useState(event?.categoryId || categories[0]?.id || "");
  const [notes,      setNotes]      = useState(event?.notes || "");
  const [checklist,  setChecklist]  = useState<ChecklistItem[]>(event?.checklist || []);
  const [newItemText, setNewItemText] = useState("");
  const [reminder,   setReminder]   = useState(event?.reminder || "None");
  const [repeat,       setRepeat]       = useState(event?.repeat || "Never");
  const [repeatUntil,  setRepeatUntil]  = useState(event?.repeatUntil || "");
  const [showRepeatCal, setShowRepeatCal] = useState(false);
  const [showCal,    setShowCal]    = useState(false);
  const [isRange,    setIsRange]    = useState(!!event?.endDate);
  const [endDate,    setEndDate]    = useState(event?.endDate || "");
  const [showEndCal, setShowEndCal] = useState(false);

  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => { setTimeout(() => titleRef.current?.focus(), 100); }, []);

  const save = () => {
    if (!title.trim()) return;
    onSave({
      id: event?.id || uid(),
      title: title.trim(),
      date,
      endDate:  isRange && endDate && endDate > date ? endDate : undefined,
      allDay,
      startTime: allDay ? undefined : startTime,
      endTime:   allDay ? undefined : endTime,
      categoryId: catId,
      notes:    notes.trim() || undefined,
      checklist: checklist.length > 0 ? checklist : undefined,
      reminder: reminder !== "None" ? reminder : undefined,
      repeat:   repeat !== "Never" ? repeat : undefined,
      repeatUntil: repeat !== "Never" && repeatUntil ? repeatUntil : undefined,
    });
    onClose();
  };

  const addChecklistItem = () => {
    if (!newItemText.trim()) return;
    setChecklist(prev => [...prev, { id: uid(), text: newItemText.trim(), done: false }]);
    setNewItemText("");
  };
  const toggleChecklistItem = (id: string) => {
    setChecklist(prev => prev.map(i => (i.id === id ? { ...i, done: !i.done } : i)));
  };
  const removeChecklistItem = (id: string) => {
    setChecklist(prev => prev.filter(i => i.id !== id));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <motion.div
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        className="absolute inset-0 bg-black/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <motion.div
        initial={{ y: "100%", opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: "100%", opacity: 0 }}
        transition={{ type: "spring", stiffness: 380, damping: 38 }}
        className="relative w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[90vh] overflow-y-auto"
        style={{ backgroundColor: "var(--background)" }}
        onClick={e => e.stopPropagation()}
      >
        {/* Handle */}
        <div className="flex justify-center pt-3 sm:hidden">
          <div className="w-10 h-1 rounded-full" style={{ backgroundColor: "var(--border)" }} />
        </div>

        <div className="px-5 pt-3 pb-8">
          {/* Header */}
          <div className="flex items-center justify-between mb-5">
            <button
              onClick={onClose}
              className="p-2 -ml-2 rounded-full transition-colors"
              style={{ color: "var(--muted-foreground)" }}
              onMouseEnter={e => (e.currentTarget.style.backgroundColor = "var(--muted)")}
              onMouseLeave={e => (e.currentTarget.style.backgroundColor = "transparent")}
            >
              <X size={18} />
            </button>
            <h2 className="font-semibold text-sm" style={{ color: "var(--foreground)" }}>
              {event ? "Edit Event" : "New Event"}
            </h2>
            <div className="flex items-center gap-2">
              {event && (
                <button
                  onClick={() => { onDelete(event.id); onClose(); }}
                  className="p-2 rounded-full text-red-400 transition-colors"
                  style={{ color: "#f87171" }}
                >
                  <Trash2 size={15} />
                </button>
              )}
              <button
                onClick={save}
                disabled={!title.trim()}
                className="px-4 py-1.5 rounded-full text-xs font-bold text-white transition-all disabled:opacity-40"
                style={{ backgroundColor: PRIMARY }}
              >
                Save
              </button>
            </div>
          </div>

          {/* Title */}
          <input
            ref={titleRef}
            value={title}
            onChange={e => setTitle(e.target.value)}
            onKeyDown={e => e.key === "Enter" && save()}
            placeholder="Event name"
            className="w-full text-xl font-bold bg-transparent border-none outline-none mb-6"
            style={{ color: "var(--foreground)" }}
          />

          {/* All-day */}
          <div className="flex items-center justify-between py-3 border-b" style={{ borderColor: "var(--border)" }}>
            <div className="flex items-center gap-3">
              <Sun size={17} style={{ color: "var(--muted-foreground)" }} />
              <span className="text-sm font-medium" style={{ color: "var(--foreground)" }}>All Day</span>
            </div>
            <Toggle on={allDay} onToggle={() => setAllDay(v => !v)} />
          </div>

          {/* Date */}
          <div className="py-3 border-b" style={{ borderColor: "var(--border)" }}>
            <button
              onClick={() => setShowCal(v => !v)}
              className="w-full flex items-center justify-between"
            >
              <div className="flex items-center gap-3">
                <CalendarDays size={17} style={{ color: "var(--muted-foreground)" }} />
                <span className="text-sm font-medium" style={{ color: "var(--foreground)" }}>
                  {date ? format(parseISO(date), "EEEE, MMMM d") : "Select date"}
                </span>
              </div>
              <ChevronDown
                size={15}
                className="transition-transform"
                style={{ color: "var(--muted-foreground)", transform: showCal ? "rotate(180deg)" : "none" }}
              />
            </button>
            {showCal && (
              <div className="mt-3">
                <MiniCalendar
                  value={date}
                  onChange={d => {
                    setDate(d);
                    setShowCal(false);
                    if (isRange && endDate && endDate < d) setEndDate(d);
                  }}
                  events={events}
                />
              </div>
            )}

            {/* End date — Notion-style optional range, off by default */}
            {!isRange ? (
              <button
                onClick={() => { setIsRange(true); setEndDate(date); }}
                className="mt-3 flex items-center gap-1.5 text-xs font-bold pl-8"
                style={{ color: PRIMARY }}
              >
                <Plus size={12} /> End Date
              </button>
            ) : (
              <div className="mt-3 pl-8">
                <div className="w-full flex items-center justify-between">
                  <button
                    onClick={() => setShowEndCal(v => !v)}
                    className="flex-1 flex items-center gap-3 text-left min-w-0"
                  >
                    <span className="text-xs font-bold flex-shrink-0" style={{ color: "var(--muted-foreground)" }}>until</span>
                    <span className="text-sm font-medium truncate" style={{ color: "var(--foreground)" }}>
                      {endDate ? format(parseISO(endDate), "EEEE, MMMM d") : "Select end date"}
                    </span>
                  </button>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      onClick={() => { setIsRange(false); setEndDate(""); setShowEndCal(false); }}
                      className="p-1 rounded-full"
                      style={{ color: "var(--muted-foreground)" }}
                    >
                      <X size={13} />
                    </button>
                    <ChevronDown
                      size={15}
                      className="transition-transform"
                      style={{ color: "var(--muted-foreground)", transform: showEndCal ? "rotate(180deg)" : "none" }}
                    />
                  </div>
                </div>
                {showEndCal && (
                  <div className="mt-3">
                    <MiniCalendar value={endDate || date} onChange={d => { setEndDate(d); setShowEndCal(false); }} events={events} />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Time */}
          {!allDay && (
            <div className="flex items-center gap-3 py-3 border-b" style={{ borderColor: "var(--border)" }}>
              <Clock size={17} style={{ color: "var(--muted-foreground)" }} />
              <div className="flex items-center gap-2 flex-1">
                <input
                  type="time" value={startTime} onChange={e => setStartTime(e.target.value)}
                  className="flex-1 rounded-xl px-3 py-2 text-sm font-medium outline-none"
                  style={{ backgroundColor: "var(--muted)", color: "var(--foreground)" }}
                />
                <span className="text-xs" style={{ color: "var(--muted-foreground)" }}>→</span>
                <input
                  type="time" value={endTime} onChange={e => setEndTime(e.target.value)}
                  className="flex-1 rounded-xl px-3 py-2 text-sm font-medium outline-none"
                  style={{ backgroundColor: "var(--muted)", color: "var(--foreground)" }}
                />
              </div>
            </div>
          )}

          {/* Category */}
          <div className="py-3 border-b" style={{ borderColor: "var(--border)" }}>
            <div className="flex items-center gap-3 mb-3">
              <Tag size={17} style={{ color: "var(--muted-foreground)" }} />
              <span className="text-sm font-medium" style={{ color: "var(--foreground)" }}>Category</span>
            </div>
            <div className="flex flex-wrap gap-2 pl-8">
              {categories.map(cat => (
                <CategoryChip key={cat.id} cat={cat} selected={cat.id === catId} onClick={() => setCatId(cat.id)} />
              ))}
            </div>
          </div>

          {/* Notes */}
          <div className="py-3 border-b" style={{ borderColor: "var(--border)" }}>
            <div className="flex items-start gap-3">
              <FileText size={17} className="mt-0.5" style={{ color: "var(--muted-foreground)" }} />
              <textarea
                value={notes} onChange={e => setNotes(e.target.value)}
                placeholder="Add notes..."
                rows={2}
                className="flex-1 bg-transparent text-sm outline-none resize-none"
                style={{ color: "var(--foreground)" }}
              />
            </div>
          </div>

          {/* Checklist */}
          <div className="py-3 border-b" style={{ borderColor: "var(--border)" }}>
            <div className="flex items-center gap-3 mb-3">
              <ListChecks size={17} style={{ color: "var(--muted-foreground)" }} />
              <span className="text-sm font-medium" style={{ color: "var(--foreground)" }}>Checklist</span>
              {checklist.length > 0 && (
                <span className="text-xs ml-auto" style={{ color: "var(--muted-foreground)" }}>
                  {checklist.filter(i => i.done).length}/{checklist.length}
                </span>
              )}
            </div>
            <div className="space-y-2 pl-8">
              {checklist.map(item => (
                <div key={item.id} className="flex items-center gap-2">
                  <button
                    onClick={() => toggleChecklistItem(item.id)}
                    className="w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0 transition-all"
                    style={{ borderColor: item.done ? PRIMARY : "var(--border)", backgroundColor: item.done ? PRIMARY : "transparent" }}
                  >
                    {item.done && <Check size={12} className="text-white" />}
                  </button>
                  <span
                    className="flex-1 text-sm truncate"
                    style={{
                      color: item.done ? "var(--muted-foreground)" : "var(--foreground)",
                      textDecoration: item.done ? "line-through" : "none",
                    }}
                  >
                    {item.text}
                  </span>
                  <button onClick={() => removeChecklistItem(item.id)} className="p-0.5 flex-shrink-0" style={{ color: "var(--muted-foreground)" }}>
                    <X size={13} />
                  </button>
                </div>
              ))}
              <div className="flex items-center gap-2">
                <div className="w-5 h-5 rounded-md border flex-shrink-0" style={{ borderColor: "var(--border)" }} />
                <input
                  value={newItemText}
                  onChange={e => setNewItemText(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && addChecklistItem()}
                  placeholder="Add item..."
                  className="flex-1 bg-transparent text-sm outline-none"
                  style={{ color: "var(--foreground)" }}
                />
                <button onClick={addChecklistItem} disabled={!newItemText.trim()} className="p-0.5 flex-shrink-0 disabled:opacity-30" style={{ color: PRIMARY }}>
                  <Plus size={15} />
                </button>
              </div>
            </div>
          </div>

          {/* Reminder */}
          <div className="flex items-center justify-between py-3 border-b" style={{ borderColor: "var(--border)" }}>
            <div className="flex items-center gap-3">
              <div className="w-7 h-7 rounded-full flex items-center justify-center" style={{ backgroundColor: "var(--accent)" }}>
                <Bell size={13} style={{ color: "var(--accent-foreground)" }} />
              </div>
              <span className="text-sm font-medium" style={{ color: "var(--foreground)" }}>Reminder</span>
            </div>
            <Dropdown value={reminder} options={REMINDER_OPTIONS} onChange={setReminder} />
          </div>

          {/* Repeat */}
          <div className={repeat !== "Never" ? "py-3 border-b" : "py-3"} style={{ borderColor: "var(--border)" }}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Repeat size={17} style={{ color: "var(--muted-foreground)" }} />
                <span className="text-sm font-medium" style={{ color: "var(--foreground)" }}>Repeat</span>
              </div>
              <Dropdown
                value={repeat}
                options={REPEAT_OPTIONS}
                onChange={v => { setRepeat(v); if (v === "Never") setRepeatUntil(""); }}
              />
            </div>
          </div>

          {/* Repeat until — only relevant once a recurrence is chosen */}
          {repeat !== "Never" && (
            <div className="py-3 pl-8">
              <div className="w-full flex items-center justify-between">
                <button
                  onClick={() => setShowRepeatCal(v => !v)}
                  className="flex-1 flex items-center gap-3 text-left min-w-0"
                >
                  <span className="text-xs font-semibold flex-shrink-0" style={{ color: "var(--muted-foreground)" }}>Ends</span>
                  <span className="text-sm font-medium truncate" style={{ color: "var(--foreground)" }}>
                    {repeatUntil ? format(parseISO(repeatUntil), "MMM d, yyyy") : "Never"}
                  </span>
                </button>
                <div className="flex items-center gap-1 flex-shrink-0">
                  {repeatUntil && (
                    <button
                      onClick={() => { setRepeatUntil(""); setShowRepeatCal(false); }}
                      className="p-1 rounded-full"
                      style={{ color: "var(--muted-foreground)" }}
                    >
                      <X size={13} />
                    </button>
                  )}
                  <ChevronDown
                    size={15}
                    className="transition-transform"
                    style={{ color: "var(--muted-foreground)", transform: showRepeatCal ? "rotate(180deg)" : "none" }}
                  />
                </div>
              </div>
              {showRepeatCal && (
                <div className="mt-3">
                  <MiniCalendar value={repeatUntil || date} onChange={d => { setRepeatUntil(d); setShowRepeatCal(false); }} events={events} />
                </div>
              )}
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}

// ─── EventDetail ──────────────────────────────────────────────────────────────

function EventDetail({
  event, categories, onEdit, onDelete, onClose, onToggleChecklistItem,
}: {
  event: CalEvent; categories: Category[]; onEdit: () => void; onDelete: (id: string) => void; onClose: () => void;
  onToggleChecklistItem: (itemId: string) => void;
}) {
  const cat = categories.find(c => c.id === event.categoryId);
  const color = cat?.color || PRIMARY;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <motion.div
        initial={{ y: 48, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
        transition={{ type: "spring", stiffness: 380, damping: 38 }}
        className="relative w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden"
        style={{ backgroundColor: "var(--background)" }}
      >
        <div className="h-1.5" style={{ backgroundColor: color }} />
        <div className="px-5 py-5">
          <div className="flex items-start justify-between mb-4">
            <div className="flex-1 pr-4">
              <h2 className="text-xl font-bold leading-tight" style={{ color: "var(--foreground)" }}>{event.title}</h2>
              {cat && (
                <div className="flex items-center gap-1.5 mt-2">
                  <span className="text-sm">{cat.emoji}</span>
                  <span className="text-sm font-semibold" style={{ color }}>{cat.name}</span>
                </div>
              )}
            </div>
            <button onClick={onClose} className="p-1.5 rounded-full" style={{ color: "var(--muted-foreground)" }}>
              <X size={16} />
            </button>
          </div>

          <div className="space-y-3 mb-5">
            <div className="flex items-center gap-3 text-sm" style={{ color: "var(--foreground)" }}>
              <CalendarDays size={15} style={{ color: "var(--muted-foreground)" }} />
              {event.endDate
                ? `${format(parseISO(event.date), "MMM d")} – ${format(parseISO(event.endDate), "MMM d, yyyy")}`
                : format(parseISO(event.date), "EEEE, MMMM d, yyyy")}
            </div>
            {event.allDay ? (
              <div className="flex items-center gap-3 text-sm" style={{ color: "var(--foreground)" }}>
                <Sun size={15} style={{ color: "var(--muted-foreground)" }} />
                All day
              </div>
            ) : event.startTime ? (
              <div className="flex items-center gap-3 text-sm" style={{ color: "var(--foreground)" }}>
                <Clock size={15} style={{ color: "var(--muted-foreground)" }} />
                {fmtTime(event.startTime)}{event.endTime ? ` – ${fmtTime(event.endTime)}` : ""}
              </div>
            ) : null}
            {event.reminder && (
              <div className="flex items-center gap-3 text-sm" style={{ color: "var(--foreground)" }}>
                <Bell size={15} style={{ color: "var(--accent-foreground)" }} />
                {event.reminder} before
              </div>
            )}
            {event.repeat && (
              <div className="flex items-center gap-3 text-sm" style={{ color: "var(--foreground)" }}>
                <Repeat size={15} style={{ color: "var(--muted-foreground)" }} />
                {event.repeat}
                {event.repeatUntil && ` until ${format(parseISO(event.repeatUntil), "MMM d, yyyy")}`}
              </div>
            )}
            {event.notes && (
              <div className="flex items-start gap-3 text-sm">
                <FileText size={15} className="mt-0.5" style={{ color: "var(--muted-foreground)" }} />
                <p style={{ color: "var(--muted-foreground)" }}>{event.notes}</p>
              </div>
            )}
          </div>

          {event.checklist && event.checklist.length > 0 && (
            <div className="mb-5">
              <div className="flex items-center gap-3 mb-2">
                <ListChecks size={15} style={{ color: "var(--muted-foreground)" }} />
                <span className="text-sm font-semibold" style={{ color: "var(--foreground)" }}>Checklist</span>
              </div>
              <div className="space-y-1.5 pl-7">
                {event.checklist.map(item => (
                  <button
                    key={item.id}
                    onClick={() => onToggleChecklistItem(item.id)}
                    className="w-full flex items-center gap-2 text-left"
                  >
                    <span
                      className="w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0 transition-all"
                      style={{ borderColor: item.done ? color : "var(--border)", backgroundColor: item.done ? color : "transparent" }}
                    >
                      {item.done && <Check size={12} className="text-white" />}
                    </span>
                    <span
                      className="flex-1 text-sm truncate"
                      style={{
                        color: item.done ? "var(--muted-foreground)" : "var(--foreground)",
                        textDecoration: item.done ? "line-through" : "none",
                      }}
                    >
                      {item.text}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex gap-2">
            <button
              onClick={() => { onDelete(event.id); onClose(); }}
              className="flex-1 py-3 rounded-2xl text-sm font-semibold"
              style={{ backgroundColor: "#fef2f2", color: "#ef4444" }}
            >
              Delete
            </button>
            <button
              onClick={onEdit}
              className="flex-1 py-3 rounded-2xl text-sm font-bold text-white"
              style={{ backgroundColor: PRIMARY }}
            >
              Edit
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

// ─── HomeScreen ───────────────────────────────────────────────────────────────

function HomeScreen({
  events, categories, onEventClick, onAddEvent,
}: {
  events: CalEvent[]; categories: Category[];
  onEventClick: (e: CalEvent) => void; onAddEvent: (d?: Date) => void;
}) {
  const now = new Date();
  // Repeating events are stored once — expand them across the relevant window
  // so "Today" and "Upcoming" actually surface their future occurrences.
  const todayEvents = useMemo(() => eventsForDay(expandEvents(events, now, now), now), [events]);
  const upcoming = useMemo(() => {
    const rangeStart = addDays(now, 1);
    const rangeEnd = addDays(now, 365);
    const todayStr = format(now, "yyyy-MM-dd");
    return expandEvents(events, rangeStart, rangeEnd)
      .filter(e => e.date > todayStr)
      .sort((a, b) => a.date.localeCompare(b.date) || (a.startTime || "").localeCompare(b.startTime || ""))
      .slice(0, 6);
  }, [events]);

  return (
    <div className="flex flex-col gap-6 px-4 sm:px-6 pb-28 w-full max-w-xl mx-auto">
      {/* Greeting */}
      <div className="pt-8 pb-1">
        <p className="text-xs font-bold uppercase tracking-widest mb-1" style={{ color: "var(--muted-foreground)" }}>
          {format(now, "EEEE, MMMM d")}
        </p>
        <h1 className="text-3xl font-bold tracking-tight" style={{ color: "var(--foreground)" }}>
          {greeting(now).text} {greeting(now).emoji}
        </h1>
      </div>

      {/* Today */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold" style={{ color: "var(--foreground)" }}>Today</h2>
          <button
            onClick={() => onAddEvent(now)}
            className="text-xs font-bold px-3 py-1.5 rounded-full"
            style={{ backgroundColor: PRIMARY + "15", color: PRIMARY }}
          >
            + Add
          </button>
        </div>
        {todayEvents.length === 0 ? (
          <div className="text-center py-10 rounded-3xl border" style={{ borderColor: "var(--border)", color: "var(--muted-foreground)" }}>
            <CalendarDays size={30} className="mx-auto mb-2 opacity-20" />
            <p className="text-sm">No events today — enjoy!</p>
          </div>
        ) : (
          <div className="space-y-2">
            {todayEvents.map(ev => (
              <EventRow key={ev.id} event={ev} cat={categories.find(c => c.id === ev.categoryId)} onClick={() => onEventClick(ev)} showProgress />
            ))}
          </div>
        )}
      </div>

      {/* Upcoming */}
      {upcoming.length > 0 && (
        <div>
          <h2 className="text-base font-bold mb-3" style={{ color: "var(--foreground)" }}>Upcoming</h2>
          <div className="space-y-2">
            {upcoming.map(ev => {
              const cat = categories.find(c => c.id === ev.categoryId);
              return (
                <button
                  key={ev.id}
                  onClick={() => onEventClick(ev)}
                  className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl border text-left transition-all hover:shadow-sm"
                  style={{ backgroundColor: "var(--card)", borderColor: "var(--border)" }}
                >
                  <div className="flex-shrink-0 w-11 text-center">
                    <p className="text-[10px] font-bold uppercase tracking-wide" style={{ color: "var(--muted-foreground)" }}>
                      {format(parseISO(ev.date), "MMM")}
                    </p>
                    <p className="text-xl font-bold leading-none mt-0.5" style={{ color: "var(--foreground)" }}>
                      {format(parseISO(ev.date), "d")}
                    </p>
                  </div>
                  <div className="w-px h-8 rounded-full" style={{ backgroundColor: "var(--border)" }} />
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm truncate" style={{ color: "var(--foreground)" }}>{ev.title}</p>
                    <p className="text-xs mt-0.5" style={{ color: "var(--muted-foreground)" }}>
                      {ev.allDay ? "All day" : ev.startTime ? fmtTime(ev.startTime) : ""}
                    </p>
                    {ev.checklist && ev.checklist.length > 0 && <ChecklistProgress checklist={ev.checklist} />}
                  </div>
                  {cat && <span className="text-base flex-shrink-0">{cat.emoji}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── MonthView ────────────────────────────────────────────────────────────────

function MonthView({
  events, categories, selectedDate, onDateSelect, onEventClick, month, onMonthChange, onEventMove,
}: {
  events: CalEvent[]; categories: Category[]; selectedDate: Date;
  onDateSelect: (d: Date) => void; onEventClick: (e: CalEvent) => void;
  month: Date; onMonthChange: (m: Date) => void;
  onEventMove: (id: string, newDate: string) => void;
}) {
  const days = eachDayOfInterval({ start: startOfWeek(startOfMonth(month)), end: endOfWeek(endOfMonth(month)) });
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverDs, setDragOverDs] = useState<string | null>(null);
  // Materialize recurrence occurrences that fall within the visible month grid.
  const expanded = useMemo(() => expandEvents(events, days[0], days[days.length - 1]), [events, month]);

  return (
    <div className="flex flex-col flex-1 overflow-hidden px-2 pb-4">
      {/* Nav */}
      <div className="flex items-center justify-between px-2 py-3">
        <button onClick={() => onMonthChange(subMonths(month, 1))} className="p-2 rounded-xl transition-colors" style={{ color: "var(--foreground)" }}
          onMouseEnter={e => (e.currentTarget.style.backgroundColor = "var(--muted)")}
          onMouseLeave={e => (e.currentTarget.style.backgroundColor = "transparent")}
        >
          <ChevronLeft size={18} />
        </button>
        <h2 className="font-bold" style={{ color: "var(--foreground)" }}>{format(month, "MMMM yyyy")}</h2>
        <button onClick={() => onMonthChange(addMonths(month, 1))} className="p-2 rounded-xl transition-colors" style={{ color: "var(--foreground)" }}
          onMouseEnter={e => (e.currentTarget.style.backgroundColor = "var(--muted)")}
          onMouseLeave={e => (e.currentTarget.style.backgroundColor = "transparent")}
        >
          <ChevronRight size={18} />
        </button>
      </div>

      {/* Day labels */}
      <div className="grid grid-cols-7 mb-1">
        {["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(d => (
          <span key={d} className="text-center text-[10px] font-bold uppercase tracking-wide py-1" style={{ color: "var(--muted-foreground)" }}>{d}</span>
        ))}
      </div>

      {/* Grid */}
      <div className="grid grid-cols-7 flex-1 gap-px auto-rows-fr" style={{ gridTemplateRows: `repeat(${Math.ceil(days.length / 7)}, minmax(0, 1fr))` }}>
        {days.map((day, i) => {
          const ds = format(day, "yyyy-MM-dd");
          const dayEvs = expanded.filter(e => isEventOnDay(e, day));
          const sel = isSameDay(day, selectedDate);
          const tod = isToday(day);
          const inM = isSameMonth(day, month);
          const isDragOver = dragOverDs === ds;
          return (
            <div
              key={i}
              onClick={() => onDateSelect(day)}
              onDragOver={e => { e.preventDefault(); if (dragOverDs !== ds) setDragOverDs(ds); }}
              onDragLeave={() => setDragOverDs(prev => (prev === ds ? null : prev))}
              onDrop={e => {
                e.preventDefault();
                if (draggingId) onEventMove(draggingId, ds);
                setDraggingId(null);
                setDragOverDs(null);
              }}
              className="rounded-xl cursor-pointer flex flex-col min-h-0 transition-all p-0.5"
              style={{
                backgroundColor: isDragOver ? PRIMARY + "22" : sel ? PRIMARY + "12" : undefined,
                opacity: inM ? 1 : 0.35,
                outline: isDragOver ? `1.5px dashed ${PRIMARY}` : "none",
              }}
            >
              <div className="flex justify-center py-1">
                <span
                  className="w-6 h-6 flex items-center justify-center rounded-full text-xs font-bold transition-all"
                  style={{
                    backgroundColor: tod ? PRIMARY : undefined,
                    color: tod ? "#fff" : sel ? PRIMARY : "var(--foreground)",
                    fontWeight: tod ? 700 : undefined,
                  }}
                >
                  {format(day, "d")}
                </span>
              </div>
              <div className="flex-1 overflow-hidden space-y-0.5 px-0.5 pb-1">
                {dayEvs.slice(0, 2).map(ev => {
                  const cat = categories.find(c => c.id === ev.categoryId);
                  const color = cat?.color || PRIMARY;
                  return (
                    <div
                      key={ev.id}
                      draggable={!ev.seriesId}
                      onDragStart={e => { e.stopPropagation(); e.dataTransfer.effectAllowed = "move"; setDraggingId(ev.id); }}
                      onDragEnd={() => { setDraggingId(null); setDragOverDs(null); }}
                      onClick={e => { e.stopPropagation(); onEventClick(ev); }}
                      className={`w-full rounded text-[10px] px-1 py-px truncate font-semibold leading-tight ${ev.seriesId ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"}`}
                      style={{ backgroundColor: color + "25", color, opacity: draggingId === ev.id ? 0.4 : 1 }}
                    >
                      {ev.title}
                    </div>
                  );
                })}
                {dayEvs.length > 2 && (
                  <p className="text-[10px] px-1 font-medium" style={{ color: "var(--muted-foreground)" }}>
                    +{dayEvs.length - 2} more
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── WeekView ─────────────────────────────────────────────────────────────────

function WeekView({
  events, categories, selectedDate, onDateSelect, onEventClick, week, onWeekChange, onEventMove,
}: {
  events: CalEvent[]; categories: Category[]; selectedDate: Date;
  onDateSelect: (d: Date) => void; onEventClick: (e: CalEvent) => void;
  week: Date; onWeekChange: (w: Date) => void;
  onEventMove: (id: string, newDate: string, newStart?: string, newEnd?: string) => void;
}) {
  const ws = startOfWeek(week);
  const weekDays = eachDayOfInterval({ start: ws, end: endOfWeek(ws) });
  const hours = Array.from({ length: DAY_END - DAY_START }, (_, i) => i + DAY_START);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  useEffect(() => { if (scrollRef.current) scrollRef.current.scrollTop = (8 - DAY_START) * HOUR_HEIGHT; }, []);
  // Materialize recurrence occurrences that fall within the visible week.
  const expanded = useMemo(() => expandEvents(events, ws, endOfWeek(ws)), [events, week]);

  const evStyle = (ev: CalEvent) => {
    const s = parseTimeMins(ev.startTime || "00:00");
    const e = parseTimeMins(ev.endTime || "01:00");
    return {
      top: Math.max(0, (s - DAY_START * 60)) * (HOUR_HEIGHT / 60),
      height: Math.max(24, (e - s) * (HOUR_HEIGHT / 60)),
    };
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>, day: Date) => {
    e.preventDefault();
    if (!draggingId) return;
    const dragged = events.find(ev => ev.id === draggingId);
    if (!dragged) { setDraggingId(null); return; }
    const rect = e.currentTarget.getBoundingClientRect();
    const offsetY = e.clientY - rect.top;
    let minutesFromStart = Math.round((offsetY / HOUR_HEIGHT) * 60 / 15) * 15;
    minutesFromStart = Math.max(0, Math.min(minutesFromStart, (DAY_END - DAY_START) * 60 - 15));
    const startTotal = DAY_START * 60 + minutesFromStart;
    const durMin = dragged.startTime && dragged.endTime
      ? Math.max(15, parseTimeMins(dragged.endTime) - parseTimeMins(dragged.startTime))
      : 60;
    const endTotal = startTotal + durMin;
    const toHHMM = (t: number) => `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
    onEventMove(draggingId, format(day, "yyyy-MM-dd"), toHHMM(startTotal), toHHMM(endTotal));
    setDraggingId(null);
  };

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      {/* Nav */}
      <div className="flex items-center justify-between px-4 py-3 flex-shrink-0">
        <button onClick={() => onWeekChange(subWeeks(week, 1))} className="p-2 rounded-xl" style={{ color: "var(--foreground)" }}>
          <ChevronLeft size={18} />
        </button>
        <span className="text-sm font-bold" style={{ color: "var(--foreground)" }}>
          {format(ws, "MMM d")} – {format(endOfWeek(ws), "MMM d, yyyy")}
        </span>
        <button onClick={() => onWeekChange(addWeeks(week, 1))} className="p-2 rounded-xl" style={{ color: "var(--foreground)" }}>
          <ChevronRight size={18} />
        </button>
      </div>

      {/* Day headers */}
      <div className="grid flex-shrink-0 border-b" style={{ gridTemplateColumns: "2.5rem repeat(7, 1fr)", borderColor: "var(--border)" }}>
        <div />
        {weekDays.map((day, i) => {
          const sel = isSameDay(day, selectedDate);
          const tod = isToday(day);
          return (
            <button key={i} onClick={() => onDateSelect(day)} className="flex flex-col items-center py-2 gap-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wide" style={{ color: "var(--muted-foreground)" }}>{format(day, "EEE")}</span>
              <span
                className="w-7 h-7 flex items-center justify-center rounded-full text-sm font-bold transition-all"
                style={{
                  backgroundColor: sel ? PRIMARY : tod ? PRIMARY + "15" : undefined,
                  color: sel ? "#fff" : tod ? PRIMARY : "var(--foreground)",
                }}
              >
                {format(day, "d")}
              </span>
            </button>
          );
        })}
      </div>

      {/* All-day row */}
      <div className="grid flex-shrink-0 py-1 border-b" style={{ gridTemplateColumns: "2.5rem repeat(7, 1fr)", borderColor: "var(--border)", minHeight: 28 }}>
        <div className="text-[10px] flex items-center justify-center" style={{ color: "var(--muted-foreground)" }}>all</div>
        {weekDays.map((day, i) => (
          <div key={i} className="px-0.5 space-y-px">
            {eventsForDay(expanded, day).filter(e => e.allDay).map(ev => {
              const cat = categories.find(c => c.id === ev.categoryId);
              const color = cat?.color || PRIMARY;
              return (
                <div key={ev.id} onClick={() => onEventClick(ev)}
                  className="text-[10px] rounded px-1 py-px truncate font-semibold cursor-pointer"
                  style={{ backgroundColor: color + "25", color }}
                >
                  {ev.title}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {/* Time grid */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto" style={{ scrollbarWidth: "none" }}>
        <div className="relative" style={{ display: "grid", gridTemplateColumns: "2.5rem repeat(7, 1fr)", height: (DAY_END - DAY_START) * HOUR_HEIGHT }}>
          {/* Hour labels */}
          <div className="relative col-span-1">
            {hours.map((h, i) => (
              <div key={h} className="absolute right-2 text-[10px] font-semibold" style={{ top: i * HOUR_HEIGHT - 7, color: "var(--muted-foreground)" }}>
                {h === 12 ? "12p" : h > 12 ? `${h - 12}p` : `${h}a`}
              </div>
            ))}
          </div>

          {/* Day columns */}
          {weekDays.map((day, di) => (
            <div
              key={di}
              className="relative border-l"
              style={{ borderColor: "var(--border)" }}
              onDragOver={e => e.preventDefault()}
              onDrop={e => handleDrop(e, day)}
            >
              {hours.map((_, i) => (
                <div key={i} className="absolute w-full border-t" style={{ top: i * HOUR_HEIGHT, borderColor: "var(--border)" }} />
              ))}
              {eventsForDay(expanded, day).filter(e => !e.allDay && e.startTime).map(ev => {
                const cat = categories.find(c => c.id === ev.categoryId);
                const color = cat?.color || PRIMARY;
                const { top, height } = evStyle(ev);
                return (
                  <div
                    key={ev.id}
                    draggable={!ev.seriesId}
                    onDragStart={e => { e.dataTransfer.effectAllowed = "move"; setDraggingId(ev.id); }}
                    onDragEnd={() => setDraggingId(null)}
                    onClick={() => onEventClick(ev)}
                    className={`absolute left-0.5 right-0.5 rounded-lg px-1.5 py-1 overflow-hidden z-10 transition-all hover:opacity-90 ${ev.seriesId ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"}`}
                    style={{ top, height, backgroundColor: color + "22", borderLeft: `2.5px solid ${color}`, opacity: draggingId === ev.id ? 0.4 : 1 }}
                  >
                    <p className="text-[10px] font-bold truncate leading-tight" style={{ color }}>{ev.title}</p>
                    {height > 32 && <p className="text-[10px] opacity-60 leading-tight" style={{ color }}>{fmtTime(ev.startTime!)}</p>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── DayView ──────────────────────────────────────────────────────────────────

function DayView({
  events, categories, selectedDate, onDateSelect, onEventClick, onEventMove,
}: {
  events: CalEvent[]; categories: Category[]; selectedDate: Date;
  onDateSelect: (d: Date) => void; onEventClick: (e: CalEvent) => void;
  onEventMove: (id: string, newDate: string, newStart?: string, newEnd?: string) => void;
}) {
  // Materialize recurrence occurrences that fall on the visible day.
  const expanded = useMemo(() => expandEvents(events, selectedDate, selectedDate), [events, selectedDate]);
  const dayEvs = eventsForDay(expanded, selectedDate);
  const timeEvs = dayEvs.filter(e => !e.allDay && e.startTime);
  const allDayEvs = dayEvs.filter(e => e.allDay);
  const hours = Array.from({ length: DAY_END - DAY_START }, (_, i) => i + DAY_START);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  useEffect(() => { if (scrollRef.current) scrollRef.current.scrollTop = (8 - DAY_START) * HOUR_HEIGHT; }, [selectedDate]);

  const evStyle = (ev: CalEvent) => {
    const s = parseTimeMins(ev.startTime!);
    const e = parseTimeMins(ev.endTime || `${Math.floor(s / 60) + 1}:${String(s % 60).padStart(2, "0")}`);
    return {
      top: Math.max(0, s - DAY_START * 60) * (HOUR_HEIGHT / 60),
      height: Math.max(28, (e - s) * (HOUR_HEIGHT / 60)),
    };
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!draggingId) return;
    const dragged = events.find(ev => ev.id === draggingId);
    if (!dragged) { setDraggingId(null); return; }
    const rect = e.currentTarget.getBoundingClientRect();
    const offsetY = e.clientY - rect.top;
    let minutesFromStart = Math.round((offsetY / HOUR_HEIGHT) * 60 / 15) * 15;
    minutesFromStart = Math.max(0, Math.min(minutesFromStart, (DAY_END - DAY_START) * 60 - 15));
    const startTotal = DAY_START * 60 + minutesFromStart;
    const durMin = dragged.startTime && dragged.endTime
      ? Math.max(15, parseTimeMins(dragged.endTime) - parseTimeMins(dragged.startTime))
      : 60;
    const endTotal = startTotal + durMin;
    const toHHMM = (t: number) => `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
    onEventMove(draggingId, format(selectedDate, "yyyy-MM-dd"), toHHMM(startTotal), toHHMM(endTotal));
    setDraggingId(null);
  };

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      {/* Nav */}
      <div className="flex items-center justify-between px-4 py-3 flex-shrink-0">
        <button onClick={() => onDateSelect(subDays(selectedDate, 1))} className="p-2 rounded-xl" style={{ color: "var(--foreground)" }}>
          <ChevronLeft size={18} />
        </button>
        <div className="text-center">
          <p className="font-bold" style={{ color: "var(--foreground)" }}>{format(selectedDate, "EEEE")}</p>
          <p className="text-xs" style={{ color: "var(--muted-foreground)" }}>{format(selectedDate, "MMMM d, yyyy")}</p>
        </div>
        <button onClick={() => onDateSelect(addDays(selectedDate, 1))} className="p-2 rounded-xl" style={{ color: "var(--foreground)" }}>
          <ChevronRight size={18} />
        </button>
      </div>

      {allDayEvs.length > 0 && (
        <div className="px-4 pb-2 space-y-1 flex-shrink-0 border-b" style={{ borderColor: "var(--border)" }}>
          {allDayEvs.map(ev => {
            const cat = categories.find(c => c.id === ev.categoryId);
            const color = cat?.color || PRIMARY;
            return (
              <button key={ev.id} onClick={() => onEventClick(ev)}
                className="w-full text-left py-2 px-3 rounded-xl text-sm font-semibold"
                style={{ backgroundColor: color + "20", color }}
              >
                {ev.title}
              </button>
            );
          })}
        </div>
      )}

      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4" style={{ scrollbarWidth: "none" }}>
        <div
          className="relative"
          style={{ height: (DAY_END - DAY_START) * HOUR_HEIGHT }}
          onDragOver={e => e.preventDefault()}
          onDrop={handleDrop}
        >
          {hours.map((h, i) => (
            <div key={h} className="absolute flex w-full" style={{ top: i * HOUR_HEIGHT }}>
              <span className="w-12 -mt-2 text-[10px] font-bold text-right pr-3 flex-shrink-0" style={{ color: "var(--muted-foreground)" }}>
                {h === 12 ? "12p" : h > 12 ? `${h - 12}p` : `${h}a`}
              </span>
              <div className="flex-1 border-t" style={{ borderColor: "var(--border)" }} />
            </div>
          ))}
          <div className="absolute" style={{ left: "3.5rem", right: 0 }}>
            {timeEvs.map(ev => {
              const cat = categories.find(c => c.id === ev.categoryId);
              const color = cat?.color || PRIMARY;
              const { top, height } = evStyle(ev);
              return (
                <button
                  key={ev.id}
                  draggable={!ev.seriesId}
                  onDragStart={e => { e.dataTransfer.effectAllowed = "move"; setDraggingId(ev.id); }}
                  onDragEnd={() => setDraggingId(null)}
                  onClick={() => onEventClick(ev)}
                  className={`absolute left-0 right-0 rounded-2xl px-3 py-2 text-left overflow-hidden transition-all hover:opacity-90 active:scale-[0.99] ${ev.seriesId ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"}`}
                  style={{ top, height, backgroundColor: color + "18", borderLeft: `3px solid ${color}`, opacity: draggingId === ev.id ? 0.4 : 1 }}
                >
                  <p className="text-sm font-bold leading-tight" style={{ color }}>{ev.title}</p>
                  {height > 38 && (
                    <p className="text-xs mt-0.5 opacity-70" style={{ color }}>
                      {fmtTime(ev.startTime!)}{ev.endTime ? ` – ${fmtTime(ev.endTime)}` : ""}
                    </p>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── CalendarScreen ───────────────────────────────────────────────────────────

function CalendarScreen({
  events, categories, selectedDate, onDateSelect, onEventClick, onEventMove, onAddEvent,
}: {
  events: CalEvent[]; categories: Category[]; selectedDate: Date;
  onDateSelect: (d: Date) => void; onEventClick: (e: CalEvent) => void;
  onEventMove: (id: string, newDate: string, newStart?: string, newEnd?: string) => void;
  onAddEvent: (d?: Date) => void;
}) {
  const [view, setView] = useState<CalView>("month");
  const [month, setMonth] = useState(() => startOfMonth(selectedDate));
  const [week, setWeek] = useState(selectedDate);
  const dayAgenda = useMemo(
    () => eventsForDay(expandEvents(events, selectedDate, selectedDate), selectedDate),
    [events, selectedDate]
  );

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex items-center justify-between px-4 pt-4 pb-2 flex-shrink-0">
        <h1 className="text-xl font-bold" style={{ color: "var(--foreground)" }}>Calendar</h1>
        <div className="flex rounded-xl p-1 gap-0.5" style={{ backgroundColor: "var(--muted)" }}>
          {(["month","week","day"] as CalView[]).map(v => (
            <button
              key={v}
              onClick={() => setView(v)}
              className="px-3 py-1.5 rounded-lg text-xs font-bold capitalize transition-all"
              style={{
                backgroundColor: view === v ? "var(--card)" : "transparent",
                color: view === v ? "var(--foreground)" : "var(--muted-foreground)",
                boxShadow: view === v ? "0 1px 3px rgba(0,0,0,0.08)" : "none",
              }}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      {view === "month" && (
        <>
          <MonthView events={events} categories={categories} selectedDate={selectedDate} onDateSelect={onDateSelect}
            onEventClick={onEventClick} month={month} onMonthChange={setMonth} onEventMove={onEventMove} />

          {/* Selected-day agenda — tap any date above to see its schedule here */}
          <div className="flex-shrink-0 border-t px-4 py-3 max-h-56 overflow-y-auto" style={{ borderColor: "var(--border)" }}>
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-bold uppercase tracking-wide" style={{ color: "var(--muted-foreground)" }}>
                {isToday(selectedDate) ? "Today" : format(selectedDate, "EEEE, MMM d")}
              </p>
              <button
                onClick={() => onAddEvent(selectedDate)}
                className="text-xs font-bold px-2.5 py-1 rounded-full"
                style={{ backgroundColor: PRIMARY + "15", color: PRIMARY }}
              >
                + Add
              </button>
            </div>
            {dayAgenda.length === 0 ? (
              <p className="text-xs py-3 text-center" style={{ color: "var(--muted-foreground)" }}>No events on this day</p>
            ) : (
              <div className="space-y-1.5">
                {dayAgenda.map(ev => (
                  <EventRow key={ev.id} event={ev} cat={categories.find(c => c.id === ev.categoryId)} onClick={() => onEventClick(ev)} compact showProgress />
                ))}
              </div>
            )}
          </div>
        </>
      )}
      {view === "week" && (
        <WeekView events={events} categories={categories} selectedDate={selectedDate}
          onDateSelect={d => { onDateSelect(d); setWeek(d); }}
          onEventClick={onEventClick} week={week} onWeekChange={setWeek} onEventMove={onEventMove} />
      )}
      {view === "day" && (
        <DayView events={events} categories={categories} selectedDate={selectedDate}
          onDateSelect={onDateSelect} onEventClick={onEventClick} onEventMove={onEventMove} />
      )}
    </div>
  );
}

// ─── SearchScreen ─────────────────────────────────────────────────────────────

function SearchScreen({
  events, categories, onEventClick,
}: { events: CalEvent[]; categories: Category[]; onEventClick: (e: CalEvent) => void }) {
  const [query, setQuery] = useState("");
  const [filterCat, setFilterCat] = useState<string | null>(null);

  const results = useMemo(() =>
    events.filter(e => {
      const q = query.toLowerCase();
      const matchQ = !query || e.title.toLowerCase().includes(q) || (e.notes || "").toLowerCase().includes(q);
      const matchC = !filterCat || e.categoryId === filterCat;
      return matchQ && matchC;
    }).sort((a, b) => a.date.localeCompare(b.date)),
    [events, query, filterCat]
  );

  return (
    <div className="flex flex-col gap-5 px-4 pt-8 pb-28 w-full max-w-xl mx-auto">
      <h1 className="text-xl font-bold" style={{ color: "var(--foreground)" }}>Search</h1>

      <div className="flex items-center gap-3 rounded-2xl px-4 py-3" style={{ backgroundColor: "var(--muted)" }}>
        <Search size={17} style={{ color: "var(--muted-foreground)" }} className="flex-shrink-0" />
        <input
          value={query} onChange={e => setQuery(e.target.value)} placeholder="Search events..."
          className="flex-1 bg-transparent text-sm outline-none"
          style={{ color: "var(--foreground)" }}
        />
        {query && <button onClick={() => setQuery("")} style={{ color: "var(--muted-foreground)" }}><X size={15} /></button>}
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1" style={{ scrollbarWidth: "none" }}>
        <button
          onClick={() => setFilterCat(null)}
          className="flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-bold transition-all"
          style={{ backgroundColor: !filterCat ? PRIMARY : "var(--muted)", color: !filterCat ? "#fff" : "var(--muted-foreground)" }}
        >
          All
        </button>
        {categories.map(cat => (
          <button
            key={cat.id}
            onClick={() => setFilterCat(cat.id === filterCat ? null : cat.id)}
            className="flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all"
            style={{
              backgroundColor: filterCat === cat.id ? cat.color + "25" : "var(--muted)",
              color: filterCat === cat.id ? cat.color : "var(--muted-foreground)",
            }}
          >
            <span>{cat.emoji}</span>
            <span>{cat.name}</span>
          </button>
        ))}
      </div>

      {results.length === 0 ? (
        <div className="text-center py-14" style={{ color: "var(--muted-foreground)" }}>
          <Search size={32} className="mx-auto mb-3 opacity-20" />
          <p className="text-sm">{query ? "No events match your search" : "Start typing to search"}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {results.map(ev => (
            <EventRow key={ev.id} event={ev} cat={categories.find(c => c.id === ev.categoryId)} onClick={() => onEventClick(ev)} />
          ))}
        </div>
      )}
    </div>
  );
}

// ─── CategoriesScreen ─────────────────────────────────────────────────────────

function CategoriesScreen({
  categories, events, onUpdate, onReassignEvents,
}: {
  categories: Category[];
  events: CalEvent[];
  onUpdate: (cats: Category[]) => void;
  onReassignEvents: (fromIds: string[], toId: string) => void;
}) {
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("📅");
  const [color, setColor] = useState(PALETTE[0]);
  const [parentId, setParentId] = useState("");

  const [mergeMode, setMergeMode] = useState(false);
  const [mergeSelection, setMergeSelection] = useState<string[]>([]);
  const [mergeName, setMergeName] = useState("");
  const [showMergeConfirm, setShowMergeConfirm] = useState(false);

  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  // Which parent categories are collapsed (children hidden) — expanded by default
  // so nothing looks hidden the first time someone opens this screen.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const toggleCollapse = (id: string) => {
    setCollapsed(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    events.forEach(e => { c[e.categoryId] = (c[e.categoryId] || 0) + 1; });
    return c;
  }, [events]);

  // Two-level tree only (parent → child, no grandchildren) — simple and cycle-free.
  // Grouped (rather than a flat indented list) so it's visually obvious which
  // categories belong under which parent.
  const groups = useMemo(() => {
    const topLevel = categories.filter(c => !c.parentId);
    return topLevel.map(cat => ({ cat, children: categories.filter(c => c.parentId === cat.id) }));
  }, [categories]);

  const topLevelOptions = categories.filter(c => !c.parentId);
  const hasChildren = (id: string) => categories.some(c => c.parentId === id);

  const resetForm = () => { setName(""); setEmoji("📅"); setColor(PALETTE[0]); setParentId(""); setEditingId(null); };
  const openAdd = () => { resetForm(); setShowForm(true); };
  const openEdit = (cat: Category) => {
    setEditingId(cat.id); setName(cat.name); setEmoji(cat.emoji); setColor(cat.color); setParentId(cat.parentId || "");
    setShowForm(true);
  };

  const save = () => {
    if (!name.trim()) return;
    if (editingId) {
      onUpdate(categories.map(c => c.id === editingId
        ? { ...c, name: name.trim(), emoji, color, parentId: parentId || undefined }
        : c));
    } else {
      onUpdate([...categories, { id: uid(), name: name.trim(), color, emoji, parentId: parentId || undefined }]);
    }
    setShowForm(false); resetForm();
  };

  const removeCategory = (id: string) => {
    // Orphaned children become top-level rather than silently disappearing.
    onUpdate(categories.filter(c => c.id !== id).map(c => (c.parentId === id ? { ...c, parentId: undefined } : c)));
  };

  const toggleMergeSelect = (id: string) => {
    setMergeSelection(sel => (sel.includes(id) ? sel.filter(x => x !== id) : [...sel, id]));
  };

  const startMergeConfirm = () => {
    if (mergeSelection.length < 2) return;
    setMergeName(categories.find(c => c.id === mergeSelection[0])?.name || "");
    setShowMergeConfirm(true);
  };

  const confirmMerge = () => {
    if (!mergeName.trim()) return;
    const survivorId = mergeSelection[0];
    const mergedAwayIds = mergeSelection.slice(1);
    onReassignEvents(mergedAwayIds, survivorId);
    onUpdate(
      categories
        .filter(c => !mergedAwayIds.includes(c.id))
        .map(c => (c.id === survivorId ? { ...c, name: mergeName.trim() } : c))
        .map(c => (mergedAwayIds.includes(c.parentId || "") ? { ...c, parentId: survivorId } : c))
    );
    setMergeMode(false); setMergeSelection([]); setMergeName(""); setShowMergeConfirm(false);
  };

  const cancelMerge = () => { setMergeMode(false); setMergeSelection([]); setShowMergeConfirm(false); setMergeName(""); };

  const handleDrop = (targetId: string) => {
    if (dragId && dragId !== targetId) {
      const dragCat = categories.find(c => c.id === dragId);
      const targetCat = categories.find(c => c.id === targetId);
      // Only reorder within the same level (top-level vs. same parent) to keep the tree intact.
      if (dragCat && targetCat && (dragCat.parentId || "") === (targetCat.parentId || "")) {
        const without = categories.filter(c => c.id !== dragId);
        const targetIdx = without.findIndex(c => c.id === targetId);
        without.splice(targetIdx, 0, dragCat);
        onUpdate(without);
      }
    }
    setDragId(null); setDragOverId(null);
  };

  return (
    <div className="flex flex-col gap-5 px-4 pt-8 pb-28 w-full max-w-xl mx-auto">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold" style={{ color: "var(--foreground)" }}>Categories</h1>
        <div className="flex items-center gap-2">
          {!mergeMode ? (
            <>
              <button
                onClick={() => setMergeMode(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold"
                style={{ backgroundColor: "var(--muted)", color: "var(--muted-foreground)" }}
              >
                <Merge size={13} /> Merge
              </button>
              <button
                onClick={openAdd}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold text-white"
                style={{ backgroundColor: PRIMARY }}
              >
                <Plus size={13} /> New
              </button>
            </>
          ) : (
            <button onClick={cancelMerge} className="px-3 py-1.5 rounded-full text-xs font-bold" style={{ backgroundColor: "var(--muted)", color: "var(--muted-foreground)" }}>
              Cancel
            </button>
          )}
        </div>
      </div>

      {mergeMode && !showMergeConfirm && (
        <p className="text-xs -mt-3" style={{ color: "var(--muted-foreground)" }}>
          Select two or more categories to combine — their events get re-tagged automatically.
        </p>
      )}

      {showForm && (
        <div className="rounded-3xl p-4 space-y-3 border" style={{ backgroundColor: "var(--card)", borderColor: "var(--border)" }}>
          <p className="text-sm font-bold" style={{ color: "var(--foreground)" }}>{editingId ? "Edit Category" : "New Category"}</p>
          <div className="flex gap-2">
            <input value={emoji} onChange={e => setEmoji(e.target.value)} maxLength={2}
              className="w-12 text-center text-xl rounded-xl outline-none"
              style={{ backgroundColor: "var(--muted)" }}
            />
            <input value={name} onChange={e => setName(e.target.value)} placeholder="Name"
              onKeyDown={e => e.key === "Enter" && save()}
              className="flex-1 rounded-xl px-3 py-2 text-sm font-medium outline-none"
              style={{ backgroundColor: "var(--muted)", color: "var(--foreground)" }}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {PALETTE.map(c => (
              <button key={c} onClick={() => setColor(c)}
                className="w-7 h-7 rounded-full transition-all"
                style={{ backgroundColor: c, outline: color === c ? `2.5px solid ${c}` : "none", outlineOffset: "2px" }}
              />
            ))}
          </div>

          {!hasChildren(editingId || "__new__") && (
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest mb-2" style={{ color: "var(--muted-foreground)" }}>Parent Category</p>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => setParentId("")}
                  className="px-3 py-1.5 rounded-full text-xs font-semibold transition-all"
                  style={{
                    backgroundColor: !parentId ? PRIMARY + "20" : "var(--muted)",
                    color: !parentId ? PRIMARY : "var(--muted-foreground)",
                  }}
                >
                  No Parent
                </button>
                {topLevelOptions.filter(c => c.id !== editingId).map(c => (
                  <button
                    key={c.id}
                    onClick={() => setParentId(c.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all"
                    style={{
                      backgroundColor: parentId === c.id ? c.color + "30" : "var(--muted)",
                      color: parentId === c.id ? c.color : "var(--muted-foreground)",
                    }}
                  >
                    <span>{c.emoji}</span><span>{c.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <button onClick={() => { setShowForm(false); resetForm(); }}
              className="flex-1 py-2.5 rounded-2xl text-sm font-semibold"
              style={{ backgroundColor: "var(--muted)", color: "var(--muted-foreground)" }}>
              Cancel
            </button>
            <button onClick={save} disabled={!name.trim()}
              className="flex-1 py-2.5 rounded-2xl text-sm font-bold text-white disabled:opacity-40"
              style={{ backgroundColor: PRIMARY }}>
              {editingId ? "Save" : "Create"}
            </button>
          </div>
        </div>
      )}

      {showMergeConfirm && (
        <div className="rounded-3xl p-4 space-y-3 border" style={{ backgroundColor: "var(--card)", borderColor: "var(--border)" }}>
          <p className="text-sm font-bold" style={{ color: "var(--foreground)" }}>Merge {mergeSelection.length} Categories</p>
          <p className="text-xs" style={{ color: "var(--muted-foreground)" }}>Choose a name for the combined category.</p>
          <input value={mergeName} onChange={e => setMergeName(e.target.value)}
            onKeyDown={e => e.key === "Enter" && confirmMerge()}
            className="w-full rounded-xl px-3 py-2 text-sm font-medium outline-none"
            style={{ backgroundColor: "var(--muted)", color: "var(--foreground)" }}
          />
          <div className="flex gap-2 pt-1">
            <button onClick={() => setShowMergeConfirm(false)}
              className="flex-1 py-2.5 rounded-2xl text-sm font-semibold"
              style={{ backgroundColor: "var(--muted)", color: "var(--muted-foreground)" }}>
              Back
            </button>
            <button onClick={confirmMerge} disabled={!mergeName.trim()}
              className="flex-1 py-2.5 rounded-2xl text-sm font-bold text-white disabled:opacity-40"
              style={{ backgroundColor: PRIMARY }}>
              Merge
            </button>
          </div>
        </div>
      )}

      <div className="space-y-3">
        {groups.map(({ cat, children }) => {
          const selected = mergeSelection.includes(cat.id);
          const isDragOver = dragOverId === cat.id;
          const isCollapsed = collapsed.has(cat.id);
          return (
            <div
              key={cat.id}
              className="rounded-2xl border overflow-hidden transition-all"
              style={{ backgroundColor: "var(--card)", borderColor: isDragOver ? PRIMARY : "var(--border)" }}
            >
              {/* Parent row */}
              <div
                draggable={!mergeMode}
                onDragStart={() => setDragId(cat.id)}
                onDragOver={e => { e.preventDefault(); if (dragOverId !== cat.id) setDragOverId(cat.id); }}
                onDragLeave={() => setDragOverId(prev => (prev === cat.id ? null : prev))}
                onDrop={() => handleDrop(cat.id)}
                onDragEnd={() => { setDragId(null); setDragOverId(null); }}
                onClick={() => mergeMode && toggleMergeSelect(cat.id)}
                className="flex items-center gap-3 px-4 py-3 transition-all"
                style={{ cursor: mergeMode ? "pointer" : "default", outline: selected ? `1.5px solid ${PRIMARY}` : "none" }}
              >
                {!mergeMode ? (
                  <span className="cursor-grab active:cursor-grabbing flex-shrink-0" style={{ color: "var(--muted-foreground)" }}>
                    <GripVertical size={15} />
                  </span>
                ) : (
                  <div
                    className="w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0"
                    style={{ backgroundColor: selected ? PRIMARY : "var(--muted)" }}
                  >
                    {selected && <Check size={12} className="text-white" />}
                  </div>
                )}
                <div className="w-10 h-10 rounded-2xl flex items-center justify-center text-lg flex-shrink-0" style={{ backgroundColor: cat.color + "20" }}>
                  {cat.emoji}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-sm truncate" style={{ color: "var(--foreground)" }}>{cat.name}</p>
                  <p className="text-xs" style={{ color: "var(--muted-foreground)" }}>
                    {counts[cat.id] || 0} events
                    {children.length > 0 ? ` · ${children.length} subcategor${children.length > 1 ? "ies" : "y"}` : ""}
                  </p>
                </div>
                <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: cat.color }} />
                {!mergeMode && (
                  <>
                    <button onClick={e => { e.stopPropagation(); openEdit(cat); }}
                      className="p-2 rounded-full transition-all flex-shrink-0"
                      style={{ color: "var(--muted-foreground)" }}
                      onMouseEnter={e => { e.currentTarget.style.color = PRIMARY; e.currentTarget.style.backgroundColor = "var(--muted)"; }}
                      onMouseLeave={e => { e.currentTarget.style.color = "var(--muted-foreground)"; e.currentTarget.style.backgroundColor = "transparent"; }}
                    >
                      <Edit2 size={14} />
                    </button>
                    <button onClick={e => { e.stopPropagation(); removeCategory(cat.id); }}
                      className="p-2 rounded-full transition-all flex-shrink-0"
                      style={{ color: "var(--muted-foreground)" }}
                      onMouseEnter={e => { e.currentTarget.style.color = "#ef4444"; e.currentTarget.style.backgroundColor = "#fef2f2"; }}
                      onMouseLeave={e => { e.currentTarget.style.color = "var(--muted-foreground)"; e.currentTarget.style.backgroundColor = "transparent"; }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </>
                )}
                {children.length > 0 && (
                  <button
                    onClick={e => { e.stopPropagation(); toggleCollapse(cat.id); }}
                    className="p-1.5 rounded-full flex-shrink-0 transition-all"
                    style={{ color: "var(--muted-foreground)" }}
                    onMouseEnter={e => { e.currentTarget.style.backgroundColor = "var(--muted)"; }}
                    onMouseLeave={e => { e.currentTarget.style.backgroundColor = "transparent"; }}
                  >
                    <ChevronDown size={16} style={{ transform: isCollapsed ? "rotate(-90deg)" : "none", transition: "transform 150ms" }} />
                  </button>
                )}
              </div>

              {/* Child rows — grouped visually under the same card, separated by a divider */}
              {children.length > 0 && !isCollapsed && children.map(kid => {
                const kidSelected = mergeSelection.includes(kid.id);
                const kidDragOver = dragOverId === kid.id;
                return (
                  <div
                    key={kid.id}
                    draggable={!mergeMode}
                    onDragStart={() => setDragId(kid.id)}
                    onDragOver={e => { e.preventDefault(); if (dragOverId !== kid.id) setDragOverId(kid.id); }}
                    onDragLeave={() => setDragOverId(prev => (prev === kid.id ? null : prev))}
                    onDrop={() => handleDrop(kid.id)}
                    onDragEnd={() => { setDragId(null); setDragOverId(null); }}
                    onClick={() => mergeMode && toggleMergeSelect(kid.id)}
                    className="flex items-center gap-3 pl-9 pr-4 py-2.5 border-t transition-all"
                    style={{
                      backgroundColor: "var(--muted)",
                      borderColor: kidDragOver ? PRIMARY : "var(--border)",
                      cursor: mergeMode ? "pointer" : "default",
                      outline: kidSelected ? `1.5px solid ${PRIMARY}` : "none",
                    }}
                  >
                    {!mergeMode ? (
                      <span className="cursor-grab active:cursor-grabbing flex-shrink-0" style={{ color: "var(--muted-foreground)" }}>
                        <GripVertical size={13} />
                      </span>
                    ) : (
                      <div
                        className="w-4 h-4 rounded-full flex items-center justify-center flex-shrink-0"
                        style={{ backgroundColor: kidSelected ? PRIMARY : "var(--card)" }}
                      >
                        {kidSelected && <Check size={10} className="text-white" />}
                      </div>
                    )}
                    <div className="w-8 h-8 rounded-xl flex items-center justify-center text-sm flex-shrink-0" style={{ backgroundColor: kid.color + "25" }}>
                      {kid.emoji}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-sm truncate" style={{ color: "var(--foreground)" }}>{kid.name}</p>
                      <p className="text-xs" style={{ color: "var(--muted-foreground)" }}>{counts[kid.id] || 0} events</p>
                    </div>
                    <div className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: kid.color }} />
                    {!mergeMode && (
                      <>
                        <button onClick={e => { e.stopPropagation(); openEdit(kid); }}
                          className="p-2 rounded-full transition-all flex-shrink-0"
                          style={{ color: "var(--muted-foreground)" }}
                          onMouseEnter={e => { e.currentTarget.style.color = PRIMARY; e.currentTarget.style.backgroundColor = "var(--card)"; }}
                          onMouseLeave={e => { e.currentTarget.style.color = "var(--muted-foreground)"; e.currentTarget.style.backgroundColor = "transparent"; }}
                        >
                          <Edit2 size={13} />
                        </button>
                        <button onClick={e => { e.stopPropagation(); removeCategory(kid.id); }}
                          className="p-2 rounded-full transition-all flex-shrink-0"
                          style={{ color: "var(--muted-foreground)" }}
                          onMouseEnter={e => { e.currentTarget.style.color = "#ef4444"; e.currentTarget.style.backgroundColor = "#fef2f2"; }}
                          onMouseLeave={e => { e.currentTarget.style.color = "var(--muted-foreground)"; e.currentTarget.style.backgroundColor = "transparent"; }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {mergeMode && !showMergeConfirm && (
        <div className="fixed left-0 right-0 bottom-20 lg:bottom-6 flex justify-center z-30 px-4 pointer-events-none">
          <div className="flex items-center gap-3 px-4 py-3 rounded-2xl shadow-lg border pointer-events-auto" style={{ backgroundColor: "var(--popover)", borderColor: "var(--border)" }}>
            <span className="text-xs font-semibold" style={{ color: "var(--muted-foreground)" }}>{mergeSelection.length} selected</span>
            <button
              onClick={startMergeConfirm}
              disabled={mergeSelection.length < 2}
              className="px-3.5 py-1.5 rounded-full text-xs font-bold text-white disabled:opacity-40"
              style={{ backgroundColor: PRIMARY }}
            >
              Merge
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── SettingsScreen ───────────────────────────────────────────────────────────

function AccountModal({
  email, onClose, onSave, onLogout,
}: { email: string; onClose: () => void; onSave: (email: string) => void; onLogout: () => void }) {
  const [value, setValue] = useState(email);
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwError, setPwError] = useState("");
  const [pwSuccess, setPwSuccess] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);

  const save = () => {
    if (!value.trim() || value.trim() === email) return;
    onSave(value.trim());
  };

  const changePassword = async () => {
    setPwError(""); setPwSuccess(false);
    if (newPw.length < 6) { setPwError("New password must be at least 6 characters."); return; }
    if (newPw !== confirmPw) { setPwError("New passwords don't match."); return; }
    setPwBusy(true);
    // Re-verify the current password against Supabase before allowing the
    // change (the session itself is already authenticated, but this stops
    // someone at an unlocked device from silently taking over the account).
    const { error: reauthError } = await supabase.auth.signInWithPassword({ email, password: currentPw });
    if (reauthError) {
      setPwBusy(false);
      setPwError("Current password is incorrect.");
      return;
    }
    const { error } = await supabase.auth.updateUser({ password: newPw });
    setPwBusy(false);
    if (error) { setPwError(error.message); return; }
    setPwSuccess(true);
    setCurrentPw(""); setNewPw(""); setConfirmPw("");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <motion.div
        initial={{ y: 48, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
        transition={{ type: "spring", stiffness: 380, damping: 38 }}
        className="relative w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden"
        style={{ backgroundColor: "var(--background)" }}
      >
        <div className="px-5 py-5">
          <div className="flex items-center justify-between mb-5">
            <h2 className="text-lg font-bold" style={{ color: "var(--foreground)" }}>Account</h2>
            <button onClick={onClose} className="p-1.5 rounded-full" style={{ color: "var(--muted-foreground)" }}>
              <X size={16} />
            </button>
          </div>

          <div className="flex items-center gap-3 mb-6">
            <div className="w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0"
              style={{ background: `linear-gradient(135deg, ${PRIMARY}, #B3CDFE)` }}>
              <span className="text-white font-bold text-lg">{(email || "?")[0]?.toUpperCase()}</span>
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "var(--muted-foreground)" }}>Signed in as</p>
              <p className="text-sm font-semibold truncate" style={{ color: "var(--foreground)" }}>{email || "No email set"}</p>
            </div>
          </div>

          <div className="mb-6">
            <p className="text-[10px] font-bold uppercase tracking-widest px-1 mb-2" style={{ color: "var(--muted-foreground)" }}>Email</p>
            <div className="flex items-center gap-2">
              <input
                value={value}
                onChange={e => setValue(e.target.value)}
                onKeyDown={e => e.key === "Enter" && save()}
                type="email"
                className="flex-1 rounded-xl px-3 py-2.5 text-sm font-medium outline-none border"
                style={{ backgroundColor: "var(--input-background)", color: "var(--foreground)", borderColor: "var(--border)" }}
              />
              <button
                onClick={save}
                disabled={!value.trim() || value.trim() === email}
                className="px-3.5 py-2.5 rounded-xl text-xs font-bold text-white disabled:opacity-40"
                style={{ backgroundColor: PRIMARY }}
              >
                Save
              </button>
            </div>
          </div>

          <div className="mb-6">
            <p className="text-[10px] font-bold uppercase tracking-widest px-1 mb-2" style={{ color: "var(--muted-foreground)" }}>Change Password</p>
            <div className="space-y-2">
              <input
                value={currentPw} onChange={e => setCurrentPw(e.target.value)}
                type="password" placeholder="Current password"
                className="w-full rounded-xl px-3 py-2.5 text-sm font-medium outline-none border"
                style={{ backgroundColor: "var(--input-background)", color: "var(--foreground)", borderColor: "var(--border)" }}
              />
              <input
                value={newPw} onChange={e => setNewPw(e.target.value)}
                type="password" placeholder="New password"
                className="w-full rounded-xl px-3 py-2.5 text-sm font-medium outline-none border"
                style={{ backgroundColor: "var(--input-background)", color: "var(--foreground)", borderColor: "var(--border)" }}
              />
              <input
                value={confirmPw} onChange={e => setConfirmPw(e.target.value)}
                onKeyDown={e => e.key === "Enter" && changePassword()}
                type="password" placeholder="Confirm new password"
                className="w-full rounded-xl px-3 py-2.5 text-sm font-medium outline-none border"
                style={{ backgroundColor: "var(--input-background)", color: "var(--foreground)", borderColor: "var(--border)" }}
              />
              {pwError && <p className="text-xs font-semibold" style={{ color: "#ef4444" }}>{pwError}</p>}
              {pwSuccess && <p className="text-xs font-semibold" style={{ color: PRIMARY }}>Password updated.</p>}
              <button
                onClick={changePassword}
                disabled={!currentPw || !newPw || !confirmPw || pwBusy}
                className="w-full py-2.5 rounded-xl text-sm font-bold text-white disabled:opacity-40"
                style={{ backgroundColor: PRIMARY }}
              >
                {pwBusy ? "Updating…" : "Update Password"}
              </button>
            </div>
          </div>

          <button
            onClick={onLogout}
            className="w-full py-3 rounded-2xl text-sm font-bold"
            style={{ backgroundColor: "#fef2f2", color: "#ef4444" }}
          >
            Log Out
          </button>
        </div>
      </motion.div>
    </div>
  );
}

function SettingsScreen({
  darkMode, onToggleDark, accountEmail, onChangeEmail, onLogout, notifs, onToggleNotifs,
}: {
  darkMode: boolean; onToggleDark: () => void;
  accountEmail: string; onChangeEmail: (email: string) => void; onLogout: () => void;
  notifs: boolean; onToggleNotifs: () => void;
}) {
  const [showAccount, setShowAccount] = useState(false);

  return (
    <div className="flex flex-col gap-6 px-4 pt-8 pb-28 w-full max-w-xl mx-auto">
      <h1 className="text-xl font-bold" style={{ color: "var(--foreground)" }}>Settings</h1>

      {[
        {
          section: "Account",
          rows: [
            {
              icon: <User size={16} />,
              label: "Account",
              value: accountEmail,
              onRowClick: () => setShowAccount(true),
            },
          ],
        },
        {
          section: "Appearance",
          rows: [
            {
              icon: darkMode ? <Moon size={16} /> : <Sun size={16} />,
              label: "Dark Mode",
              right: <Toggle on={darkMode} onToggle={onToggleDark} />,
            },
          ],
        },
        {
          section: "Notifications",
          rows: [
            {
              icon: <Bell size={16} />,
              label: "Event Reminders",
              right: <Toggle on={notifs} onToggle={onToggleNotifs} />,
            },
          ],
        },
      ].map(({ section, rows }) => (
        <div key={section} className="space-y-2">
          <p className="text-[10px] font-bold uppercase tracking-widest px-1" style={{ color: "var(--muted-foreground)" }}>{section}</p>
          <div className="rounded-2xl border" style={{ borderColor: "var(--border)" }}>
            {rows.map(({ icon, label, right, value, onRowClick }: any, i) => (
              <div
                key={i}
                onClick={onRowClick}
                className="flex items-center justify-between px-4 py-3.5 border-b last:border-b-0"
                style={{
                  backgroundColor: "var(--card)",
                  borderColor: "var(--border)",
                  cursor: onRowClick ? "pointer" : "default",
                  borderTopLeftRadius: i === 0 ? "1rem" : 0,
                  borderTopRightRadius: i === 0 ? "1rem" : 0,
                  borderBottomLeftRadius: i === rows.length - 1 ? "1rem" : 0,
                  borderBottomRightRadius: i === rows.length - 1 ? "1rem" : 0,
                }}
                onMouseEnter={onRowClick ? e => (e.currentTarget.style.backgroundColor = "var(--muted)") : undefined}
                onMouseLeave={onRowClick ? e => (e.currentTarget.style.backgroundColor = "var(--card)") : undefined}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: PRIMARY + "15", color: PRIMARY }}>
                    {icon}
                  </div>
                  <span className="text-sm font-semibold" style={{ color: "var(--foreground)" }}>{label}</span>
                </div>
                {onRowClick ? (
                  <div className="flex items-center gap-1.5 min-w-0 pl-3">
                    <span className="text-sm truncate max-w-[140px]" style={{ color: "var(--muted-foreground)" }}>{value}</span>
                    <ChevronRight size={15} style={{ color: "var(--muted-foreground)" }} />
                  </div>
                ) : right}
              </div>
            ))}
          </div>
        </div>
      ))}

      <div className="rounded-3xl p-6 text-center border" style={{ backgroundColor: "var(--card)", borderColor: "var(--border)" }}>
        <div className="w-14 h-14 rounded-2xl mx-auto mb-3 flex items-center justify-center"
          style={{ background: `linear-gradient(135deg, ${PRIMARY}, #B3CDFE)` }}>
          <CalendarDays size={24} className="text-white" />
        </div>
        <p className="font-bold" style={{ color: "var(--foreground)" }}>Meridian</p>
        <p className="text-xs mt-0.5" style={{ color: "var(--muted-foreground)" }}>Version 1.0.0</p>
        <p className="text-xs mt-3 leading-relaxed" style={{ color: "var(--muted-foreground)" }}>
          Your personal schedule,<br />beautifully managed.
        </p>
      </div>

      {showAccount && (
        <AccountModal
          email={accountEmail}
          onClose={() => setShowAccount(false)}
          onSave={email => { onChangeEmail(email); setShowAccount(false); }}
          onLogout={onLogout}
        />
      )}
    </div>
  );
}

// ─── Splash ───────────────────────────────────────────────────────────────────

function SplashScreen({ onDone, ready }: { onDone: () => void; ready: boolean }) {
  // Wait for both a minimum splash duration (so it doesn't just flicker) and
  // for the Supabase session check to finish — otherwise a signed-in user on
  // a slow connection could get bounced to the login screen for a moment
  // before being sent right back to the app.
  const [minTimeDone, setMinTimeDone] = useState(false);
  useEffect(() => { const t = setTimeout(() => setMinTimeDone(true), 1200); return () => clearTimeout(t); }, []);
  useEffect(() => { if (minTimeDone && ready) onDone(); }, [minTimeDone, ready]);
  return (
    <div className="h-full flex flex-col items-center justify-center gap-6" style={{ backgroundColor: "var(--background)" }}>
      <motion.div
        initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 280, damping: 22 }}
        className="w-24 h-24 rounded-3xl flex items-center justify-center shadow-lg"
        style={{ background: `linear-gradient(135deg, ${PRIMARY}, #B3CDFE)` }}
      >
        <CalendarDays size={44} className="text-white" />
      </motion.div>
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }} className="text-center">
        <h1 className="text-3xl font-black tracking-tight" style={{ color: "var(--foreground)" }}>Meridian</h1>
        <p className="text-sm mt-1.5" style={{ color: "var(--muted-foreground)" }}>Your personal schedule</p>
      </motion.div>
    </div>
  );
}

// ─── Login ────────────────────────────────────────────────────────────────────

function LoginScreen({ onLogin }: { onLogin: (email: string, userId: string) => void }) {
  // Real accounts now, backed by Supabase Auth — the same email + password
  // works from any device/browser, which is what makes cross-device sync
  // possible (previously this was just a local device lock).
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);

  const switchMode = (m: "signin" | "signup") => {
    setMode(m); setError(""); setInfo(""); setPassword(""); setConfirmPassword("");
  };

  const submitSignIn = async () => {
    if (!email.trim() || !password) { setError("Enter your email and password."); return; }
    setError(""); setBusy(true);
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) { setError(error.message === "Invalid login credentials" ? "Incorrect email or password." : error.message); return; }
    if (data.user) onLogin(data.user.email || email.trim(), data.user.id);
  };

  const submitSignUp = async () => {
    if (!email.trim() || password.length < 6) { setError(password.length < 6 ? "Password must be at least 6 characters." : "Enter your email."); return; }
    if (password !== confirmPassword) { setError("Passwords don't match."); return; }
    setError(""); setBusy(true);
    const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
    setBusy(false);
    if (error) { setError(error.message); return; }
    if (data.session && data.user) {
      // Email confirmation is off for this project — signed in immediately.
      onLogin(data.user.email || email.trim(), data.user.id);
    } else {
      // Email confirmation is on — they need to click the link before a session exists.
      setInfo("Account created! Check your email to confirm, then sign in.");
      setMode("signin");
    }
  };

  return (
    <div className="h-full flex flex-col items-center justify-between px-8 py-16" style={{ backgroundColor: "var(--background)" }}>
      <div />
      <div className="flex flex-col items-center gap-8 w-full max-w-xs">
        <div className="w-20 h-20 rounded-3xl flex items-center justify-center shadow-xl"
          style={{ background: `linear-gradient(135deg, ${PRIMARY}, #B3CDFE)` }}>
          <CalendarDays size={36} className="text-white" />
        </div>
        <div className="text-center">
          <h1 className="text-4xl font-black tracking-tight" style={{ color: "var(--foreground)" }}>Meridian</h1>
          <p className="text-sm mt-3 leading-relaxed" style={{ color: "var(--muted-foreground)" }}>
            {mode === "signup"
              ? <>Create an account to sync<br />your schedule across devices.</>
              : <>Stay organized, effortlessly.<br />Your schedule, beautifully managed.</>}
          </p>
        </div>

        {!supabaseConfigured && (
          <p className="text-xs text-center leading-relaxed rounded-xl px-3 py-2" style={{ color: "#ef4444", backgroundColor: "#fef2f2" }}>
            Cloud sync isn't configured yet — sign-in will fail until VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are set.
          </p>
        )}

        <div className="w-full flex flex-col gap-3 mt-2">
          <input
            type="email" value={email} onChange={e => setEmail(e.target.value)}
            placeholder="you@email.com" autoFocus
            className="w-full py-3.5 px-4 rounded-2xl text-sm font-medium outline-none border text-center"
            style={{ backgroundColor: "var(--input-background)", color: "var(--foreground)", borderColor: "var(--border)" }}
          />
          <input
            type="password" value={password} onChange={e => setPassword(e.target.value)}
            onKeyDown={e => e.key === "Enter" && mode === "signin" && submitSignIn()}
            placeholder={mode === "signup" ? "Create a password" : "Password"}
            className="w-full py-3.5 px-4 rounded-2xl text-sm font-medium outline-none border text-center"
            style={{ backgroundColor: "var(--input-background)", color: "var(--foreground)", borderColor: "var(--border)" }}
          />
          {mode === "signup" && (
            <input
              type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)}
              onKeyDown={e => e.key === "Enter" && submitSignUp()}
              placeholder="Confirm password"
              className="w-full py-3.5 px-4 rounded-2xl text-sm font-medium outline-none border text-center"
              style={{ backgroundColor: "var(--input-background)", color: "var(--foreground)", borderColor: "var(--border)" }}
            />
          )}
          {error && <p className="text-xs font-semibold text-center" style={{ color: "#ef4444" }}>{error}</p>}
          {info && <p className="text-xs font-semibold text-center" style={{ color: PRIMARY }}>{info}</p>}
          <button
            onClick={mode === "signin" ? submitSignIn : submitSignUp}
            disabled={busy}
            className="w-full py-4 rounded-2xl text-white font-bold text-base transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-40"
            style={{ background: `linear-gradient(135deg, ${PRIMARY}, #7AAAFD)` }}>
            {busy ? (mode === "signin" ? "Signing in…" : "Creating…") : (mode === "signin" ? "Sign In" : "Create Account")}
          </button>
          <button
            onClick={() => switchMode(mode === "signin" ? "signup" : "signin")}
            className="text-xs font-semibold py-1" style={{ color: "var(--muted-foreground)" }}>
            {mode === "signin" ? "Don't have an account? Create one" : "Already have an account? Sign in"}
          </button>
        </div>
      </div>
      <p className="text-[11px] text-center leading-relaxed" style={{ color: "var(--muted-foreground)" }}>
        By continuing, you agree to our<br />Terms of Service and Privacy Policy
      </p>
    </div>
  );
}

// ─── App ──────────────────────────────────────────────────────────────────────

export default function App() {
  const [appScreen, setAppScreen] = useState<AppScreen>("splash");
  const [accountEmail, setAccountEmail] = useState<string>("");
  // The signed-in Supabase account id — this (not the email) is the real key
  // for the cloud row, and it's what makes the same schedule show up on any
  // device once you sign in with the same email + password there too.
  const [userId, setUserId] = useState<string | null>(null);
  // Guards against pushing this device's (possibly stale/default) local state
  // back up to Supabase before the initial cloud fetch for this account has
  // actually finished — without this, a fresh device could briefly overwrite
  // real cloud data with its own empty/sample state.
  const cloudReady = useRef(false);

  // Loaded once from localStorage so there's something to render instantly
  // (and so the app still works offline). As soon as the cloud fetch below
  // resolves, this is overwritten with the signed-in account's real data —
  // that's the actual fix for "data doesn't follow me between devices."
  const [dark, setDark] = useState<boolean>(() => loadJSON(DARK_MODE_KEY, false));
  const [notifs, setNotifs] = useState<boolean>(() => loadJSON(NOTIFS_KEY, true));
  const [events, setEvents] = useState<CalEvent[]>(() => loadJSON(EVENTS_KEY, INIT_EVENTS));
  const [categories, setCategories] = useState<Category[]>(() => loadJSON(CATEGORIES_KEY, INIT_CATEGORIES));
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [tab, setTab] = useState<ActiveTab>("home");
  const [showModal, setShowModal] = useState(false);
  const [editEvent, setEditEvent] = useState<CalEvent | null>(null);
  const [viewEvent, setViewEvent] = useState<CalEvent | null>(null);
  const [modalDate, setModalDate] = useState<Date>(new Date());

  // Pull this account's row down from Supabase and treat it as the source of
  // truth from here on. If it doesn't exist yet (first time this account has
  // ever synced), seed it with whatever's already on this device so nothing
  // already saved here gets lost — every device after this one will then see
  // that same seeded data.
  const loadCloudData = async (uid: string) => {
    cloudReady.current = false;
    const { data, error } = await supabase.from("user_data").select("*").eq("user_id", uid).maybeSingle();
    if (error) {
      console.error("Cloud fetch failed — staying on local data for now:", error);
      cloudReady.current = true;
      return;
    }
    if (data) {
      setEvents((data.events as CalEvent[]) ?? []);
      setCategories((data.categories as Category[]) ?? []);
      setDark(Boolean(data.dark_mode));
      setNotifs(data.notifs_enabled !== false);
    } else {
      await supabase.from("user_data").upsert({
        user_id: uid, events, categories, dark_mode: dark, notifs_enabled: notifs,
        updated_at: new Date().toISOString(),
      });
    }
    cloudReady.current = true;
  };

  // Restore an existing Supabase session on load (so reopening the installed
  // PWA doesn't ask you to sign in again on the same device — Supabase keeps
  // the session in localStorage and it stays valid until you actually log out).
  const [sessionChecked, setSessionChecked] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  useEffect(() => {
    if (!supabaseConfigured) { setSessionChecked(true); return; }
    supabase.auth.getSession().then(({ data }) => {
      const session = data.session;
      if (session?.user) {
        setAccountEmail(session.user.email || "");
        setUserId(session.user.id);
        loadCloudData(session.user.id);
        setHasSession(true);
      }
      setSessionChecked(true);
    });
  }, []);

  const handleLoginSuccess = (email: string, uid: string) => {
    setAccountEmail(email);
    setUserId(uid);
    setAppScreen("app");
    loadCloudData(uid);
  };

  // Always cache locally (instant reload + offline support), and — once the
  // initial cloud fetch for this account has completed — push every change
  // up to Supabase too, debounced so rapid edits don't spam the network.
  const syncTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    saveJSON(EVENTS_KEY, events);
    saveJSON(CATEGORIES_KEY, categories);
    saveJSON(DARK_MODE_KEY, dark);
    saveJSON(NOTIFS_KEY, notifs);
    if (!userId || !cloudReady.current) return;
    window.clearTimeout(syncTimer.current);
    syncTimer.current = window.setTimeout(() => {
      supabase.from("user_data").upsert({
        user_id: userId, events, categories, dark_mode: dark, notifs_enabled: notifs,
        updated_at: new Date().toISOString(),
      }).then(({ error }) => { if (error) console.error("Cloud sync failed:", error); });
    }, 800);
    return () => window.clearTimeout(syncTimer.current);
  }, [events, categories, dark, notifs, userId]);

  const saveEvent = (e: CalEvent) => {
    setEvents(prev => editEvent ? prev.map(x => x.id === e.id ? e : x) : [...prev, e]);
    setEditEvent(null);
  };
  const deleteEvent = (id: string) => { setEvents(prev => prev.filter(e => e.id !== id)); setViewEvent(null); setViewOccurrenceDate(null); };
  const openAdd = (d?: Date) => { setEditEvent(null); setModalDate(d || selectedDate); setShowModal(true); };
  const openEdit = (e: CalEvent) => { setEditEvent(e); setViewEvent(null); setViewOccurrenceDate(null); setShowModal(true); };

  // Calendar views render generated recurrence occurrences (see expandEvents),
  // which carry a synthetic id + seriesId rather than the real stored event's
  // id. Always resolve back to the real event before viewing/editing/deleting,
  // since only the series as a whole can be edited (not a single occurrence).
  // The occurrence's own date is remembered separately (viewOccurrenceDate) so
  // the checklist toggle below knows exactly which week's checklist to update.
  const [viewOccurrenceDate, setViewOccurrenceDate] = useState<string | null>(null);
  const openEventDetail = (e: CalEvent) => {
    const real = events.find(x => x.id === (e.seriesId || e.id));
    setViewEvent(real || e);
    setViewOccurrenceDate(e.date);
  };

  // What EventDetail actually renders — same underlying event, but with the
  // clicked occurrence's own date and its own (not shared) checklist state.
  const displayEvent = viewEvent && viewOccurrenceDate ? occurrenceDisplayEvent(viewEvent, viewOccurrenceDate) : viewEvent;

  // Let a checklist item be ticked off right from the detail view, without
  // needing to enter full edit mode. For a recurring event this only affects
  // the specific occurrence being viewed (via checklistDone), not every other
  // occurrence in the series — that was the bug: checking something off for
  // this week was silently checking it off for every future/past week too.
  const toggleChecklistItem = (eventId: string, itemId: string, occurrenceDate: string) => {
    const applyToggle = (e: CalEvent): CalEvent => {
      if (!e.repeat || e.repeat === "Never") {
        const flip = (list?: ChecklistItem[]) => list?.map(i => (i.id === itemId ? { ...i, done: !i.done } : i));
        return { ...e, checklist: flip(e.checklist) };
      }
      const isAnchor = occurrenceDate === e.date;
      const already = e.checklistDone?.[occurrenceDate]?.[itemId]
        ?? (isAnchor ? (e.checklist?.find(i => i.id === itemId)?.done ?? false) : false);
      return {
        ...e,
        checklistDone: {
          ...e.checklistDone,
          [occurrenceDate]: { ...(e.checklistDone?.[occurrenceDate] || {}), [itemId]: !already },
        },
      };
    };
    setEvents(prev => prev.map(e => (e.id === eventId ? applyToggle(e) : e)));
    setViewEvent(prev => (prev && prev.id === eventId ? applyToggle(prev) : prev));
  };

  // Drag-and-drop rescheduling from the calendar views. Preserves a multi-day
  // event's duration when it's dropped on a new start date.
  const moveEvent = (id: string, newDate: string, newStart?: string, newEnd?: string) => {
    setEvents(prev => prev.map(e => {
      if (e.id !== id) return e;
      let newEndDate = e.endDate;
      if (e.endDate) {
        const spanDays = differenceInCalendarDays(parseISO(e.endDate), parseISO(e.date));
        newEndDate = format(addDays(parseISO(newDate), spanDays), "yyyy-MM-dd");
      }
      return {
        ...e,
        date: newDate,
        endDate: newEndDate,
        startTime: newStart ?? e.startTime,
        endTime: newEnd ?? e.endTime,
      };
    }));
  };

  // Category merge support: reassign every event pointing at any of `fromIds` to `toId`.
  const reassignEventsCategory = (fromIds: string[], toId: string) => {
    setEvents(prev => prev.map(e => (fromIds.includes(e.categoryId) ? { ...e, categoryId: toId } : e)));
  };

  // Log out clears the Supabase session for this device; signing back in
  // (here or anywhere else) re-fetches this account's cloud data.
  const handleLogout = () => {
    supabase.auth.signOut();
    setAccountEmail("");
    setUserId(null);
    cloudReady.current = false;
    setAppScreen("login");
  };
  const handleChangeEmail = (email: string) => {
    setAccountEmail(email);
    supabase.auth.updateUser({ email }).then(({ error }) => {
      if (error) console.error("Email change failed:", error);
    });
  };

  const NAV = [
    { id: "home" as const,       Icon: Home,        label: "Home" },
    { id: "calendar" as const,   Icon: CalendarDays, label: "Calendar" },
    { id: "search" as const,     Icon: Search,       label: "Search" },
    { id: "categories" as const, Icon: Tag,          label: "Categories" },
    { id: "settings" as const,   Icon: Settings,     label: "Settings" },
  ];

  if (appScreen === "splash") {
    return (
      <div className={dark ? "dark" : ""}>
        <div className="h-dvh" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
          <SplashScreen ready={sessionChecked} onDone={() => setAppScreen(hasSession ? "app" : "login")} />
        </div>
      </div>
    );
  }
  if (appScreen === "login") {
    return (
      <div className={dark ? "dark" : ""}>
        <div className="h-dvh" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
          <LoginScreen onLogin={handleLoginSuccess} />
        </div>
      </div>
    );
  }

  return (
    <div className={dark ? "dark" : ""}>
      <div className="h-dvh flex overflow-hidden" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", backgroundColor: "var(--background)", color: "var(--foreground)" }}>

        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex flex-col w-64 flex-shrink-0 border-r" style={{ backgroundColor: "var(--sidebar)", borderColor: "var(--border)" }}>
          <div className="px-5 py-6 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: `linear-gradient(135deg, ${PRIMARY}, #B3CDFE)` }}>
                <CalendarDays size={18} className="text-white" />
              </div>
              <span className="text-lg font-black tracking-tight" style={{ color: "var(--foreground)" }}>Meridian</span>
            </div>
          </div>

          <nav className="flex-1 px-3 space-y-0.5">
            {NAV.map(({ id, Icon, label }) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition-all"
                style={{
                  backgroundColor: tab === id ? PRIMARY : "transparent",
                  color: tab === id ? "#fff" : "var(--muted-foreground)",
                }}
                onMouseEnter={e => { if (tab !== id) e.currentTarget.style.backgroundColor = "var(--muted)"; }}
                onMouseLeave={e => { if (tab !== id) e.currentTarget.style.backgroundColor = "transparent"; }}
              >
                <Icon size={17} />
                {label}
              </button>
            ))}
          </nav>

          <div className="p-4">
            <button
              onClick={() => openAdd()}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl text-sm font-bold text-white transition-all hover:opacity-90"
              style={{ background: `linear-gradient(135deg, ${PRIMARY}, #7AAAFD)` }}
            >
              <Plus size={17} /> New Event
            </button>
          </div>
        </aside>

        {/* Main */}
        <main className="flex-1 flex flex-col overflow-hidden relative">
          <div className="flex-1 overflow-y-auto" style={{ scrollbarWidth: "none" }}>
            {tab === "home" && (
              <HomeScreen events={events} categories={categories} onEventClick={openEventDetail} onAddEvent={openAdd} />
            )}
            {tab === "calendar" && (
              <CalendarScreen events={events} categories={categories} selectedDate={selectedDate}
                onDateSelect={setSelectedDate} onEventClick={openEventDetail} onEventMove={moveEvent} onAddEvent={openAdd} />
            )}
            {tab === "search" && (
              <SearchScreen events={events} categories={categories} onEventClick={openEventDetail} />
            )}
            {tab === "categories" && (
              <CategoriesScreen categories={categories} events={events} onUpdate={setCategories} onReassignEvents={reassignEventsCategory} />
            )}
            {tab === "settings" && (
              <SettingsScreen
                darkMode={dark}
                onToggleDark={() => setDark(v => !v)}
                accountEmail={accountEmail}
                onChangeEmail={handleChangeEmail}
                onLogout={handleLogout}
                notifs={notifs}
                onToggleNotifs={() => setNotifs(v => !v)}
              />
            )}
          </div>

          {/* Bottom Nav (mobile) */}
          <nav
            className="lg:hidden flex items-center justify-around border-t flex-shrink-0"
            style={{ backgroundColor: "var(--card)", borderColor: "var(--border)", paddingTop: 8, paddingBottom: "max(env(safe-area-inset-bottom, 8px), 8px)" }}
          >
            {NAV.map(({ id, Icon, label }) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className="flex flex-col items-center gap-0.5 px-4 py-1 rounded-xl transition-all"
                style={{ color: tab === id ? PRIMARY : "var(--muted-foreground)" }}
              >
                <Icon size={22} strokeWidth={tab === id ? 2.2 : 1.6} />
                <span className="text-[10px] font-bold">{label}</span>
              </button>
            ))}
          </nav>
        </main>

        {/* Modals */}
        {showModal && (
          <EventModal
            event={editEvent}
            initialDate={modalDate}
            categories={categories}
            events={events}
            onSave={saveEvent}
            onDelete={deleteEvent}
            onClose={() => { setShowModal(false); setEditEvent(null); }}
          />
        )}

        {viewEvent && displayEvent && !showModal && (
          <EventDetail
            event={displayEvent}
            categories={categories}
            onEdit={() => openEdit(viewEvent)}
            onDelete={deleteEvent}
            onClose={() => { setViewEvent(null); setViewOccurrenceDate(null); }}
            onToggleChecklistItem={itemId => toggleChecklistItem(viewEvent.id, itemId, viewOccurrenceDate || viewEvent.date)}
          />
        )}
      </div>
    </div>
  );
}
