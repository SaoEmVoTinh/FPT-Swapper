"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  Check,
  Flame,
  Loader2,
  MessageSquare,
  Pause,
  Pencil,
  Play,
  PlusCircle,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

import { AppShell } from "@/components/AppShell";
import { CreateRequestForm } from "@/components/CreateRequestForm";
import { RequestStatusBadge } from "@/components/StatusBadge";
import { apiFetch } from "@/lib/api";
import { useAppState } from "@/lib/app-state";
import { useLocale } from "@/lib/i18n";
import { SwapRequest, SwapRequestStatus, TimetableSlot } from "@/types";

type StatusFilter = "ALL" | "ACTIVE" | "PAUSED" | "MATCHED" | "CLOSED";

const CLOSED_STATUSES: SwapRequestStatus[] = ["COMPLETED", "CANCELLED", "EXPIRED"];

const TKB_DAYS = [
  { key: "T2", labelVi: "Thứ 2", labelEn: "Mon" },
  { key: "T3", labelVi: "Thứ 3", labelEn: "Tue" },
  { key: "T4", labelVi: "Thứ 4", labelEn: "Wed" },
  { key: "T5", labelVi: "Thứ 5", labelEn: "Thu" },
  { key: "T6", labelVi: "Thứ 6", labelEn: "Fri" },
  { key: "T7", labelVi: "Thứ 7", labelEn: "Sat" },
];

const DAY_PARSE_RULES: Array<{ pattern: RegExp; key: string; label: string }> = [
  { pattern: /(?:thứ\s*2|thu\s*2|\bt2\b|\bmon\b)/i, key: "T2", label: "Thứ 2" },
  { pattern: /(?:thứ\s*3|thu\s*3|\bt3\b|\btue\b)/i, key: "T3", label: "Thứ 3" },
  { pattern: /(?:thứ\s*4|thu\s*4|\bt4\b|\bwed\b)/i, key: "T4", label: "Thứ 4" },
  { pattern: /(?:thứ\s*5|thu\s*5|\bt5\b|\bthu\b)/i, key: "T5", label: "Thứ 5" },
  { pattern: /(?:thứ\s*6|thu\s*6|\bt6\b|\bfri\b)/i, key: "T6", label: "Thứ 6" },
  { pattern: /(?:thứ\s*7|thu\s*7|\bt7\b|\bsat\b)/i, key: "T7", label: "Thứ 7" },
];

function getTodayIso(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function formatExpiryDate(iso: string, isEn: boolean): string {
  if (!iso || iso === "—") return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return iso;
  const [, yyyy, mm, dd] = match;
  return isEn ? `${mm}/${dd}/${yyyy}` : `${dd}/${mm}/${yyyy}`;
}

function getDaysUntil(iso: string, todayIso: string): number | null {
  if (!iso || iso === "—" || !todayIso) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  const todayMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayIso.trim());
  if (!match || !todayMatch) return null;
  const target = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const today = Date.UTC(Number(todayMatch[1]), Number(todayMatch[2]) - 1, Number(todayMatch[3]));
  return Math.round((target - today) / (1000 * 60 * 60 * 24));
}

