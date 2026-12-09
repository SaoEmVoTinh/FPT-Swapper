"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  Loader2,
  MapPin,
  Search,
  X,
} from "lucide-react";

import { ApiError } from "@/lib/api";
import { useAppState } from "@/lib/app-state";
import { useLocale } from "@/lib/i18n";

const DAY_OPTIONS = [
  { key: "T2", short: "T2", fullVi: "Thứ 2", shortEn: "Mon" },
  { key: "T3", short: "T3", fullVi: "Thứ 3", shortEn: "Tue" },
  { key: "T4", short: "T4", fullVi: "Thứ 4", shortEn: "Wed" },
  { key: "T5", short: "T5", fullVi: "Thứ 5", shortEn: "Thu" },
  { key: "T6", short: "T6", fullVi: "Thứ 6", shortEn: "Fri" },
  { key: "T7", short: "T7", fullVi: "Thứ 7", shortEn: "Sat" },
] as const;

type DayKey = (typeof DAY_OPTIONS)[number]["key"];

const DAY_ORDER: Record<DayKey, number> = {
  T2: 0,
  T3: 1,
  T4: 2,
  T5: 3,
  T6: 4,
  T7: 5,
};

interface SlotTemplate {
  key: string;
  label: string;
  timeRange: string;
  apiValue: string;
}

const DEFAULT_SLOTS: SlotTemplate[] = [
  { key: "1", label: "Slot 1", timeRange: "07:00 - 09:15", apiValue: "Slot 1 (07:00 - 09:15)" },
  { key: "2", label: "Slot 2", timeRange: "09:30 - 11:45", apiValue: "Slot 2 (09:30 - 11:45)" },
  { key: "3", label: "Slot 3", timeRange: "12:30 - 14:45", apiValue: "Slot 3 (12:30 - 14:45)" },
  { key: "4", label: "Slot 4", timeRange: "15:00 - 17:15", apiValue: "Slot 4 (15:00 - 17:15)" },
  { key: "5", label: "Slot 5", timeRange: "17:30 - 19:45", apiValue: "Slot 5 (17:30 - 19:45)" },
];

const VOVINAM_SLOTS: SlotTemplate[] = [
  { key: "1", label: "Slot 1", timeRange: "07:00 - 08:30", apiValue: "Slot 1 (07:00 - 08:30)" },
  { key: "2", label: "Slot 2", timeRange: "08:45 - 10:15", apiValue: "Slot 2 (08:45 - 10:15)" },
  { key: "3", label: "Slot 3", timeRange: "10:30 - 12:00", apiValue: "Slot 3 (10:30 - 12:00)" },
  { key: "4", label: "Slot 4", timeRange: "12:30 - 14:00", apiValue: "Slot 4 (12:30 - 14:00)" },
  { key: "5", label: "Slot 5", timeRange: "14:15 - 15:45", apiValue: "Slot 5 (14:15 - 15:45)" },
  { key: "6", label: "Slot 6", timeRange: "16:00 - 17:30", apiValue: "Slot 6 (16:00 - 17:30)" },
];