function buildGuestTimetable(requests: SwapRequest[]): TimetableSlot[] {
  const slots: TimetableSlot[] = [];
  const activeStatuses: SwapRequestStatus[] = [
    "ACTIVE",
    "PAUSED",
    "DRAFT",
    "MATCHED",
    "COMPLETED",
  ];

  for (const req of requests) {
    if (!activeStatuses.includes(req.status)) continue;
    const useTarget =
      (req.status === "MATCHED" || req.status === "COMPLETED") &&
      Boolean(req.targetClassCode && req.targetScheduleText);
    const classCode = useTarget && req.targetClassCode ? req.targetClassCode : req.currentClassCode;
    const schedText = useTarget && req.targetScheduleText ? req.targetScheduleText : req.currentScheduleText;
    if (!classCode || !schedText || schedText.startsWith("Theo TKB") || schedText === "Chưa cập nhật lịch") {
      continue;
    }

    // Schedule text may contain several groups separated by ";"
    // e.g. "Thứ 2 & Thứ 4 • Slot 1 (...); Thứ 6 • Slot 3 (...)".
    for (const group of schedText.split(";")) {
      const parts = group.split("•").map((p) => p.trim());
      const daysPart = parts[0] || group;
      const slotPart = parts.slice(1).join(" • ") || group.trim();
      const slotNumMatch = /slot\s*(\d+)/i.exec(slotPart);
      const slotKey = slotNumMatch ? `SLOT_${slotNumMatch[1]}` : slotPart;

      for (const rule of DAY_PARSE_RULES) {
        if (rule.pattern.test(daysPart)) {
          slots.push({
            request_id: req.id,
            course_code: req.courseCode,
            course_name: req.courseName,
            class_code: classCode,
            semester_name: req.semesterName,
            day_key: rule.key,
            day_label: rule.label,
            slot_key: slotKey,
            slot_label: slotPart,
            status: req.status,
          });
        }
      }
    }
  }

  slots.sort((a, b) =>
    `${a.day_key}-${a.slot_key}-${a.course_code}`.localeCompare(
      `${b.day_key}-${b.slot_key}-${b.course_code}`,
    ),
  );
  return slots;
}

export default function MyRequestsPage() {
  const {
    requests,
    matches,
    isAuthenticated,
    updateRequest,
    updateRequestStatus,
    refreshWorkspace,
    actionError,
    clearActionError,
  } = useAppState();
  const { locale } = useLocale();
  const isEn = locale === "en";

  const [todayIso, setTodayIso] = useState("");
  useEffect(() => {
    queueMicrotask(() => setTodayIso(getTodayIso()));
  }, []);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [formPreset, setFormPreset] = useState<{
    courseCode?: string;
    semesterId?: string;
    currentClassCode?: string;
    note?: string;
  }>({});
  const [showTimetable, setShowTimetable] = useState(false);
  const [apiTimetableSlots, setApiTimetableSlots] = useState<TimetableSlot[]>([]);
  const [timetableLoading, setTimetableLoading] = useState(false);
  const [timetableError, setTimetableError] = useState<string | null>(null);
  const [createdBanner, setCreatedBanner] = useState<{
    courseCode: string;
    courseName: string;
  } | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Per-card action states
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editNote, setEditNote] = useState("");
  const [editExpiresAt, setEditExpiresAt] = useState("");
  const [editError, setEditError] = useState<string | null>(null);

  useEffect(() => {
    if (!showTimetable || !isAuthenticated) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setTimetableLoading(true);
        setTimetableError(null);
      }
    });
    apiFetch<TimetableSlot[]>("/class-swap/timetable")
      .then((rows) => {
        if (!cancelled) setApiTimetableSlots(rows);
      })
      .catch(() => {
        if (!cancelled) {
          setTimetableError(
            isEn
              ? "Could not load your weekly timetable. Please try again."
              : "Không tải được thời khóa biểu tuần. Thử lại nhé.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setTimetableLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showTimetable, isAuthenticated, requests, isEn]);

  const timetableSlots = useMemo(
    () => (isAuthenticated ? apiTimetableSlots : buildGuestTimetable(requests)),
    [isAuthenticated, apiTimetableSlots, requests],
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const courseParam = params.get("course");
    const semesterParam = params.get("semester");
    if (params.get("create") === "1") {
      queueMicrotask(() => {
        setShowCreateForm(true);
        if (courseParam || semesterParam) {
          setFormPreset({
            courseCode: courseParam || undefined,
            semesterId: semesterParam || undefined,
          });
          setFormKey((k) => k + 1);
        }
      });
    } else if (courseParam || semesterParam) {
      queueMicrotask(() => {
        setFormPreset({
          courseCode: courseParam || undefined,
          semesterId: semesterParam || undefined,
        });
        setFormKey((k) => k + 1);
      });
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    void refreshWorkspace();
  }, [isAuthenticated, refreshWorkspace]);

  const isFormOpen = showCreateForm || requests.length === 0;

  const counts = useMemo(
    () => ({
      ALL: requests.length,
      ACTIVE: requests.filter((r) => r.status === "ACTIVE").length,
      PAUSED: requests.filter((r) => r.status === "PAUSED").length,
      MATCHED: requests.filter((r) => r.status === "MATCHED").length,
      CLOSED: requests.filter((r) => CLOSED_STATUSES.includes(r.status)).length,
    }),
    [requests],
  );

  const matchByRequestId = useMemo(() => {
    const map = new Map<string, (typeof matches)[number]>();
    for (const m of matches) {
      if (
        m.myRequestId &&
        m.status !== "CANCELLED" &&
        m.status !== "EXPIRED" &&
        !map.has(m.myRequestId)
      ) {
        map.set(m.myRequestId, m);
      }
    }
    return map;
  }, [matches]);

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((req) => {
      if (statusFilter === "CLOSED") {
        if (!CLOSED_STATUSES.includes(req.status)) return false;
      } else if (
        statusFilter !== "ALL" &&
        req.status !== (statusFilter as SwapRequestStatus)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        req.courseCode.toLowerCase().includes(q) ||
        req.courseName.toLowerCase().includes(q) ||
        (req.currentClassCode || "").toLowerCase().includes(q) ||
        (req.targetClassCode || "").toLowerCase().includes(q) ||
        (req.note || "").toLowerCase().includes(q)
      );
    });
  }, [requests, statusFilter, searchQuery]);

  const filterTabs: Array<{ key: StatusFilter; label: string }> = [
    { key: "ALL", label: isEn ? `All (${counts.ALL})` : `Tất cả (${counts.ALL})` },
    { key: "ACTIVE", label: isEn ? `Open (${counts.ACTIVE})` : `Đang mở (${counts.ACTIVE})` },
    { key: "PAUSED", label: isEn ? `Paused (${counts.PAUSED})` : `Tạm ẩn (${counts.PAUSED})` },
    { key: "MATCHED", label: isEn ? `Matched (${counts.MATCHED})` : `Đã Match (${counts.MATCHED})` },
    { key: "CLOSED", label: isEn ? `History (${counts.CLOSED})` : `Lịch sử (${counts.CLOSED})` },
  ];

  const handleStatusChange = async (id: string, status: SwapRequestStatus) => {
    if (busyRequestId) return;
    clearActionError();
    setBusyRequestId(id);
    try {
      await updateRequestStatus(id, status);
      if (confirmCancelId === id) setConfirmCancelId(null);
      if (editingId === id) setEditingId(null);
    } finally {
      setBusyRequestId(null);
    }
  };

  const openInlineEdit = (req: SwapRequest) => {
    setConfirmCancelId(null);
    setEditingId(req.id);
    setEditNote(req.note || "");
    setEditExpiresAt(req.expiresAt && req.expiresAt !== "—" ? req.expiresAt : "");
    setEditError(null);
  };

  const handleSaveEdit = async (reqId: string) => {
    if (busyRequestId) return;
    if (editExpiresAt && todayIso && editExpiresAt < todayIso) {
      setEditError(
        isEn
          ? "Expiration date cannot be in the past."
          : "Thời hạn không được ở trong quá khứ.",
      );
      return;
    }
    setEditError(null);
    setBusyRequestId(reqId);
    try {
      await updateRequest(reqId, {
        note: editNote,
        expiresAt: editExpiresAt || null,
      });
      setEditingId(null);
    } catch {
      setEditError(
        isEn
          ? "Could not save changes. Please try again."
          : "Không lưu được thay đổi. Thử lại nhé.",
      );
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleRecreate = (req: SwapRequest) => {
    setCreatedBanner(null);
    setFormPreset({
      courseCode: req.courseCode,
      semesterId: req.semesterId,
      currentClassCode: req.currentClassCode,
      note: req.note,
    });
    setFormKey((k) => k + 1);
    setShowCreateForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const hasActiveFilter = statusFilter !== "ALL" || searchQuery.trim().length > 0;

  return (
    <AppShell>
      <div className="space-y-6">
        {!isAuthenticated && (
          <div className="flex flex-col gap-3 rounded-2xl border border-orange-200 bg-orange-50/80 p-4 dark:border-orange-500/35 dark:bg-orange-500/15 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-orange-900 dark:text-orange-200">
              {isEn
                ? "You are in guest preview mode. Requests created here are temporary and won't be saved after reload."
                : "Bạn đang xem thử (Khách). Yêu cầu tạo ở đây chỉ lưu tạm, tải lại trang là mất."}
            </p>
            <div className="flex shrink-0 gap-2">
              <Link
                href="/login"
                className="rounded-xl bg-orange-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-600"
              >
                {isEn ? "Sign in" : "Đăng nhập"}
              </Link>
              <Link
                href="/register"
                className="rounded-xl border border-orange-300 bg-white px-3.5 py-2 text-xs font-semibold text-orange-700 hover:bg-orange-50 dark:border-orange-500/40 dark:bg-slate-900 dark:text-orange-300 dark:hover:bg-slate-800"
              >
                {isEn ? "Register" : "Đăng ký"}
              </Link>
            </div>
          </div>
        )}

        {actionError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-200"
          >
            <span>{actionError}</span>
            <button
              type="button"
              onClick={clearActionError}
              className="shrink-0 text-xs font-semibold underline"
            >
              {isEn ? "Dismiss" : "Đóng"}
            </button>
          </div>
        )}

        {createdBanner && (
          <div className="flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-200 sm:flex-row sm:items-center sm:justify-between">
            <span>
              {isEn ? (
                <>
                  Created swap request for <strong>{createdBanner.courseCode}</strong> successfully!
                </>
              ) : (
                <>
                  Đã tạo yêu cầu đổi lớp môn <strong>{createdBanner.courseCode}</strong>!
                </>
              )}
            </span>
            <div className="flex shrink-0 items-center gap-3">
              <Link
                href={`/discover?course=${encodeURIComponent(createdBanner.courseCode)}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Flame className="h-3.5 w-3.5" />
                {isEn ? "Find partners now" : "Tìm người đổi"}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <button
                type="button"
                onClick={() => setCreatedBanner(null)}
                className="text-xs font-semibold underline"
              >
                {isEn ? "Close" : "Đóng"}
              </button>
            </div>
          </div>
        )}

        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              {isEn
                ? `Swap Requests (${requests.length})`
                : `Yêu cầu đổi lớp (${requests.length})`}
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {isEn
                ? "Create new swap requests and manage their status in one place"
                : "Tạo và quản lý các yêu cầu đổi lớp của bạn ở một chỗ"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowTimetable((prev) => !prev)}
              aria-expanded={showTimetable}
              className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${
                showTimetable
                  ? "bg-slate-900 text-white dark:bg-slate-700"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              }`}
            >
              <CalendarDays className="h-4 w-4" />
              {showTimetable
                ? isEn
                  ? "Hide timetable"
                  : "Ẩn TKB tuần"
                : isEn
                  ? "Weekly timetable"
                  : "Xem TKB tuần"}
            </button>
            {requests.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCreatedBanner(null);
                  if (!showCreateForm) {
                    setFormPreset({});
                    setFormKey((k) => k + 1);
                  }
                  setShowCreateForm((prev) => !prev);
                }}
                className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors ${
                  showCreateForm
                    ? "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    : "bg-orange-500 text-white hover:bg-orange-600"
                }`}
              >
                {showCreateForm ? (
                  <>
                    <X className="h-4 w-4" />
                    {isEn ? "Close form" : "Đóng form tạo"}
                  </>
                ) : (
                  <>
                    <PlusCircle className="h-4 w-4" />
                    {isEn ? "New request" : "Tạo yêu cầu mới"}
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Weekly Timetable Drawer */}
        {showTimetable && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {isEn
                    ? "Your current weekly timetable"
                    : "TKB tuần này của bạn"}
                </h2>
                {!isAuthenticated && (
                  <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-semibold text-orange-700 dark:bg-orange-500/20 dark:text-orange-300">
                    {isEn ? "Preview" : "Xem thử"}
                  </span>
                )}
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {isEn
                  ? "Room & lecturer details are confirmed on FAP after the swap"
                  : "Phòng học và giảng viên sẽ hiện trên FAP sau khi đổi xong"}
              </span>
            </div>

            {timetableLoading ? (
              <div className="flex items-center gap-2 py-6 text-xs text-slate-500 dark:text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-orange-500" />
                {isEn ? "Loading weekly timetable..." : "Đang tải thời khóa biểu tuần..."}
              </div>
            ) : timetableError ? (
              <p className="py-3 text-xs text-rose-600 dark:text-rose-300">
                {timetableError}
              </p>
            ) : timetableSlots.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isEn
                  ? "No detailed class schedules found yet. Add a request with study days & time slot to see it here."
                  : "Chưa có lịch học chi tiết cho các lớp hiện tại. Tạo yêu cầu kèm ngày học và slot thì lịch sẽ hiện ở đây."}
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {TKB_DAYS.map((day) => {
                  const dayItems = timetableSlots.filter((s) => s.day_key === day.key);
                  return (
                    <div
                      key={day.key}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/60"
                    >
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        {isEn ? day.labelEn : day.labelVi}
                      </p>
                      {dayItems.length === 0 ? (
                        <p className="mt-1.5 text-[11px] text-slate-400">
                          {isEn ? "Free" : "Trống"}
                        </p>
                      ) : (
                        <div className="mt-2 space-y-1.5">
                          {dayItems.map((slot, idx) => (
                            <div
                              key={`${slot.class_code}-${slot.slot_key}-${idx}`}
                              className="rounded-lg border border-orange-200 bg-white px-2.5 py-2 text-xs dark:border-orange-500/30 dark:bg-slate-900"
                            >
                              <p className="font-bold text-orange-600 dark:text-orange-400">
                                {slot.course_code} - {slot.class_code}
                              </p>
                              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                {slot.slot_label}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Create Form */}
        {isFormOpen && (
          <CreateRequestForm
            key={formKey}
            initialCourseCode={formPreset.courseCode}
            initialSemesterId={formPreset.semesterId}
            initialCurrentClassCode={formPreset.currentClassCode}
            initialNote={formPreset.note}
            isFirstRequest={requests.length === 0}
            onCreated={(created) => {
              setShowCreateForm(false);
              setFormPreset({});
              setCreatedBanner(created);
            }}
            onCancel={
              requests.length > 0 ? () => setShowCreateForm(false) : undefined
            }
          />
        )}

        {/* Filter & Search Bar */}
        {requests.length > 0 && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2">
              {filterTabs.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setStatusFilter(item.key)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                    statusFilter === item.key
                      ? "bg-slate-900 text-white dark:bg-orange-500"
                      : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isEn
                    ? "Filter by course, class, note..."
                    : "Lọc theo môn, lớp, ghi chú..."
                }
                aria-label={
                  isEn ? "Filter swap requests" : "Lọc yêu cầu đổi lớp"
                }
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-8 text-xs outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label={isEn ? "Clear filter" : "Xóa từ khóa lọc"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Request List */}
        {requests.length > 0 && filteredRequests.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {isEn
                ? "No swap requests match the current filter."
                : "Không có yêu cầu nào khớp bộ lọc hiện tại."}
            </p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("ALL");
                  setSearchQuery("");
                }}
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {isEn ? "Reset filters" : "Đặt lại bộ lọc"}
              </button>
            )}
          </div>
        ) : requests.length > 0 ? (
          <div className="grid gap-4">
            {filteredRequests.map((req) => {
              const isBusy = busyRequestId === req.id;
              const isConfirmingCancel = confirmCancelId === req.id;
              const isEditing = editingId === req.id;
              const isClosed = CLOSED_STATUSES.includes(req.status);
              const matchedItem = matchByRequestId.get(req.id);
              const daysLeft = getDaysUntil(req.expiresAt, todayIso);
              const showExpiringSoon =
                (req.status === "ACTIVE" || req.status === "PAUSED") &&
                daysLeft !== null &&
                daysLeft >= 0 &&
                daysLeft <= 2;
              const showOverdue =
                (req.status === "ACTIVE" || req.status === "PAUSED") &&
                daysLeft !== null &&
                daysLeft < 0;

              const cleanCurrentSchedule =
                req.currentScheduleText &&
                !req.currentScheduleText.startsWith("Theo TKB") &&
                req.currentScheduleText !== "Chưa cập nhật lịch"
                  ? req.currentScheduleText
                  : null;
              const cleanTargetSchedule =
                req.targetScheduleText &&
                !req.targetScheduleText.startsWith("Theo TKB")
                  ? req.targetScheduleText
                  : null;

              return (
                <div
                  key={req.id}
                  className={`rounded-2xl border bg-white p-5 shadow-sm transition-shadow hover:shadow-md dark:bg-slate-900 ${
                    isClosed
                      ? "border-slate-200/80 opacity-85 dark:border-slate-800"
                      : "border-slate-200 dark:border-slate-800"
                  }`}
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-bold text-slate-900 dark:text-slate-100">
                          {req.courseCode} — {req.courseName}
                        </span>
                        <RequestStatusBadge status={req.status} />
                        {showExpiringSoon && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                            {daysLeft === 0
                              ? isEn
                                ? "Expires today"
                                : "Hết hạn hôm nay"
                              : isEn
                                ? `${daysLeft}d left`
                                : `Còn ${daysLeft} ngày`}
                          </span>
                        )}
                        {showOverdue && (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
                            {isEn ? "Past due" : "Quá hạn"}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {isEn ? "Semester:" : "Học kỳ:"}{" "}
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {req.semesterName}
                        </span>{" "}
                        • {isEn ? "Expires:" : "Hạn:"}{" "}
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {formatExpiryDate(req.expiresAt, isEn)}
                        </span>
                      </p>

                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-medium text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                          {req.currentClassCode ? (
                            <>
                              {isEn ? "Current:" : "Hiện tại:"}{" "}
                              <strong>{req.currentClassCode}</strong>
                              {cleanCurrentSchedule ? ` (${cleanCurrentSchedule})` : ""}
                            </>
                          ) : isEn ? (
                            "Current: Not specified"
                          ) : (
                            "Hiện tại: Chưa ghi lớp"
                          )}
                        </span>
                        <span className="text-slate-400">→</span>
                        <span className="rounded-lg bg-orange-50 px-2.5 py-1 font-semibold text-orange-700 dark:bg-orange-500/15 dark:text-orange-300">
                          {req.targetClassCode ? (
                            <>
                              {isEn ? "Desired:" : "Mong muốn:"}{" "}
                              <strong>{req.targetClassCode}</strong>
                              {cleanTargetSchedule ? ` (${cleanTargetSchedule})` : ""}
                            </>
                          ) : isEn ? (
                            "Desired: Any other class"
                          ) : (
                            "Mong muốn: Lớp khác bất kỳ"
                          )}
                        </span>
                      </div>

                      {req.scheduleConflictWarning && (
                        <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-200">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          {req.scheduleConflictWarning}
                        </div>
                      )}

                      {req.note && !isEditing && (
                        <p className="text-xs italic text-slate-500 dark:text-slate-400">
                          {isEn ? "Note:" : "Ghi chú:"} {req.note}
                        </p>
                      )}
                    </div>

                    {/* Action Buttons */}
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {req.status === "ACTIVE" && (
                        <>
                          <Link
                            href={`/discover?course=${encodeURIComponent(req.courseCode)}`}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-700 hover:bg-orange-100 dark:border-orange-500/35 dark:bg-orange-500/15 dark:text-orange-300 dark:hover:bg-orange-500/25"
                          >
                            <Flame className="h-3.5 w-3.5" />
                            {isEn ? "Find partners" : "Tìm người đổi"}
                          </Link>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleStatusChange(req.id, "PAUSED")}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Pause className="h-3.5 w-3.5" />
                            )}
                            {isEn ? "Pause" : "Tạm ẩn"}
                          </button>
                        </>
                      )}

                      {req.status === "PAUSED" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleStatusChange(req.id, "ACTIVE")}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Play className="h-3.5 w-3.5" />
                          )}
                          {isEn ? "Resume" : "Mở lại"}
                        </button>
                      )}

                      {(req.status === "ACTIVE" || req.status === "PAUSED") && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              isEditing ? setEditingId(null) : openInlineEdit(req)
                            }
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                              isEditing
                                ? "border-slate-900 bg-slate-900 text-white dark:border-slate-600 dark:bg-slate-700"
                                : "border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            }`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            {isEn ? "Edit" : "Sửa"}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setEditingId(null);
                              setConfirmCancelId(isConfirmingCancel ? null : req.id);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-500/35 dark:text-rose-300 dark:hover:bg-rose-500/15"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            {isEn ? "Cancel" : "Hủy"}
                          </button>
                        </>
                      )}

                      {req.status === "MATCHED" && (
                        <>
                          {matchedItem?.conversationId && (
                            <Link
                              href={`/chat?conv=${encodeURIComponent(matchedItem.conversationId)}`}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-3 py-2 text-xs font-semibold text-white hover:bg-orange-600"
                            >
                              <MessageSquare className="h-3.5 w-3.5" />
                              {isEn ? "Open chat" : "Nhắn tin"}
                            </Link>
                          )}
                          <Link
                            href="/matches"
                            className="inline-flex items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-700 hover:bg-orange-100 dark:border-orange-500/35 dark:bg-orange-500/15 dark:text-orange-300"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            {isEn ? "View match" : "Xem Match"}
                          </Link>
                        </>
                      )}

                      {(req.status === "CANCELLED" || req.status === "EXPIRED") && (
                        <button
                          type="button"
                          onClick={() => handleRecreate(req)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          {isEn ? "Post again" : "Tạo lại"}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Inline Cancel Confirmation */}
                  {isConfirmingCancel && (
                    <div className="mt-4 flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50/90 p-3.5 dark:border-rose-500/35 dark:bg-rose-500/10 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-xs font-medium text-rose-800 dark:text-rose-200">
                        {isEn ? (
                          <>
                            Cancel swap request for <strong>{req.courseCode}</strong>? This action cannot be undone.
                          </>
                        ) : (
                          <>
                            Hủy yêu cầu đổi lớp <strong>{req.courseCode}</strong>? Không hoàn tác được đâu.
                          </>
                        )}
                      </p>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmCancelId(null)}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          {isEn ? "Keep it" : "Giữ lại"}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleStatusChange(req.id, "CANCELLED")}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                        >
                          {isBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          {isEn ? "Confirm cancel" : "Xác nhận hủy"}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Edit Panel (Note & Expiry Date) */}
                  {isEditing && (
                    <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-700 dark:bg-slate-800/60">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          {isEn
                            ? "Edit request note & expiration"
                            : "Chỉnh sửa ghi chú & thời hạn"}
                        </p>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="text-xs text-slate-500 hover:text-slate-700 dark:text-slate-400"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>

                      {editError && (
                        <p className="text-xs font-medium text-rose-600 dark:text-rose-300">
                          {editError}
                        </p>
                      )}

                      <div className="grid gap-3 sm:grid-cols-3">
                        <div>
                          <label
                            htmlFor={`edit-exp-${req.id}`}
                            className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                          >
                            {isEn ? "Expiration date" : "Thời hạn yêu cầu"}
                          </label>
                          <input
                            id={`edit-exp-${req.id}`}
                            type="date"
                            min={todayIso || undefined}
                            value={editExpiresAt}
                            onChange={(e) => setEditExpiresAt(e.target.value)}
                            disabled={isBusy}
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label
                            htmlFor={`edit-note-${req.id}`}
                            className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                          >
                            {isEn ? "Note" : "Ghi chú"}
                          </label>
                          <input
                            id={`edit-note-${req.id}`}
                            type="text"
                            value={editNote}
                            onChange={(e) => setEditNote(e.target.value)}
                            disabled={isBusy}
                            placeholder={
                              isEn
                                ? "Add or update your note..."
                                : "Thêm hoặc sửa ghi chú..."
                            }
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </div>
                      </div>

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setEditingId(null)}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          {isEn ? "Cancel" : "Hủy"}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleSaveEdit(req.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-orange-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="h-3.5 w-3.5" />
                          )}
                          {isEn ? "Save changes" : "Lưu thay đổi"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