function getIsoDateOffset(daysFromNow: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function formatDaysForApi(days: DayKey[]): string {
  const sorted = [...days].sort((a, b) => DAY_ORDER[a] - DAY_ORDER[b]);
  const labels = sorted.map(
    (k) => DAY_OPTIONS.find((d) => d.key === k)?.fullVi ?? k,
  );
  if (labels.length === 0) return "";
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]} & ${labels[1]}`;
  return labels.join(", ");
}

interface ScheduleState {
  days: DayKey[];
  /** Slot key chosen for each selected day (days can have different slots). */
  slots: Partial<Record<DayKey, string>>;
}

const EMPTY_SCHEDULE: ScheduleState = { days: [], slots: {} };

function dayLabel(key: DayKey): string {
  return DAY_OPTIONS.find((d) => d.key === key)?.fullVi ?? key;
}

function toggleScheduleDay(prev: ScheduleState, key: DayKey): ScheduleState {
  if (prev.days.includes(key)) {
    const nextSlots = { ...prev.slots };
    delete nextSlots[key];
    return { days: prev.days.filter((k) => k !== key), slots: nextSlots };
  }
  const days = [...prev.days, key].sort((a, b) => DAY_ORDER[a] - DAY_ORDER[b]);
  // Convenience: a new day inherits the slot of the last picked day.
  const lastSlot = [...prev.days]
    .reverse()
    .map((d) => prev.slots[d])
    .find(Boolean);
  return {
    days,
    slots: lastSlot ? { ...prev.slots, [key]: lastSlot } : prev.slots,
  };
}

function selectScheduleSlot(
  prev: ScheduleState,
  day: DayKey,
  slotKey: string,
  allowDeselect: boolean,
): ScheduleState {
  const nextSlots = { ...prev.slots };
  if (allowDeselect && nextSlots[day] === slotKey) {
    delete nextSlots[day];
  } else {
    nextSlots[day] = slotKey;
  }
  return { ...prev, slots: nextSlots };
}

function applySlotToAllDays(prev: ScheduleState, slotKey: string): ScheduleState {
  const nextSlots: Partial<Record<DayKey, string>> = {};
  for (const d of prev.days) nextSlots[d] = slotKey;
  return { ...prev, slots: nextSlots };
}

function isScheduleComplete(state: ScheduleState): boolean {
  return state.days.length > 0 && state.days.every((d) => Boolean(state.slots[d]));
}

interface BuiltSchedule {
  /** One entry per study day (sent to backend). */
  entries: { dayOfWeek: string; slot: string }[];
  /** Human text, days sharing a slot are merged: "Thứ 2 & Thứ 4 • Slot 1 (..); Thứ 6 • Slot 3 (..)" */
  text: string;
  firstDayOfWeek: string;
  firstSlot: string;
}

function buildSchedule(state: ScheduleState, templates: SlotTemplate[]): BuiltSchedule {
  const entries: BuiltSchedule["entries"] = [];
  const groups: { slot: SlotTemplate; days: DayKey[] }[] = [];
  for (const day of state.days) {
    const slot = templates.find((s) => s.key === state.slots[day]);
    if (!slot) continue;
    entries.push({ dayOfWeek: dayLabel(day), slot: slot.apiValue });
    const group = groups.find((g) => g.slot.key === slot.key);
    if (group) group.days.push(day);
    else groups.push({ slot, days: [day] });
  }
  const text = groups
    .map((g) => `${formatDaysForApi(g.days)} • ${g.slot.apiValue}`)
    .join("; ");
  return {
    entries,
    text,
    firstDayOfWeek: groups[0] ? formatDaysForApi(groups[0].days) : "",
    firstSlot: groups[0]?.slot.apiValue ?? "",
  };
}

function SchedulePicker({
  idPrefix,
  state,
  onToggleDay,
  onSelectSlot,
  onApplyAll,
  slots,
  required,
  disabled,
  allowDeselectSlot,
  isEn,
}: {
  idPrefix: string;
  state: ScheduleState;
  onToggleDay: (key: DayKey) => void;
  onSelectSlot: (day: DayKey, slotKey: string) => void;
  onApplyAll: (slotKey: string) => void;
  slots: SlotTemplate[];
  required?: boolean;
  disabled?: boolean;
  allowDeselectSlot?: boolean;
  isEn: boolean;
}) {
  const complete = isScheduleComplete(state);
  const built = useMemo(() => buildSchedule(state, slots), [state, slots]);
  const firstSlotKey = state.slots[state.days[0]];
  const allSame =
    state.days.length > 1 &&
    state.days.every((d) => state.slots[d] === firstSlotKey && firstSlotKey);

  return (
    <div className="space-y-3 rounded-xl border border-slate-200/90 bg-slate-50/70 p-3 dark:border-slate-700/80 dark:bg-slate-800/40">
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span
            id={`${idPrefix}-days-label`}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300"
          >
            <Calendar className="h-3.5 w-3.5 text-slate-400" />
            {isEn ? "Study days" : "Ngày học"}
            {required && <span className="text-rose-500">*</span>}
          </span>
          <span className="text-[11px] text-slate-400 dark:text-slate-500">
            {state.days.length > 0
              ? isEn
                ? `${state.days.length} selected`
                : `Đã chọn ${state.days.length} buổi`
              : isEn
                ? "Pick 1 or more"
                : "Chọn 1 hoặc nhiều ngày"}
          </span>
        </div>
        <div
          role="group"
          aria-labelledby={`${idPrefix}-days-label`}
          className="grid grid-cols-6 gap-1.5"
        >
          {DAY_OPTIONS.map((day) => {
            const active = state.days.includes(day.key);
            return (
              <button
                key={day.key}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                onClick={() => onToggleDay(day.key)}
                className={`rounded-lg border py-1.5 text-center text-xs font-semibold transition-all disabled:opacity-50 ${
                  active
                    ? "border-orange-500 bg-orange-500 text-white shadow-xs"
                    : "border-slate-200 bg-white text-slate-600 hover:border-orange-300 hover:text-orange-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-orange-500/50 dark:hover:text-orange-300"
                }`}
              >
                {isEn ? day.shortEn : day.short}
              </button>
            );
          })}
        </div>
      </div>

      {state.days.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300">
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              {isEn ? "Time slot for each day" : "Ca học (Slot) cho từng ngày"}
              {required && <span className="text-rose-500">*</span>}
            </span>
            {state.days.length > 1 && firstSlotKey && !allSame && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onApplyAll(firstSlotKey)}
                className="text-[11px] font-semibold text-orange-600 hover:underline disabled:opacity-50 dark:text-orange-400"
              >
                {isEn ? "Use first day's slot for all" : "Dùng slot ngày đầu cho tất cả"}
              </button>
            )}
          </div>

          {state.days.map((day) => {
            const picked = state.slots[day];
            return (
              <div
                key={day}
                role="radiogroup"
                aria-label={`${isEn ? "Slot for" : "Slot của"} ${dayLabel(day)}`}
                className="rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
              >
                <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  {dayLabel(day)}
                  {!picked && (
                    <span className="font-medium text-rose-500">
                      {isEn ? "— choose a slot" : "— chọn slot"}
                    </span>
                  )}
                </p>
                <div className="grid grid-cols-3 gap-1">
                  {slots.map((slot) => {
                    const active = picked === slot.key;
                    return (
                      <button
                        key={slot.key}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={disabled}
                        onClick={() => onSelectSlot(day, slot.key)}
                        className={`flex flex-col items-center rounded-md border px-1 py-1 text-center transition-all disabled:opacity-50 ${
                          active
                            ? "border-orange-500 bg-orange-50 text-orange-700 ring-1 ring-orange-500/30 dark:bg-orange-500/20 dark:text-orange-200"
                            : "border-slate-200 text-slate-700 hover:border-orange-300 dark:border-slate-700 dark:text-slate-200 dark:hover:border-orange-500/50"
                        }`}
                      >
                        <span className="text-[11px] font-bold leading-tight">
                          {slot.label}
                        </span>
                        <span
                          className={`text-[10px] leading-tight ${
                            active
                              ? "text-orange-600/90 dark:text-orange-300/90"
                              : "text-slate-500 dark:text-slate-400"
                          }`}
                        >
                          {slot.timeRange}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {allowDeselectSlot && picked && (
                  <p className="mt-1 text-[10px] text-slate-400">
                    {isEn ? "Tap the selected slot again to clear." : "Bấm lại slot đã chọn để bỏ chọn."}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {complete && (
        <div className="flex items-start gap-1.5 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200/80 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
          <span className="break-words">
            {built.text.split("; ").map((line) => (
              <span key={line} className="block">
                {line}
              </span>
            ))}
          </span>
        </div>
      )}
    </div>
  );
}

export function CreateRequestForm({
  onCreated,
  onCancel,
  initialCourseCode,
  initialSemesterId,
  initialCurrentClassCode,
  initialNote,
  isFirstRequest,
}: {
  onCreated?: (created: { courseCode: string; courseName: string }) => void;
  onCancel?: () => void;
  initialCourseCode?: string;
  initialSemesterId?: string;
  initialCurrentClassCode?: string;
  initialNote?: string;
  isFirstRequest?: boolean;
}) {
  const { student, semesters, courses, addRequest, updateStudent } = useAppState();
  const { locale } = useLocale();
  const isEn = locale === "en";
  const formUid = useId();

  const todayIso = useMemo(() => getIsoDateOffset(0), []);
  const defaultExpiresIso = useMemo(() => getIsoDateOffset(14), []);

  const [semesterIdOverride, setSemesterIdOverride] = useState<string | null>(
    null,
  );
  const semesterId = useMemo(() => {
    if (
      semesterIdOverride &&
      semesters.some((s) => s.id === semesterIdOverride)
    ) {
      return semesterIdOverride;
    }
    if (
      initialSemesterId &&
      semesters.some((s) => s.id === initialSemesterId)
    ) {
      return initialSemesterId;
    }
    return (
      semesters.find((s) => s.code.toUpperCase() === "SP2027")?.id ||
      semesters.find((s) => s.isActive)?.id ||
      semesters[0]?.id ||
      ""
    );
  }, [semesterIdOverride, initialSemesterId, semesters]);

  const [courseSearch, setCourseSearch] = useState("");
  const [courseDropdownOpen, setCourseDropdownOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [courseIdOverride, setCourseIdOverride] = useState<string | null>(null);
  const coursePickerRef = useRef<HTMLDivElement>(null);
  const courseSearchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!courseDropdownOpen) return;
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (
        coursePickerRef.current &&
        !coursePickerRef.current.contains(e.target as Node)
      ) {
        setCourseDropdownOpen(false);
        setCourseSearch("");
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, [courseDropdownOpen]);

  const filteredCourses = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    if (!q) return courses;
    return courses.filter(
      (c) =>
        c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q),
    );
  }, [courseSearch, courses]);

  const visibleCourses = useMemo(
    () => filteredCourses.slice(0, 80),
    [filteredCourses],
  );

  const courseId = useMemo(() => {
    if (courseIdOverride && courses.some((c) => c.id === courseIdOverride)) {
      return courseIdOverride;
    }
    if (initialCourseCode) {
      const matched = courses.find(
        (c) => c.code.toLowerCase() === initialCourseCode.trim().toLowerCase(),
      );
      if (matched) return matched.id;
    }
    return courses[0]?.id || "";
  }, [courseIdOverride, courses, initialCourseCode]);

  const selectedCourse = useMemo(
    () => courses.find((c) => c.id === courseId),
    [courses, courseId],
  );
  const selectedCourseLabel = selectedCourse
    ? `${selectedCourse.code} — ${selectedCourse.name}`
    : "";

  const isVovinam = Boolean(
    selectedCourse?.code.toUpperCase().startsWith("VOV"),
  );
  const slotTemplates = useMemo(
    () => (isVovinam ? VOVINAM_SLOTS : DEFAULT_SLOTS),
    [isVovinam],
  );

  const [classCodeTouched, setClassCodeTouched] = useState(
    Boolean(initialCurrentClassCode),
  );
  const [currentClassCodeInput, setCurrentClassCodeInput] = useState(
    () => initialCurrentClassCode || student.className || "",
  );
  const [saveClassToProfile, setSaveClassToProfile] = useState(false);
  const [targetClassCodeInput, setTargetClassCodeInput] = useState("");
  const [currentSchedule, setCurrentSchedule] =
    useState<ScheduleState>(EMPTY_SCHEDULE);
  const [targetSchedule, setTargetSchedule] =
    useState<ScheduleState>(EMPTY_SCHEDULE);
  const [note, setNote] = useState(initialNote || "");
  const [expiresAt, setExpiresAt] = useState(defaultExpiresIso);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Sync student.className if auth profile finishes loading after mount
  useEffect(() => {
    if (!classCodeTouched && !currentClassCodeInput && student.className) {
      queueMicrotask(() => setCurrentClassCodeInput(student.className || ""));
    }
  }, [student.className, classCodeTouched, currentClassCodeInput]);

  const handleCourseSelect = (newCourseId: string) => {
    setCourseIdOverride(newCourseId);
    setCourseSearch("");
    setHighlightedIdx(0);
    setCourseDropdownOpen(false);
    courseSearchInputRef.current?.blur();
    setTargetClassCodeInput("");
    setCurrentSchedule(EMPTY_SCHEDULE);
    setTargetSchedule(EMPTY_SCHEDULE);
    setError("");
  };

  const handleSemesterChange = (newSemesterId: string) => {
    setSemesterIdOverride(newSemesterId);
    setTargetClassCodeInput("");
    setTargetSchedule(EMPTY_SCHEDULE);
    setError("");
  };

  const handleCurrentClassChange = (raw: string) => {
    const upper = raw.toUpperCase();
    setClassCodeTouched(true);
    setCurrentClassCodeInput(upper);
    if (!upper.trim()) {
      setCurrentSchedule(EMPTY_SCHEDULE);
      setSaveClassToProfile(false);
    }
  };

  const handleTargetClassChange = (raw: string) => {
    const upper = raw.toUpperCase();
    setTargetClassCodeInput(upper);
    if (!upper.trim()) {
      setTargetSchedule(EMPTY_SCHEDULE);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const semester = semesters.find((s) => s.id === semesterId);
    const course = courses.find((c) => c.id === courseId);
    const currCode = currentClassCodeInput.trim().toUpperCase();
    const targCode = targetClassCodeInput.trim().toUpperCase();

    if (!semester || !course) {
      setError(
        isEn
          ? "Please select a semester and course."
          : "Chọn học kỳ và môn học.",
      );
      return;
    }
    if (
      currCode &&
      currentSchedule.days.length > 0 &&
      !isScheduleComplete(currentSchedule)
    ) {
      setError(
        isEn
          ? "Please select a time slot for every study day of your current class, or remove those days."
          : "Chọn slot cho từng ngày của lớp hiện tại, hoặc bỏ ngày đó đi.",
      );
      return;
    }
    if (currCode && targCode && currCode === targCode) {
      setError(
        isEn
          ? "Current class and desired class cannot be the same."
          : "Lớp hiện tại và lớp mong muốn không được trùng nhau.",
      );
      return;
    }

    if (
      targCode &&
      targetSchedule.days.length > 0 &&
      !isScheduleComplete(targetSchedule)
    ) {
      setError(
        isEn
          ? "Please select a time slot for every study day of the desired class, or remove those days."
          : "Chọn slot cho từng ngày của lớp muốn đổi, hoặc bỏ ngày đó đi.",
      );
      return;
    }

    if (expiresAt && expiresAt < todayIso) {
      setError(
        isEn
          ? "Expiration date cannot be in the past."
          : "Thời hạn không được ở trong quá khứ.",
      );
      return;
    }

    const currBuilt =
      currCode && isScheduleComplete(currentSchedule)
        ? buildSchedule(currentSchedule, slotTemplates)
        : undefined;
    const targBuilt =
      targCode && isScheduleComplete(targetSchedule)
        ? buildSchedule(targetSchedule, slotTemplates)
        : undefined;

    setError("");
    setSubmitting(true);
    try {
      await addRequest({
        semesterId: semester.id,
        semesterName: semester.name,
        courseId: course.id,
        courseCode: course.code,
        courseName: course.name,
        currentClassId: currCode ? `cls-custom-${currCode}` : undefined,
        currentClassCode: currCode || undefined,
        currentScheduleText: currBuilt?.text,
        currentDayOfWeek: currBuilt?.firstDayOfWeek,
        currentSlot: currBuilt?.firstSlot,
        currentSchedules: currBuilt?.entries,
        targetClassId: targCode ? `cls-custom-${targCode}` : undefined,
        targetClassCode: targCode || undefined,
        targetScheduleText: targBuilt?.text,
        targetDayOfWeek: targBuilt?.firstDayOfWeek,
        targetSlot: targBuilt?.firstSlot,
        targetSchedules: targBuilt?.entries,
        note: note.trim() || undefined,
        expiresAt,
      });
      if (
        saveClassToProfile &&
        currCode.length >= 2 &&
        currCode !== (student.className || "").trim().toUpperCase()
      ) {
        await updateStudent({ className: currCode }).catch(() => {
          // Request already created; ignore profile save error.
        });
      }
      setNote("");
      setTargetClassCodeInput("");
      setTargetSchedule(EMPTY_SCHEDULE);
      setCurrentSchedule(EMPTY_SCHEDULE);
      setSaveClassToProfile(false);
      onCreated?.({ courseCode: course.code, courseName: course.name });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : isEn
            ? "Could not create swap request. Please try again."
            : "Không tạo được yêu cầu đổi lớp. Thử lại nhé.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const hasCurrentClass = currentClassCodeInput.trim().length > 0;
  const hasTargetClass = targetClassCodeInput.trim().length > 0;

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="space-y-5 rounded-2xl border border-orange-200 bg-white p-5 shadow-sm dark:border-orange-500/35 dark:bg-slate-900 sm:p-6"
    >
      <div className="border-b border-slate-100 pb-4 dark:border-slate-800">
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          {isEn ? "Create New Swap Request" : "Tạo yêu cầu đổi lớp mới"}
        </h2>
        {isFirstRequest && (
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {isEn
              ? "You don't have any swap requests yet. Fill out the form below to post your first one."
              : "Bạn chưa có yêu cầu nào. Điền thông tin lớp và lịch học bên dưới là bắt đầu tìm người đổi được rồi."}
          </p>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-200"
        >
          {error}
        </div>
      )}

      {/* Campus & Semester */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
            {isEn ? "Campus" : "Cơ sở (Campus)"}
          </label>
          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <span className="flex min-w-0 items-center gap-2">
              <MapPin className="h-4 w-4 shrink-0 text-orange-500" />
              <span className="truncate font-semibold">{student.campusName}</span>
            </span>
            <Link
              href="/profile"
              className="shrink-0 text-xs font-semibold text-orange-600 hover:underline dark:text-orange-400"
            >
              {isEn ? "Change" : "Đổi cơ sở"}
            </Link>
          </div>
        </div>

        <div>
          <label
            htmlFor={`${formUid}-semester`}
            className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            {isEn ? "Semester" : "Học kỳ"}
          </label>
          <select
            id={`${formUid}-semester`}
            value={semesterId}
            onChange={(e) => handleSemesterChange(e.target.value)}
            disabled={submitting}
            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            {semesters.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.code})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Course Picker (inline searchable combobox) */}
      <div className="space-y-1.5" ref={coursePickerRef}>
        <label
          id={`${formUid}-course-label`}
          htmlFor={`${formUid}-course-input`}
          className="block text-sm font-medium text-slate-700 dark:text-slate-300"
        >
          {isEn
            ? `Course (${courses.length} courses)`
            : `Môn học (${courses.length} môn)`}
        </label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            id={`${formUid}-course-input`}
            ref={courseSearchInputRef}
            type="text"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={courseDropdownOpen}
            aria-controls={`${formUid}-course-listbox`}
            disabled={submitting}
            value={courseDropdownOpen ? courseSearch : selectedCourseLabel}
            onFocus={() => {
              if (!courseDropdownOpen) {
                setCourseSearch("");
                setHighlightedIdx(0);
                setCourseDropdownOpen(true);
              }
            }}
            onClick={() => {
              if (!courseDropdownOpen) {
                setCourseSearch("");
                setHighlightedIdx(0);
                setCourseDropdownOpen(true);
              }
            }}
            onChange={(e) => {
              if (!courseDropdownOpen) {
                setCourseDropdownOpen(true);
              }
              setCourseSearch(e.target.value);
              setHighlightedIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setCourseDropdownOpen(false);
                setCourseSearch("");
                courseSearchInputRef.current?.blur();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                if (!courseDropdownOpen) {
                  setCourseDropdownOpen(true);
                  setHighlightedIdx(0);
                } else {
                  setHighlightedIdx((prev) =>
                    visibleCourses.length === 0
                      ? 0
                      : (prev + 1) % visibleCourses.length,
                  );
                }
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                if (!courseDropdownOpen) {
                  setCourseDropdownOpen(true);
                  setHighlightedIdx(0);
                } else {
                  setHighlightedIdx((prev) =>
                    visibleCourses.length === 0
                      ? 0
                      : (prev - 1 + visibleCourses.length) %
                        visibleCourses.length,
                  );
                }
              } else if (
                e.key === "Enter" &&
                courseDropdownOpen &&
                visibleCourses.length > 0
              ) {
                e.preventDefault();
                const chosen =
                  visibleCourses[highlightedIdx] || visibleCourses[0];
                if (chosen) handleCourseSelect(chosen.id);
              }
            }}
            placeholder={
              courseDropdownOpen
                ? isEn
                  ? "Search by code or name (e.g. MAI391, PRF192, VOV112...)"
                  : "Gõ mã môn hoặc tên môn (VD: MAI391, PRF192, VOV112...)"
                : isEn
                  ? "Select a course..."
                  : "Chọn môn học..."
            }
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-16 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 hover:border-slate-300 focus:border-orange-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:border-slate-600"
          />
          <div className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
            {courseDropdownOpen && courseSearch && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setCourseSearch("");
                  setHighlightedIdx(0);
                  courseSearchInputRef.current?.focus();
                }}
                aria-label={isEn ? "Clear search" : "Xóa tìm kiếm"}
                className="rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              disabled={submitting}
              tabIndex={-1}
              aria-label={
                courseDropdownOpen
                  ? isEn
                    ? "Close course list"
                    : "Đóng danh sách môn học"
                  : isEn
                    ? "Open course list"
                    : "Mở danh sách môn học"
              }
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (courseDropdownOpen) {
                  setCourseDropdownOpen(false);
                  setCourseSearch("");
                  courseSearchInputRef.current?.blur();
                } else {
                  setCourseSearch("");
                  setHighlightedIdx(0);
                  setCourseDropdownOpen(true);
                  courseSearchInputRef.current?.focus();
                }
              }}
              className="rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <ChevronDown
                className={`h-4 w-4 transition-transform ${
                  courseDropdownOpen ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>

          {courseDropdownOpen && (
            <div className="absolute left-0 right-0 top-full z-20 mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-800">
              <div
                id={`${formUid}-course-listbox`}
                role="listbox"
                aria-labelledby={`${formUid}-course-label`}
                className="max-h-60 overflow-y-auto"
              >
                {visibleCourses.length === 0 ? (
                  <div className="px-3.5 py-3 text-xs text-slate-500 dark:text-slate-400">
                    {isEn
                      ? `No courses matching "${courseSearch}"`
                      : `Không có môn nào khớp "${courseSearch}"`}
                  </div>
                ) : (
                  visibleCourses.map((c, idx) => {
                    const isSelected = c.id === courseId;
                    const isHighlighted = idx === highlightedIdx;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onMouseEnter={() => setHighlightedIdx(idx)}
                        onClick={() => handleCourseSelect(c.id)}
                        className={`flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-sm transition-colors ${
                          isSelected
                            ? "bg-orange-50 font-semibold text-orange-700 dark:bg-orange-500/20 dark:text-orange-300"
                            : isHighlighted
                              ? "bg-slate-100 text-slate-900 dark:bg-slate-700/70 dark:text-slate-100"
                              : "text-slate-700 hover:bg-orange-50/70 dark:text-slate-200 dark:hover:bg-orange-500/15"
                        }`}
                      >
                        <span className="truncate">
                          <span className="font-bold">{c.code}</span>
                          <span className="text-slate-400"> — </span>
                          <span>{c.name}</span>
                        </span>
                        {isSelected && (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-orange-500" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>

              {filteredCourses.length > 80 && (
                <div className="border-t border-slate-100 bg-slate-50 px-3.5 py-2 text-[11px] text-slate-500 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400">
                  {isEn
                    ? `Showing 80 of ${filteredCourses.length} courses — type to narrow down.`
                    : `Đang hiện 80 / ${filteredCourses.length} môn — gõ thêm để lọc.`}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Current Class & Desired Class */}
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2.5">
          <div>
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <label
                htmlFor={`${formUid}-current-class`}
                className="text-sm font-medium text-slate-700 dark:text-slate-300"
              >
                {isEn ? "Your current class" : "Lớp hiện tại của bạn"}
              </label>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {isEn ? "Optional" : "Không bắt buộc"}
              </span>
            </div>
            <input
              id={`${formUid}-current-class`}
              type="text"
              value={currentClassCodeInput}
              autoCapitalize="characters"
              onChange={(e) => handleCurrentClassChange(e.target.value)}
              placeholder={
                isEn
                  ? "Leave blank if not yet assigned (e.g. AI21A01)"
                  : "Bỏ trống nếu chưa có mã lớp (VD: AI21A01)"
              }
              disabled={submitting}
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm uppercase placeholder:normal-case outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            {hasCurrentClass && (
              <label
                htmlFor={`${formUid}-save-class`}
                className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300"
              >
                <input
                  id={`${formUid}-save-class`}
                  type="checkbox"
                  checked={saveClassToProfile}
                  onChange={(e) => setSaveClassToProfile(e.target.checked)}
                  disabled={submitting}
                  className="h-4 w-4 rounded border-slate-300 text-orange-500 focus:ring-orange-500"
                />
                <span>
                  {isEn
                    ? "Save this class to my profile for future requests"
                    : "Lưu thông tin lớp này vào hồ sơ cho các lần tạo sau"}
                </span>
              </label>
            )}
          </div>

          {hasCurrentClass ? (
            <SchedulePicker
              idPrefix={`${formUid}-curr`}
              state={currentSchedule}
              onToggleDay={(k) =>
                setCurrentSchedule((prev) => toggleScheduleDay(prev, k))
              }
              onSelectSlot={(day, slotKey) =>
                setCurrentSchedule((prev) =>
                  selectScheduleSlot(prev, day, slotKey, true),
                )
              }
              onApplyAll={(slotKey) =>
                setCurrentSchedule((prev) => applySlotToAllDays(prev, slotKey))
              }
              slots={slotTemplates}
              disabled={submitting}
              allowDeselectSlot
              isEn={isEn}
            />
          ) : (
            <div className="flex h-[calc(100%-4.25rem)] min-h-[120px] flex-col justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-4 text-xs leading-relaxed text-slate-500 dark:border-slate-700 dark:bg-slate-800/30 dark:text-slate-400">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                {isEn
                  ? "Current class not specified"
                  : "Chưa nhập lớp hiện tại"}
              </p>
              <p className="mt-1">
                {isEn
                  ? "You can leave this blank and still post your request. Enter a class code above if you want to add its study days & slot."
                  : "Bạn có thể bỏ trống và vẫn đăng yêu cầu bình thường. Muốn thêm ngày học và slot hiện tại thì nhập mã lớp ở trên."}
              </p>
            </div>
          )}
        </div>

        <div className="space-y-2.5">
          <div>
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <label
                htmlFor={`${formUid}-target-class`}
                className="text-sm font-medium text-slate-700 dark:text-slate-300"
              >
                {isEn ? "Desired class" : "Lớp mong muốn chuyển sang"}
              </label>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {isEn ? "Optional" : "Không bắt buộc"}
              </span>
            </div>
            <input
              id={`${formUid}-target-class`}
              type="text"
              value={targetClassCodeInput}
              autoCapitalize="characters"
              onChange={(e) => handleTargetClassChange(e.target.value)}
              placeholder={
                isEn
                  ? "Leave blank for any other class (e.g. AI21A02)"
                  : "Bỏ trống nếu lớp nào cũng được (VD: AI21A02)"
              }
              disabled={submitting}
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm uppercase placeholder:normal-case outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          {hasTargetClass ? (
            <SchedulePicker
              idPrefix={`${formUid}-target`}
              state={targetSchedule}
              onToggleDay={(k) =>
                setTargetSchedule((prev) => toggleScheduleDay(prev, k))
              }
              onSelectSlot={(day, slotKey) =>
                setTargetSchedule((prev) =>
                  selectScheduleSlot(prev, day, slotKey, true),
                )
              }
              onApplyAll={(slotKey) =>
                setTargetSchedule((prev) => applySlotToAllDays(prev, slotKey))
              }
              slots={slotTemplates}
              disabled={submitting}
              allowDeselectSlot
              isEn={isEn}
            />
          ) : (
            <div className="flex h-[calc(100%-4.25rem)] min-h-[120px] flex-col justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-4 text-xs leading-relaxed text-slate-500 dark:border-slate-700 dark:bg-slate-800/30 dark:text-slate-400">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                {isEn
                  ? "Open to any compatible class"
                  : "Nhận đổi mọi lớp khác cùng môn"}
              </p>
              <p className="mt-1">
                {isEn
                  ? "Enter a specific class code above if you want to pin its study days & slot. To request a preferred time of day (e.g. afternoon), mention it in the note below."
                  : "Muốn chọn thêm ngày học và slot thì nhập mã lớp cụ thể ở trên. Nếu chỉ cần đổi theo buổi (VD: buổi chiều), ghi vào Ghi chú bên dưới."}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Expiry Date & Note */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor={`${formUid}-expires`}
            className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            {isEn ? "Request expiration date" : "Thời hạn yêu cầu"}
          </label>
          <input
            id={`${formUid}-expires`}
            type="date"
            min={todayIso}
            value={expiresAt}
            onChange={(e) => setExpiresAt(e.target.value)}
            disabled={submitting}
            className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <div>
          <label
            htmlFor={`${formUid}-note`}
            className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            {isEn ? "Optional note" : "Ghi chú (tùy chọn)"}
          </label>
          <input
            id={`${formUid}-note`}
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={submitting}
            placeholder={
              isEn
                ? "e.g. Morning internship conflict, prefer afternoon slot..."
                : "VD: Trùng lịch thực tập buổi sáng, ưu tiên slot chiều..."
            }
            className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>
      </div>

      <div className="flex justify-end gap-3 pt-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {isEn ? "Close" : "Đóng"}
          </button>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center gap-2 rounded-xl bg-orange-500 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-orange-600 disabled:opacity-60"
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle2 className="h-4 w-4" />
          )}
          {submitting
            ? isEn
              ? "Posting..."
              : "Đang đăng..."
            : isEn
              ? "Post Request"
              : "Đăng yêu cầu"}
        </button>
      </div>
    </form>
  );
}
