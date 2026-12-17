"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { NotificationToasts, ToastNotice } from "@/components/NotificationToasts";
import { ApiError, apiFetch } from "@/lib/api";
import {
  initSoundUnlock,
  isSoundEnabled,
  playNotificationBell,
  setSoundEnabledPref,
} from "@/lib/sound";
import { RealtimeEvent, RealtimeStatus, useRealtimeSocket } from "@/lib/use-realtime-socket";
import {
  DEMO_CAMPUSES,
  DEMO_CONVERSATIONS,
  DEMO_COURSES,
  DEMO_DISCOVER_CARDS,
  DEMO_MATCHES,
  DEMO_MESSAGES,
  DEMO_NOTIFICATIONS,
  DEMO_REQUESTS,
  DEMO_SEMESTERS,
  GUEST_STUDENT,
  normalizeCampusName,
} from "@/lib/demo-data";
import {
  Campus,
  ConversationItem,
  Course,
  DiscoverCard,
  MatchItem,
  MatchStatus,
  MessageItem,
  NotificationItem,
  Semester,
  StudentProfile,
  SwapRequest,
  SwapRequestStatus,
  SwipeAction,
} from "@/types";

export interface AuthMeResponse {
  id: string;
  email: string;
  student_code: string;
  role: StudentProfile["role"];
  full_name?: string | null;
  major?: string | null;
  class_name?: string | null;
  campus_id?: string | null;
  campus_code?: string | null;
  campus_name?: string | null;
  avatar_url?: string | null;
  bio?: string | null;
  share_contact_after_match?: boolean;
  share_email_after_match?: boolean;
  share_student_code_after_match?: boolean;
  trust_score?: number;
  completed_swaps_count?: number;
  no_show_count?: number;
}

// ───────────────────────── API payloads ─────────────────────────

interface ApiRequest {
  id: string;
  student_id: string;
  semester_id: string;
  course_id: string;
  current_class_id?: string | null;
  target_class_id?: string | null;
  note?: string | null;
  expires_at?: string | null;
  status: SwapRequestStatus;
  created_at: string;
  course_code?: string | null;
  course_name?: string | null;
  semester_name?: string | null;
  current_class_code?: string | null;
  current_schedule_text?: string | null;
  target_class_code?: string | null;
  target_schedule_text?: string | null;
  lecturer_current?: string | null;
  schedule_conflict_warning?: string | null;
}

interface ApiDiscover {
  id: string;
  student_id?: string;
  semester_id?: string;
  course_id?: string;
  current_class_id?: string | null;
  target_class_id?: string | null;
  for_request_id?: string | null;
  is_compatible?: boolean;
  is_same_course?: boolean;
  has_course_conflict?: boolean;
  note?: string | null;
  student_display_name?: string | null;
  student_code_masked?: string | null;
  student_class_name?: string | null;
  major?: string | null;
  campus_name?: string | null;
  semester_name?: string | null;
  course_code?: string | null;
  course_name?: string | null;
  current_class_code?: string | null;
  current_schedule_text?: string | null;
  target_class_code?: string | null;
  target_schedule_text?: string | null;
  lecturer_current?: string | null;
  is_reciprocal_ready: boolean;
  schedule_conflict_warning?: string | null;
  student_trust_score?: number;
  student_completed_swaps?: number;
}

interface ApiMatch {
  id: string;
  status: MatchStatus;
  created_at: string;
  my_request_id?: string | null;
  partner_request_id?: string | null;
  partner_id?: string | null;
  partner_name?: string | null;
  partner_avatar_url?: string | null;
  partner_campus?: string | null;
  course_code?: string | null;
  course_name?: string | null;
  semester_name?: string | null;
  my_class_code?: string | null;
  partner_class_code?: string | null;
  my_confirmed: boolean;
  partner_confirmed: boolean;
  conversation_id?: string | null;
  confirm_deadline_at?: string | null;
  partner_email?: string | null;
  partner_student_code?: string | null;
  partner_trust_score?: number;
  partner_completed_swaps?: number;
  partner_no_shows?: number;
  my_review_submitted?: boolean;
  schedule_conflict_warning?: string | null;
}

interface ApiSwipe {
  match_id?: string | null;
  match_created: boolean;
  match?: ApiMatch | null;
}

interface ApiConversation {
  id: string;
  match_id?: string | null;
  partner_id?: string | null;
  partner_name?: string | null;
  partner_avatar_url?: string | null;
  course_code?: string | null;
  my_class_code?: string | null;
  partner_class_code?: string | null;
  match_status?: MatchStatus | null;
  matches?: Array<{
    match_id: string;
    course_code?: string | null;
    my_class_code?: string | null;
    partner_class_code?: string | null;
    match_status: MatchStatus;
  }>;
  last_message?: string | null;
  last_message_at?: string | null;
  last_message_sender_id?: string | null;
  partner_last_read_at?: string | null;
}

interface ApiNotification {
  id: string;
  notification_type: NotificationItem["type"];
  title: string;
  body: string;
  is_read: boolean;
  reference_id?: string | null;
  created_at: string;
}

// ───────────────────────── Mapping helpers ─────────────────────────

function formatTime(isoOrTime: string): string {
  const d = new Date(isoOrTime);
  if (Number.isNaN(d.getTime())) return isoOrTime;
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function formatRelative(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const minutes = Math.floor((Date.now() - d.getTime()) / 60000);
  if (minutes < 1) return "Vừa xong";
  if (minutes < 60) return `${minutes} phút trước`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} giờ trước`;
  return `${Math.floor(hours / 24)} ngày trước`;
}

function mapRequest(r: ApiRequest): SwapRequest {
  return {
    id: r.id,
    studentId: r.student_id,
    semesterId: r.semester_id,
    semesterName: r.semester_name || "—",
    courseId: r.course_id,
    courseCode: r.course_code || "—",
    courseName: r.course_name || "",
    currentClassId: r.current_class_id || undefined,
    currentClassCode:
      r.current_class_code ||
      (r.current_class_id ? r.current_class_id.slice(0, 8).toUpperCase() : undefined),
    currentScheduleText: r.current_schedule_text || undefined,
    targetClassId: r.target_class_id || undefined,
    targetClassCode:
      r.target_class_code ||
      (r.target_class_id ? r.target_class_id.slice(0, 8).toUpperCase() : undefined),
    targetScheduleText: r.target_schedule_text || undefined,
    note: r.note || undefined,
    expiresAt: r.expires_at ? r.expires_at.slice(0, 10) : "—",
    status: r.status,
    createdAt: r.created_at,
    lecturerCurrent: r.lecturer_current || undefined,
    scheduleConflictWarning: r.schedule_conflict_warning || undefined,
  };
}

function mapDiscover(d: ApiDiscover): DiscoverCard {
  return {
    requestId: d.id,
    studentId: d.student_id,
    myRequestId: d.for_request_id || undefined,
    isCompatible: Boolean(d.is_compatible ?? d.for_request_id),
    isSameCourse: Boolean(d.is_same_course),
    hasCourseConflict: Boolean(d.has_course_conflict),
    semesterId: d.semester_id,
    courseId: d.course_id,
    currentClassId: d.current_class_id || undefined,
    targetClassId: d.target_class_id || undefined,
    studentDisplayName: d.student_display_name || "Sinh viên",
    studentCodeMasked: d.student_code_masked || "****",
    studentClassName: d.student_class_name || undefined,
    campusName: normalizeCampusName(d.campus_name),
    major: d.major || "—",
    semesterName: d.semester_name || "—",
    courseCode: d.course_code || "—",
    courseName: d.course_name || "",
    currentClassCode: d.current_class_code || undefined,
    currentScheduleText: d.current_schedule_text || undefined,
    targetClassCode: d.target_class_code || undefined,
    targetScheduleText: d.target_schedule_text || undefined,
    lecturerCurrent: d.lecturer_current || "Đang cập nhật",
    note: d.note || undefined,
    isReciprocalReady: d.is_reciprocal_ready,
    scheduleConflictWarning: d.schedule_conflict_warning || undefined,
    studentTrustScore: d.student_trust_score ?? 5.0,
    studentCompletedSwaps: d.student_completed_swaps ?? 0,
  };
}

function mapMatch(m: ApiMatch): MatchItem {
  return {
    id: m.id,
    myRequestId: m.my_request_id || "",
    partnerRequestId: m.partner_request_id || "",
    partnerId: m.partner_id || undefined,
    partnerName: m.partner_name || "Sinh viên",
    partnerCampus: normalizeCampusName(m.partner_campus),
    courseCode: m.course_code || "—",
    courseName: m.course_name || "",
    semesterName: m.semester_name || "—",
    myClassCode: m.my_class_code || "—",
    partnerClassCode: m.partner_class_code || "—",
    status: m.status,
    myConfirmed: m.my_confirmed,
    partnerConfirmed: m.partner_confirmed,
    conversationId: m.conversation_id || "",
    createdAt: m.created_at,
    confirmDeadlineAt: m.confirm_deadline_at || undefined,
    partnerEmail: m.partner_email || undefined,
    partnerStudentCode: m.partner_student_code || undefined,
    partnerTrustScore: m.partner_trust_score ?? 5.0,
    partnerCompletedSwaps: m.partner_completed_swaps ?? 0,
    partnerNoShows: m.partner_no_shows ?? 0,
    myReviewSubmitted: Boolean(m.my_review_submitted),
    scheduleConflictWarning: m.schedule_conflict_warning || undefined,
  };
}

function mapConversation(c: ApiConversation, unreadCount: number): ConversationItem {
  return {
    id: c.id,
    matchId: c.match_id || "",
    partnerId: c.partner_id || undefined,
    partnerName: c.partner_name || "Sinh viên",
    partnerAvatarUrl: c.partner_avatar_url || undefined,
    courseCode: c.course_code || "—",
    myClassCode: c.my_class_code || "—",
    partnerClassCode: c.partner_class_code || "—",
    matchStatus: c.match_status || "PENDING_CONFIRMATION",
    matches: (c.matches || []).map((m) => ({
      matchId: m.match_id,
      courseCode: m.course_code || "—",
      myClassCode: m.my_class_code || "—",
      partnerClassCode: m.partner_class_code || "—",
      matchStatus: m.match_status || "PENDING_CONFIRMATION",
    })),
    lastMessage: c.last_message || "Hai bạn đã Match! Nhắn nhau chốt lịch đổi lớp thôi.",
    lastMessageAt: c.last_message_at ? formatTime(c.last_message_at) : undefined,
    partnerLastReadAt: c.partner_last_read_at || undefined,
    unreadCount,
  };
}

function mapNotification(n: ApiNotification): NotificationItem {
  const combined = `${n.title} ${n.body}`.toLowerCase();
  let href: string | undefined;
  if (n.notification_type === "MESSAGE") {
    href = n.reference_id
      ? `/chat?conv=${encodeURIComponent(n.reference_id)}`
      : "/chat";
  } else if (/vừa like|thích yêu cầu|vào discover/.test(combined)) {
    href = "/discover";
  } else if (/vòng đổi|3 bên/.test(combined)) {
    href = "/discover";
  } else if (/yêu cầu đổi lớp sắp hết hạn/.test(combined)) {
    href = "/requests";
  } else if (n.notification_type === "MATCH") {
    href = "/matches";
  }
  return {
    id: n.id,
    title: n.title,
    body: n.body,
    type: n.notification_type,
    isRead: n.is_read,
    createdAt: formatRelative(n.created_at),
    href,
  };
}

async function safeFetch<T>(path: string, options?: RequestInit): Promise<T | null> {
  try {
    return await apiFetch<T>(path, options);
  } catch {
    return null;
  }
}

const STORAGE_STUDENT_KEY = "fpt_classswap_student_v1";
const STORAGE_ACADEMIC_CATALOG_KEY = "fpt_classswap_academic_catalog_v1";
const ACADEMIC_CATALOG_TTL_MS = 30 * 60 * 1000;
const WORKSPACE_POLL_INTERVAL_MS = 60_000;
const WORKSPACE_REFRESH_COOLDOWN_MS = 20_000;

interface CachedAcademicCatalog {
  savedAt: number;
  campuses: Campus[];
  semesters: Semester[];
  courses: Course[];
}

function readCachedAcademicCatalog(): CachedAcademicCatalog | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_ACADEMIC_CATALOG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedAcademicCatalog;
    if (
      !parsed ||
      typeof parsed.savedAt !== "number" ||
      Date.now() - parsed.savedAt > ACADEMIC_CATALOG_TTL_MS ||
      !Array.isArray(parsed.campuses) ||
      !Array.isArray(parsed.semesters) ||
      !Array.isArray(parsed.courses) ||
      parsed.campuses.length === 0 ||
      parsed.semesters.length === 0 ||
      parsed.courses.length === 0
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedAcademicCatalog(catalog: Omit<CachedAcademicCatalog, "savedAt">): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      STORAGE_ACADEMIC_CATALOG_KEY,
      JSON.stringify({ ...catalog, savedAt: Date.now() })
    );
  } catch {
    // ignore storage quota errors
  }
}

function sanitizeCampuses(list: Campus[]): Campus[] {
  return list.map((c) => ({ ...c, name: normalizeCampusName(c.name) }));
}

interface AppStateContextValue {
  student: StudentProfile;
  campuses: Campus[];
  semesters: Semester[];
  courses: Course[];
  isAuthenticated: boolean;
  setAuthenticatedUser: (me: AuthMeResponse) => void;
  refreshAuth: () => Promise<AuthMeResponse | null>;
  logout: () => Promise<void>;
  updateStudent: (patch: Partial<StudentProfile>) => Promise<void>;
  requests: SwapRequest[];
  /** Creates a request. When logged in it is saved to the database; throws ApiError on failure. */
  addRequest: (req: Omit<SwapRequest, "id" | "studentId" | "status" | "createdAt">) => Promise<void>;
  updateRequest: (
    id: string,
    patch: { note?: string | null; expiresAt?: string | null }
  ) => Promise<void>;
  updateRequestStatus: (id: string, status: SwapRequestStatus) => Promise<void>;
  discoverCards: DiscoverCard[];
  swipeCard: (
    requestId: string,
    action: SwipeAction
  ) => Promise<{
    matched: boolean;
    swiped?: boolean;
    match?: MatchItem;
    targetDisplayName?: string;
    targetCourseCode?: string;
    targetClassCode?: string;
    needsRequest?: boolean;
    needsRequestReason?: "MISSING" | "DIFFERENT_SEMESTER" | "PAUSED";
    existingSemesterName?: string;
    pausedRequestId?: string;
  }>;
  undoLastSwipe: () => Promise<boolean>;
  blockStudent: (targetStudentId: string, reason?: string) => Promise<void>;
  submitReport: (payload: {
    conversationId?: string;
    reportedStudentId?: string;
    reason: string;
    details?: string;
  }) => Promise<void>;
  reviewMatch: (
    matchId: string,
    payload: { rating: number; outcome: "SUCCESS" | "NO_SHOW"; comment?: string }
  ) => Promise<void>;
  matches: MatchItem[];
  updateMatchStatus: (
    matchId: string,
    action: "confirm" | "decline" | "complete"
  ) => Promise<void>;
  conversations: ConversationItem[];
  messages: MessageItem[];
  typingByConv: Record<string, boolean>;
  sendMessage: (conversationId: string, content: string) => void;
  sendTyping: (conversationId: string, isTyping: boolean) => void;
  markConversationRead: (conversationId: string) => void;
  loadConversationMessages: (conversationId: string, opts?: { silent?: boolean }) => Promise<void>;
  realtimeStatus: RealtimeStatus;
  notifications: NotificationItem[];
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => Promise<void>;
  deleteNotification: (id: string) => Promise<void>;
  clearReadNotifications: () => Promise<void>;
  unreadNotificationsCount: number;
  unreadMessagesCount: number;
  refreshWorkspace: (options?: { force?: boolean }) => Promise<void>;
  soundEnabled: boolean;
  toggleSound: () => void;
  actionError: string | null;
  clearActionError: () => void;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [student, setStudent] = useState<StudentProfile>(GUEST_STUDENT);
  const [campuses, setCampuses] = useState<Campus[]>(DEMO_CAMPUSES);
  const [semesters, setSemesters] = useState<Semester[]>(DEMO_SEMESTERS);
  const [courses, setCourses] = useState<Course[]>(DEMO_COURSES);
  const [requests, setRequests] = useState<SwapRequest[]>(DEMO_REQUESTS);
  const [discoverCards, setDiscoverCards] = useState<DiscoverCard[]>(DEMO_DISCOVER_CARDS);
  const [matches, setMatches] = useState<MatchItem[]>(DEMO_MATCHES);
  const [conversations, setConversations] = useState<ConversationItem[]>(DEMO_CONVERSATIONS);
  const [messages, setMessages] = useState<MessageItem[]>(DEMO_MESSAGES);
  const [typingByConv, setTypingByConv] = useState<Record<string, boolean>>({});
  const typingTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const [notifications, setNotifications] = useState<NotificationItem[]>(DEMO_NOTIFICATIONS);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const [backendAuthed, setBackendAuthed] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const workspaceOwnerRef = useRef<string | null>(null);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const notifsInitializedRef = useRef(false);
  const seenConvStampRef = useRef<Map<string, string>>(new Map());
  const convsInitializedRef = useRef(false);
  const seenWsMessageIdsRef = useRef<Set<string>>(new Set());
  const loadedConvMsgsRef = useRef<Set<string>>(new Set());
  const lastFetchedMsgAtRef = useRef<Map<string, string>>(new Map());
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const refreshSeqRef = useRef(0);
  const lastWorkspaceRefreshAtRef = useRef(0);
  const workspaceRefreshInFlightRef = useRef(false);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: ToastNotice) => {
      setToasts((prev) => {
        if (prev.some((p) => p.id === toast.id)) return prev;
        return [toast, ...prev].slice(0, 3);
      });
      const existing = toastTimersRef.current.get(toast.id);
      if (existing) clearTimeout(existing);
      const timer = setTimeout(() => {
        toastTimersRef.current.delete(toast.id);
        setToasts((prev) => prev.filter((t) => t.id !== toast.id));
      }, 6000);
      toastTimersRef.current.set(toast.id, timer);
    },
    []
  );

  const reportError = useCallback((err: unknown, fallback: string) => {
    setActionError(err instanceof ApiError ? err.message : fallback);
  }, []);

  /** Reload requests / discover / matches / conversations / notifications from the database. */
  const refreshWorkspace = useCallback(async (options?: { force?: boolean }) => {
    const force = Boolean(options?.force);
    const now = Date.now();
    if (!force) {
      if (workspaceRefreshInFlightRef.current) return;
      if (now - lastWorkspaceRefreshAtRef.current < WORKSPACE_REFRESH_COOLDOWN_MS) return;
    }
    workspaceRefreshInFlightRef.current = true;
    lastWorkspaceRefreshAtRef.current = now;
    const seq = ++refreshSeqRef.current;
    try {
      const [reqs, cards, ms, convs, notifs] = await Promise.all([
        safeFetch<ApiRequest[]>("/class-swap/requests/me"),
        safeFetch<ApiDiscover[]>("/class-swap/discover"),
        safeFetch<ApiMatch[]>("/class-swap/matches"),
        safeFetch<ApiConversation[]>("/conversations"),
        safeFetch<ApiNotification[]>("/notifications"),
      ]);
      if (seq !== refreshSeqRef.current) return;
      lastWorkspaceRefreshAtRef.current = Date.now();
      if (reqs) setRequests(reqs.map(mapRequest));
      if (cards) setDiscoverCards(cards.map(mapDiscover));
      if (ms) setMatches(ms.map(mapMatch));

      let ringMessage = false;
      let ringNotification = false;

      const onChatPage =
        typeof window !== "undefined" && window.location.pathname.startsWith("/chat");

      if (convs) {
        const nextStamps = new Map<string, string>();
        const bumpedUnread = new Set<string>();
        for (const c of convs) {
          const stamp = c.last_message_at || "";
          nextStamps.set(c.id, stamp);
          const prevStamp = seenConvStampRef.current.get(c.id);
          if (
            convsInitializedRef.current &&
            stamp &&
            stamp !== prevStamp &&
            c.last_message_sender_id &&
            c.last_message_sender_id !== workspaceOwnerRef.current
          ) {
            ringMessage = true;
            bumpedUnread.add(c.id);
            if (!onChatPage) {
              pushToast({
                id: `msg-${c.id}-${stamp}`,
                type: "MESSAGE",
                title: `Tin nhắn từ ${c.partner_name || "Đối tác"}`,
                body: c.last_message || "Bạn có tin nhắn mới.",
                href: `/chat?conv=${encodeURIComponent(c.id)}`,
              });
            }
          }
        }
        seenConvStampRef.current = nextStamps;
        convsInitializedRef.current = true;

        setConversations((prev) =>
          convs.map((c) => {
            const prevUnread = prev.find((p) => p.id === c.id)?.unreadCount ?? 0;
            return mapConversation(c, bumpedUnread.has(c.id) ? prevUnread + 1 : prevUnread);
          })
        );
      }

      if (notifs) {
        const tabHidden =
          typeof document !== "undefined" && document.visibilityState === "hidden";
        const canBrowserNotify =
          tabHidden &&
          typeof window !== "undefined" &&
          "Notification" in window &&
          Notification.permission === "granted";

        for (const n of notifs) {
          if (notifsInitializedRef.current && !n.is_read && !seenNotifIdsRef.current.has(n.id)) {
            ringNotification = true;
            const mapped = mapNotification(n);
            pushToast({
              id: `notif-${n.id}`,
              notificationId: n.id,
              type: mapped.type,
              title: mapped.title,
              body: mapped.body,
              href: mapped.href || "/notifications",
            });
            if (canBrowserNotify) {
              try {
                new Notification(mapped.title, {
                  body: mapped.body,
                  icon: "/icon-192.png",
                });
              } catch {
                // ignore native notification error
              }
            }
          }
          seenNotifIdsRef.current.add(n.id);
        }
        notifsInitializedRef.current = true;
        setNotifications(notifs.map(mapNotification));
      }

      if (ringMessage) {
        playNotificationBell("message");
      } else if (ringNotification) {
        playNotificationBell("notification");
      }
    } finally {
      if (seq === refreshSeqRef.current) {
        workspaceRefreshInFlightRef.current = false;
      }
    }
  }, [pushToast]);

  const applyAuthMe = useCallback(
    (me: AuthMeResponse, campusList: Campus[]) => {
      const matchedCampus = campusList.find(
        (c) => c.id === me.campus_id || (me.campus_code && c.code === me.campus_code)
      );
      const fallbackName = me.email ? me.email.split("@")[0] : "Sinh viên";
      const nextProfile: StudentProfile = {
        id: me.id,
        email: me.email,
        studentCode: me.student_code,
        role: me.role,
        fullName: me.full_name?.trim() || fallbackName,
        major: me.major?.trim() || "Software Engineering",
        className: me.class_name?.trim().toUpperCase() || undefined,
        campusId: me.campus_id || matchedCampus?.id || campusList[0]?.id || "campus-hl",
        campusName: normalizeCampusName(me.campus_name || matchedCampus?.name || "Hà Nội"),
        avatarUrl: me.avatar_url || undefined,
        bio: me.bio || undefined,
        shareContactAfterMatch: Boolean(me.share_contact_after_match),
        shareEmailAfterMatch: Boolean(me.share_email_after_match),
        shareStudentCodeAfterMatch: Boolean(me.share_student_code_after_match),
        trustScore: me.trust_score ?? 5.0,
        completedSwapsCount: me.completed_swaps_count ?? 0,
        noShowCount: me.no_show_count ?? 0,
      };
      setBackendAuthed(true);
      setStudent(nextProfile);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(STORAGE_STUDENT_KEY, JSON.stringify(nextProfile));
        } catch {
          // ignore storage error
        }
      }

      // A different account logged in → drop everything the previous one saw.
      if (workspaceOwnerRef.current !== me.id) {
        workspaceOwnerRef.current = me.id;
        seenNotifIdsRef.current = new Set();
        notifsInitializedRef.current = false;
        seenConvStampRef.current = new Map();
        convsInitializedRef.current = false;
        seenWsMessageIdsRef.current = new Set();
        loadedConvMsgsRef.current = new Set();
        lastFetchedMsgAtRef.current = new Map();
        setRequests([]);
        setDiscoverCards([]);
        setMatches([]);
        setConversations([]);
        setMessages([]);
        setNotifications([]);
      }
      void refreshWorkspace({ force: true });
    },
    [refreshWorkspace]
  );

  const setAuthenticatedUser = useCallback(
    (me: AuthMeResponse) => {
      applyAuthMe(me, campuses);
    },
    [applyAuthMe, campuses]
  );

  const clearAuthSession = useCallback(() => {
    workspaceOwnerRef.current = null;
    seenNotifIdsRef.current = new Set();
    notifsInitializedRef.current = false;
    seenConvStampRef.current = new Map();
    convsInitializedRef.current = false;
    seenWsMessageIdsRef.current = new Set();
    loadedConvMsgsRef.current = new Set();
    lastFetchedMsgAtRef.current = new Map();
    lastWorkspaceRefreshAtRef.current = 0;
    setBackendAuthed(false);
    setStudent(GUEST_STUDENT);
    setRequests(DEMO_REQUESTS);
    setDiscoverCards(DEMO_DISCOVER_CARDS);
    setMatches(DEMO_MATCHES);
    setConversations(DEMO_CONVERSATIONS);
    setMessages(DEMO_MESSAGES);
    setNotifications(DEMO_NOTIFICATIONS);
    setToasts([]);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem(STORAGE_STUDENT_KEY);
      } catch {
        // ignore storage error
      }
    }
  }, []);

  const refreshAuth = useCallback(async (): Promise<AuthMeResponse | null> => {
    try {
      const me = await apiFetch<AuthMeResponse>("/auth/me");
      applyAuthMe(me, campuses);
      return me;
    } catch {
      clearAuthSession();
      return null;
    }
  }, [applyAuthMe, campuses, clearAuthSession]);

  const logout = useCallback(async () => {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } catch {
      // ignore logout error
    }
    clearAuthSession();
  }, [clearAuthSession]);

  useEffect(() => {
    let active = true;

    initSoundUnlock();
    queueMicrotask(() => {
      if (!active) return;
      setSoundEnabled(isSoundEnabled());
      // Hydrate cached account right after initial hydration pass to avoid SSR mismatch.
      if (typeof window !== "undefined") {
        try {
          const cached = window.localStorage.getItem(STORAGE_STUDENT_KEY);
          if (cached) {
            const parsed = JSON.parse(cached) as StudentProfile;
            parsed.campusName = normalizeCampusName(parsed.campusName);
            setStudent(parsed);
            setBackendAuthed(true);
            workspaceOwnerRef.current = parsed.id;
            setRequests([]);
            setDiscoverCards([]);
            setMatches([]);
            setConversations([]);
            setMessages([]);
            setNotifications([]);
          }
        } catch {
          // ignore parse error
        }
      }
    });

    (async () => {
      const cachedCatalog = readCachedAcademicCatalog();
      const mePromise = apiFetch<AuthMeResponse>("/auth/me").catch(() => null);
      const publicFetchOpts: RequestInit = { credentials: "omit" };
      const campusesPromise = cachedCatalog
        ? Promise.resolve(cachedCatalog.campuses)
        : safeFetch<Campus[]>("/academic/campuses", publicFetchOpts);
      const semestersPromise = cachedCatalog
        ? Promise.resolve(null)
        : safeFetch<
            Array<{ id: string; code: string; name: string; is_active: boolean }>
          >("/academic/semesters", publicFetchOpts);
      const coursesPromise = cachedCatalog
        ? Promise.resolve(cachedCatalog.courses)
        : safeFetch<Course[]>("/academic/courses", publicFetchOpts);

      let loadedCampuses = DEMO_CAMPUSES;
      const [me, dbCampuses] = await Promise.all([mePromise, campusesPromise]);
      if (!active) return;

      if (dbCampuses && dbCampuses.length > 0) {
        loadedCampuses = sanitizeCampuses(dbCampuses);
        setCampuses(loadedCampuses);
      }

      if (me) {
        applyAuthMe(me, loadedCampuses);
      } else {
        clearAuthSession();
      }

      if (cachedCatalog) {
        setSemesters(cachedCatalog.semesters);
        setCourses(cachedCatalog.courses);
        return;
      }

      const [dbSemesters, dbCourses] = await Promise.all([
        semestersPromise,
        coursesPromise,
      ]);
      if (!active) return;

      let mappedSemesters: Semester[] | null = null;
      if (dbSemesters && dbSemesters.length > 0) {
        mappedSemesters = dbSemesters.map((s) => ({
          id: s.id,
          code: s.code,
          name: s.name,
          isActive: s.is_active,
        }));
        setSemesters(mappedSemesters);
      }
      if (dbCourses && dbCourses.length > 0) {
        setCourses(dbCourses);
      }
      if (
        dbCampuses &&
        dbCampuses.length > 0 &&
        mappedSemesters &&
        mappedSemesters.length > 0 &&
        dbCourses &&
        dbCourses.length > 0
      ) {
        writeCachedAcademicCatalog({
          campuses: loadedCampuses,
          semesters: mappedSemesters,
          courses: dbCourses,
        });
      }
    })();
    return () => {
      active = false;
    };
  }, [applyAuthMe, clearAuthSession]);

  // Keep Discover / Matches fresh even when the realtime socket is unavailable (e.g. serverless hosting).
  useEffect(() => {
    if (!backendAuthed) return;
    const timer = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void refreshWorkspace();
      }
    }, WORKSPACE_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [backendAuthed, refreshWorkspace]);

  const handleRealtimeEvent = useCallback(
    (event: RealtimeEvent) => {
      if (
        event.type === "match.created" ||
        event.type === "match.updated" ||
        event.type === "notification.created"
      ) {
        void refreshWorkspace({ force: true });
        return;
      }
      if (event.type === "chat.typing" && event.data) {
        const d = event.data as {
          conversation_id?: string;
          student_id?: string;
          is_typing?: boolean;
        };
        if (d.conversation_id && d.student_id !== student.id) {
          const cid = d.conversation_id;
          const isTyping = Boolean(d.is_typing);
          setTypingByConv((prev) => ({ ...prev, [cid]: isTyping }));
          const existingTimer = typingTimersRef.current.get(cid);
          if (existingTimer) clearTimeout(existingTimer);
          if (isTyping) {
            const t = setTimeout(() => {
              setTypingByConv((prev) => ({ ...prev, [cid]: false }));
            }, 3500);
            typingTimersRef.current.set(cid, t);
          }
        }
        return;
      }
      if (event.type === "chat.read" && event.data) {
        const d = event.data as {
          conversation_id?: string;
          reader_id?: string;
          read_at?: string;
        };
        if (d.conversation_id && d.read_at && d.reader_id !== student.id) {
          setConversations((prev) =>
            prev.map((c) =>
              c.id === d.conversation_id ? { ...c, partnerLastReadAt: d.read_at } : c
            )
          );
        }
        return;
      }
      if (event.type === "chat.message.new" && event.data) {
        const raw = event.data as {
          id: string;
          conversation_id: string;
          sender_id: string;
          client_message_id?: string | null;
          content: string;
          attachment_url?: string | null;
          message_type?: "TEXT" | "IMAGE" | "SYSTEM";
          created_at: string;
        };
        const incoming: MessageItem = {
          id: raw.id,
          conversationId: raw.conversation_id,
          senderId: raw.sender_id,
          clientMessageId: raw.client_message_id || raw.id,
          content: raw.content,
          attachmentUrl: raw.attachment_url || undefined,
          messageType: raw.message_type || "TEXT",
          rawCreatedAt: raw.created_at,
          createdAt: formatTime(raw.created_at),
          pending: false,
          failed: false,
        };

        if (raw.created_at) {
          lastFetchedMsgAtRef.current.set(incoming.conversationId, raw.created_at);
          seenConvStampRef.current.set(incoming.conversationId, raw.created_at);
        }

        if (
          incoming.senderId !== student.id &&
          !seenWsMessageIdsRef.current.has(incoming.id)
        ) {
          seenWsMessageIdsRef.current.add(incoming.id);
          playNotificationBell("message");
          const onChatPage =
            typeof window !== "undefined" && window.location.pathname.startsWith("/chat");
          if (!onChatPage) {
            pushToast({
              id: `ws-msg-${incoming.id}`,
              type: "MESSAGE",
              title: "Tin nhắn mới",
              body: incoming.content,
              href: `/chat?conv=${encodeURIComponent(incoming.conversationId)}`,
            });
          }
        }

        setMessages((prev) => {
          const idx = prev.findIndex(
            (m) =>
              m.id === incoming.id ||
              (incoming.clientMessageId && m.clientMessageId === incoming.clientMessageId)
          );
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = incoming;
            return copy;
          }
          return [...prev, incoming];
        });

        setConversations((prev) =>
          prev.map((c) =>
            c.id === incoming.conversationId
              ? {
                  ...c,
                  lastMessage: incoming.content,
                  lastMessageAt: incoming.createdAt,
                  unreadCount:
                    incoming.senderId === student.id ? c.unreadCount : c.unreadCount + 1,
                }
              : c
          )
        );
      } else if (event.type === "error" && event.client_message_id) {
        setMessages((prev) =>
          prev.map((m) =>
            m.clientMessageId === event.client_message_id
              ? { ...m, pending: false, failed: true }
              : m
          )
        );
      }
    },
    [student.id, refreshWorkspace, pushToast]
  );

  const { status: realtimeStatus, sendEvent } = useRealtimeSocket({
    enabled: backendAuthed,
    onEvent: handleRealtimeEvent,
  });

  const loadConversationMessages = useCallback(
    async (conversationId: string, opts?: { silent?: boolean }) => {
      if (!backendAuthed) return;
      try {
        const afterCursor = opts?.silent
          ? lastFetchedMsgAtRef.current.get(conversationId)
          : undefined;
        const query = afterCursor
          ? `/conversations/${conversationId}/messages?limit=50&after=${encodeURIComponent(afterCursor)}`
          : `/conversations/${conversationId}/messages?limit=50`;

        const rows = await apiFetch<
          Array<{
            id: string;
            conversation_id: string;
            sender_id: string;
            client_message_id?: string | null;
            content: string;
            attachment_url?: string | null;
            message_type?: "TEXT" | "IMAGE" | "SYSTEM";
            created_at: string;
          }>
        >(query);

        if (afterCursor && rows.length === 0) {
          setConversations((prev) =>
            prev.some((c) => c.id === conversationId && c.unreadCount > 0)
              ? prev.map((c) => (c.id === conversationId ? { ...c, unreadCount: 0 } : c))
              : prev
          );
          return;
        }

        const mapped: MessageItem[] = rows
          .slice()
          .reverse()
          .map((r) => ({
            id: r.id,
            conversationId: r.conversation_id,
            senderId: r.sender_id,
            clientMessageId: r.client_message_id || r.id,
            content: r.content,
            attachmentUrl: r.attachment_url || undefined,
            messageType: r.message_type || "TEXT",
            rawCreatedAt: r.created_at,
            createdAt: formatTime(r.created_at),
          }));

        const isInitialized = loadedConvMsgsRef.current.has(conversationId);
        const prevKnownStamp = seenConvStampRef.current.get(conversationId);
        const prevKnownMs = prevKnownStamp ? new Date(prevKnownStamp).getTime() : 0;
        let hasNewIncoming = false;
        for (const m of mapped) {
          if (!seenWsMessageIdsRef.current.has(m.id)) {
            seenWsMessageIdsRef.current.add(m.id);
            const msgMs = m.rawCreatedAt ? new Date(m.rawCreatedAt).getTime() : 0;
            const alreadyNotifiedByWorkspace =
              Boolean(prevKnownStamp) &&
              (m.rawCreatedAt === prevKnownStamp ||
                (!Number.isNaN(prevKnownMs) && !Number.isNaN(msgMs) && msgMs <= prevKnownMs));
            if (
              opts?.silent &&
              isInitialized &&
              m.senderId !== workspaceOwnerRef.current &&
              !alreadyNotifiedByWorkspace
            ) {
              hasNewIncoming = true;
            }
          }
        }
        loadedConvMsgsRef.current.add(conversationId);

        const latest = mapped.length > 0 ? mapped[mapped.length - 1] : null;
        if (latest?.rawCreatedAt) {
          seenConvStampRef.current.set(conversationId, latest.rawCreatedAt);
          lastFetchedMsgAtRef.current.set(conversationId, latest.rawCreatedAt);
        }
        if (hasNewIncoming) {
          playNotificationBell("message");
        }

        setMessages((prev) => {
          if (afterCursor) {
            const next = [...prev];
            for (const incoming of mapped) {
              const idx = next.findIndex(
                (m) =>
                  m.id === incoming.id ||
                  (incoming.clientMessageId && m.clientMessageId === incoming.clientMessageId)
              );
              if (idx >= 0) {
                next[idx] = incoming;
              } else {
                next.push(incoming);
              }
            }
            return next;
          }

          const others = prev.filter((m) => m.conversationId !== conversationId);
          const pendingLocal = prev.filter(
            (m) =>
              m.conversationId === conversationId &&
              m.pending &&
              !mapped.some((s) => s.clientMessageId === m.clientMessageId)
          );
          return [...others, ...mapped, ...pendingLocal];
        });
        setConversations((prev) =>
          prev.map((c) =>
            c.id === conversationId
              ? {
                  ...c,
                  unreadCount: 0,
                  ...(latest
                    ? { lastMessage: latest.content, lastMessageAt: latest.createdAt }
                    : {}),
                }
              : c
          )
        );
        if (!opts?.silent) {
          void apiFetch(`/conversations/${conversationId}/read`, { method: "POST" }).catch(
            () => {}
          );
        }
      } catch {
        // Ignore if conversation is local demo only
      }
    },
    [backendAuthed]
  );

  const updateStudent = async (patch: Partial<StudentProfile>) => {
    const cleanedPatch: Partial<StudentProfile> = {
      ...patch,
      ...(patch.campusName ? { campusName: normalizeCampusName(patch.campusName) } : {}),
    };
    if (backendAuthed) {
      await apiFetch("/students/me", {
        method: "PUT",
        body: JSON.stringify({
          full_name: cleanedPatch.fullName,
          major: cleanedPatch.major,
          class_name: cleanedPatch.className,
          campus_id: cleanedPatch.campusId,
          avatar_url: cleanedPatch.avatarUrl,
          bio: cleanedPatch.bio,
          share_contact_after_match: cleanedPatch.shareContactAfterMatch,
        }),
      });
    }
    setStudent((prev) => {
      const next = { ...prev, ...cleanedPatch };
      if (backendAuthed && typeof window !== "undefined") {
        try {
          window.localStorage.setItem(STORAGE_STUDENT_KEY, JSON.stringify(next));
        } catch {
          // ignore storage error
        }
      }
      return next;
    });
    if (backendAuthed) {
      // Campus/major changes can change which candidates are visible.
      void refreshWorkspace({ force: true });
    }
  };

  const addRequest = async (
    req: Omit<SwapRequest, "id" | "studentId" | "status" | "createdAt">
  ) => {
    if (backendAuthed) {
      const uuidRe =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      await apiFetch("/class-swap/requests", {
        method: "POST",
        body: JSON.stringify({
          semester_id: req.semesterId,
          course_id: req.courseId,
          ...(req.currentClassId && uuidRe.test(req.currentClassId)
            ? { current_class_id: req.currentClassId }
            : req.currentClassCode
              ? {
                  current_class_code: req.currentClassCode,
                  current_day_of_week: req.currentDayOfWeek ?? null,
                  current_slot: req.currentSlot ?? null,
                  current_schedules: (req.currentSchedules ?? []).map((e) => ({
                    day_of_week: e.dayOfWeek,
                    slot: e.slot,
                  })),
                }
              : {}),
          ...(req.targetClassId && uuidRe.test(req.targetClassId)
            ? { target_class_id: req.targetClassId }
            : req.targetClassCode
              ? {
                  target_class_code: req.targetClassCode,
                  target_day_of_week: req.targetDayOfWeek ?? null,
                  target_slot: req.targetSlot ?? null,
                  target_schedules: (req.targetSchedules ?? []).map((e) => ({
                    day_of_week: e.dayOfWeek,
                    slot: e.slot,
                  })),
                }
              : {}),
          note: req.note ?? null,
          expires_at: req.expiresAt ? `${req.expiresAt}T23:59:59Z` : null,
        }),
      });
      await refreshWorkspace({ force: true });
      return;
    }

    const newReq: SwapRequest = {
      ...req,
      id: `req-${Date.now()}`,
      studentId: student.id,
      status: "ACTIVE",
      createdAt: new Date().toISOString(),
    };
    setRequests((prev) => [newReq, ...prev]);
  };

  const updateRequest = async (
    id: string,
    patch: { note?: string | null; expiresAt?: string | null }
  ) => {
    if (backendAuthed) {
      const body: Record<string, unknown> = {};
      if ("note" in patch) {
        body.note = patch.note?.trim() ? patch.note.trim() : null;
      }
      if ("expiresAt" in patch) {
        body.expires_at = patch.expiresAt ? `${patch.expiresAt}T23:59:59Z` : null;
      }
      try {
        await apiFetch(`/class-swap/requests/${id}`, {
          method: "PUT",
          body: JSON.stringify(body),
        });
      } catch (err) {
        reportError(err, "Không cập nhật được yêu cầu. Thử lại nhé.");
        throw err;
      }
      await refreshWorkspace({ force: true });
      return;
    }
    setRequests((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              ...("note" in patch ? { note: patch.note?.trim() || undefined } : {}),
              ...("expiresAt" in patch ? { expiresAt: patch.expiresAt || "—" } : {}),
            }
          : item
      )
    );
  };

  const updateRequestStatus = async (id: string, status: SwapRequestStatus) => {
    if (backendAuthed) {
      try {
        if (status === "CANCELLED") {
          await apiFetch(`/class-swap/requests/${id}`, { method: "DELETE" });
        } else {
          await apiFetch(`/class-swap/requests/${id}`, {
            method: "PUT",
            body: JSON.stringify({ status }),
          });
        }
      } catch (err) {
        reportError(err, "Không cập nhật được yêu cầu. Thử lại nhé.");
      }
      await refreshWorkspace({ force: true });
      return;
    }
    setRequests((prev) =>
      prev.map((item) => (item.id === id ? { ...item, status } : item))
    );
  };

  const swipeCard = async (
    requestId: string,
    action: SwipeAction
  ): Promise<{
    matched: boolean;
    swiped?: boolean;
    match?: MatchItem;
    targetDisplayName?: string;
    targetCourseCode?: string;
    targetClassCode?: string;
    needsRequest?: boolean;
    needsRequestReason?: "MISSING" | "DIFFERENT_SEMESTER" | "PAUSED";
    existingSemesterName?: string;
    pausedRequestId?: string;
  }> => {
    const card = discoverCards.find((c) => c.requestId === requestId);

    if (backendAuthed) {
      if (!card) return { matched: false, swiped: false };

      let targetCard = card;
      let resolvedMyRequestId = card.myRequestId;
      if (!resolvedMyRequestId) {
        if (action === "PASS") {
          setDiscoverCards((prev) => prev.filter((c) => c.requestId !== requestId));
          return { matched: false, swiped: true };
        }
        if (card.hasCourseConflict) {
          setActionError(
            "Bạn đang có yêu cầu khác cho môn này (lớp khác). Tạm ẩn hoặc hủy yêu cầu cũ trước khi đổi lớp này."
          );
          return { matched: false, swiped: false };
        }

        // Re-fetch latest discover & requests before claiming the student hasn't posted yet,
        // in case a newly created request wasn't reflected in cached Discover cards.
        const seq = ++refreshSeqRef.current;
        const [freshReqsRaw, freshCardsRaw] = await Promise.all([
          safeFetch<ApiRequest[]>("/class-swap/requests/me"),
          safeFetch<ApiDiscover[]>("/class-swap/discover"),
        ]);
        const freshReqs = freshReqsRaw ? freshReqsRaw.map(mapRequest) : requests;
        const freshCards = freshCardsRaw ? freshCardsRaw.map(mapDiscover) : discoverCards;
        if (seq === refreshSeqRef.current) {
          if (freshReqsRaw) setRequests(freshReqs);
          if (freshCardsRaw) setDiscoverCards(freshCards);
        }

        const freshCard = freshCards.find((c) => c.requestId === requestId);
        if (!freshCard) {
          return { matched: false, swiped: false };
        }
        targetCard = freshCard;
        if (freshCard.myRequestId) {
          resolvedMyRequestId = freshCard.myRequestId;
        } else if (freshCard.hasCourseConflict) {
          setActionError(
            "Bạn đang có yêu cầu khác cho môn này (lớp khác). Tạm ẩn hoặc hủy yêu cầu cũ trước khi đổi lớp này."
          );
          return { matched: false, swiped: false };
        } else {
          const sameCourseReqs = freshReqs.filter(
            (r) =>
              (freshCard.courseId && r.courseId === freshCard.courseId) ||
              r.courseCode.toLowerCase() === freshCard.courseCode.toLowerCase()
          );
          const pausedSameSem = sameCourseReqs.find(
            (r) =>
              r.status === "PAUSED" &&
              (!freshCard.semesterId || r.semesterId === freshCard.semesterId)
          );
          if (pausedSameSem) {
            return {
              matched: false,
              swiped: false,
              needsRequest: true,
              needsRequestReason: "PAUSED",
              pausedRequestId: pausedSameSem.id,
            };
          }
          const activeOtherSem = sameCourseReqs.find(
            (r) =>
              r.status === "ACTIVE" &&
              freshCard.semesterId &&
              r.semesterId !== freshCard.semesterId
          );
          if (activeOtherSem) {
            return {
              matched: false,
              swiped: false,
              needsRequest: true,
              needsRequestReason: "DIFFERENT_SEMESTER",
              existingSemesterName: activeOtherSem.semesterName,
            };
          }
          return {
            matched: false,
            swiped: false,
            needsRequest: true,
            needsRequestReason: "MISSING",
          };
        }
      }

      try {
        const res = await apiFetch<ApiSwipe>("/class-swap/swipes", {
          method: "POST",
          body: JSON.stringify({
            swiper_request_id: resolvedMyRequestId,
            target_request_id: targetCard.requestId,
            action,
          }),
        });
        setDiscoverCards((prev) => prev.filter((c) => c.requestId !== requestId));
        if (res.match && res.match_created) {
          const match = mapMatch(res.match);
          setMatches((prev) => [match, ...prev.filter((m) => m.id !== match.id)]);
          void refreshWorkspace({ force: true });
          return {
            matched: true,
            swiped: true,
            match,
            targetDisplayName: targetCard.studentDisplayName,
            targetCourseCode: targetCard.courseCode,
            targetClassCode: targetCard.currentClassCode,
          };
        }
        return {
          matched: false,
          swiped: true,
          targetDisplayName: targetCard.studentDisplayName,
          targetCourseCode: targetCard.courseCode,
          targetClassCode: targetCard.currentClassCode,
        };
      } catch (err) {
        reportError(err, "Không ghi nhận được lượt quẹt. Thử lại nhé.");
        if (err instanceof ApiError && (err.status === 404 || err.status === 422)) {
          // Candidate is gone (cancelled / matched elsewhere) — drop the stale card.
          setDiscoverCards((prev) => prev.filter((c) => c.requestId !== requestId));
        }
        return { matched: false, swiped: false };
      }
    }

    // ── Guest/demo mode ──
    setDiscoverCards((prev) => prev.filter((c) => c.requestId !== requestId));
    if (!card || action === "PASS" || !card.isReciprocalReady) {
      return {
        matched: false,
        swiped: Boolean(card),
        targetDisplayName: card?.studentDisplayName,
        targetCourseCode: card?.courseCode,
        targetClassCode: card?.currentClassCode,
      };
    }

    const matchId = `match-${Date.now()}`;
    const convId = `conv-${Date.now()}`;
    const myDemoClassCode = card.targetClassCode || "Lớp của bạn";
    const newMatch: MatchItem = {
      id: matchId,
      myRequestId: requests[0]?.id || "req-1",
      partnerRequestId: card.requestId,
      partnerName: card.studentDisplayName,
      partnerCampus: normalizeCampusName(card.campusName),
      courseCode: card.courseCode,
      courseName: card.courseName,
      semesterName: card.semesterName,
      myClassCode: myDemoClassCode,
      partnerClassCode: card.currentClassCode || "Chưa ghi lớp",
      status: "PENDING_CONFIRMATION",
      myConfirmed: false,
      partnerConfirmed: false,
      conversationId: convId,
      createdAt: new Date().toISOString(),
    };

    const newConv: ConversationItem = {
      id: convId,
      matchId,
      partnerName: card.studentDisplayName,
      courseCode: card.courseCode,
      myClassCode: myDemoClassCode,
      partnerClassCode: card.currentClassCode || "Chưa ghi lớp",
      matchStatus: "PENDING_CONFIRMATION",
      lastMessage: "Hai bạn đã Match! Nhắn nhau chốt lịch đổi lớp thôi.",
      lastMessageAt: "Vừa xong",
      unreadCount: 0,
    };

    const newNotif: NotificationItem = {
      id: `notif-${Date.now()}`,
      title: `Match mới cho môn ${card.courseCode}!`,
      body: `Bạn và ${card.studentDisplayName} đã cùng Like (${myDemoClassCode} ⇄ ${card.currentClassCode || "Chưa ghi lớp"}).`,
      type: "MATCH",
      isRead: false,
      createdAt: "Vừa xong",
      href: "/chat",
    };

    setMatches((prev) => [newMatch, ...prev]);
    setConversations((prev) => [newConv, ...prev]);
    setNotifications((prev) => [newNotif, ...prev]);

    return { matched: true, match: newMatch };
  };

  const updateMatchStatus = async (
    matchId: string,
    action: "confirm" | "decline" | "complete"
  ) => {
    if (backendAuthed) {
      try {
        const updated = await apiFetch<ApiMatch>(`/class-swap/matches/${matchId}/${action}`, {
          method: "POST",
        });
        const mapped = mapMatch(updated);
        setMatches((prev) => prev.map((m) => (m.id === mapped.id ? mapped : m)));
        setConversations((prev) =>
          prev.map((c) => {
            const nextMatches = c.matches?.map((m) =>
              m.matchId === mapped.id ? { ...m, matchStatus: mapped.status } : m
            );
            if (c.matchId === mapped.id || c.matches?.some((m) => m.matchId === mapped.id)) {
              return {
                ...c,
                matchStatus: c.matchId === mapped.id ? mapped.status : c.matchStatus,
                matches: nextMatches,
              };
            }
            return c;
          })
        );
      } catch (err) {
        reportError(err, "Không cập nhật được trạng thái Match. Thử lại nhé.");
      }
      await refreshWorkspace({ force: true });
      return;
    }

    let nextStatus: MatchStatus = "PENDING_CONFIRMATION";
    setMatches((prev) =>
      prev.map((m) => {
        if (m.id !== matchId) return m;
        if (action === "decline") {
          nextStatus = "DECLINED";
          return { ...m, status: "DECLINED" };
        }
        if (action === "complete") {
          nextStatus = "COMPLETED";
          return { ...m, status: "COMPLETED" };
        }
        const myConfirmed = true;
        const bothConfirmed = myConfirmed && m.partnerConfirmed;
        nextStatus = bothConfirmed ? "CONFIRMED" : "PENDING_CONFIRMATION";
        return { ...m, myConfirmed, status: nextStatus };
      })
    );

    setConversations((prev) =>
      prev.map((c) => (c.matchId === matchId ? { ...c, matchStatus: nextStatus } : c))
    );
  };

  const sendMessage = (conversationId: string, content: string) => {
    const trimmed = content.trim();
    if (!trimmed) return;
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, "0")}:${String(
      now.getMinutes()
    ).padStart(2, "0")}`;
    const clientMessageId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `cm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const optimisticMsg: MessageItem = {
      id: `temp-${clientMessageId}`,
      conversationId,
      senderId: student.id,
      clientMessageId,
      content: trimmed,
      messageType: "TEXT",
      rawCreatedAt: now.toISOString(),
      createdAt: timeStr,
      pending: backendAuthed,
    };

    setMessages((prev) => [...prev, optimisticMsg]);
    setConversations((prev) => {
      const updated = prev.map((c) =>
        c.id === conversationId
          ? { ...c, lastMessage: trimmed, lastMessageAt: timeStr, unreadCount: 0 }
          : c
      );
      const target = updated.find((c) => c.id === conversationId);
      if (!target) return updated;
      return [target, ...updated.filter((c) => c.id !== conversationId)];
    });

    if (!backendAuthed) return;

    const sentViaWs = sendEvent({
      type: "chat.message.send",
      conversation_id: conversationId,
      content: trimmed,
      client_message_id: clientMessageId,
    });

    if (!sentViaWs) {
      apiFetch<{
        id: string;
        conversation_id: string;
        sender_id: string;
        client_message_id?: string | null;
        content: string;
        message_type?: "TEXT" | "IMAGE" | "SYSTEM";
        created_at: string;
      }>(`/conversations/${conversationId}/messages`, {
        method: "POST",
        body: JSON.stringify({
          content: trimmed,
          message_type: "TEXT",
          client_message_id: clientMessageId,
        }),
      })
        .then((saved) => {
          seenWsMessageIdsRef.current.add(saved.id);
          if (saved.created_at) {
            seenConvStampRef.current.set(conversationId, saved.created_at);
            lastFetchedMsgAtRef.current.set(conversationId, saved.created_at);
          }
          setMessages((prev) =>
            prev.map((m) =>
              m.clientMessageId === clientMessageId
                ? {
                    id: saved.id,
                    conversationId: saved.conversation_id,
                    senderId: saved.sender_id,
                    clientMessageId: saved.client_message_id || clientMessageId,
                    content: saved.content,
                    messageType: saved.message_type || "TEXT",
                    rawCreatedAt: saved.created_at,
                    createdAt: formatTime(saved.created_at),
                    pending: false,
                  }
                : m
            )
          );
        })
        .catch((err) => {
          reportError(err, "Không gửi được tin nhắn.");
          setMessages((prev) =>
            prev.map((m) =>
              m.clientMessageId === clientMessageId ? { ...m, pending: false, failed: true } : m
            )
          );
        });
    }
  };

  const sendTyping = useCallback(
    (conversationId: string, isTyping: boolean) => {
      if (!backendAuthed) return;
      sendEvent({
        type: "chat.typing",
        conversation_id: conversationId,
        is_typing: isTyping,
      });
    },
    [backendAuthed, sendEvent]
  );

  const markConversationRead = useCallback(
    (conversationId: string) => {
      if (!backendAuthed) return;
      void apiFetch(`/conversations/${conversationId}/read`, { method: "POST" }).catch(
        () => {}
      );
    },
    [backendAuthed]
  );

  const markNotificationRead = (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
    );
    if (backendAuthed) {
      void apiFetch(`/notifications/${id}/read`, { method: "PATCH" }).catch(() => {});
    }
  };

  const markAllNotificationsRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    if (backendAuthed) {
      try {
        await apiFetch("/notifications/read-all", { method: "POST" });
      } catch {
        // ignore network error
      }
    }
  };

  const deleteNotification = async (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    if (backendAuthed) {
      try {
        await apiFetch(`/notifications/${id}`, { method: "DELETE" });
      } catch {
        // ignore network error
      }
    }
  };

  const clearReadNotifications = async () => {
    setNotifications((prev) => prev.filter((n) => !n.isRead));
    if (backendAuthed) {
      try {
        await apiFetch("/notifications/read", { method: "DELETE" });
      } catch {
        // ignore network error
      }
    }
  };

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      setSoundEnabledPref(next);
      if (next) {
        playNotificationBell("notification", true);
      }
      return next;
    });
  }, []);

  const clearActionError = useCallback(() => setActionError(null), []);

  const undoLastSwipe = async (): Promise<boolean> => {
    if (!backendAuthed) return false;
    try {
      await apiFetch("/class-swap/swipes/undo", { method: "POST" });
      await refreshWorkspace({ force: true });
      return true;
    } catch (err) {
      reportError(err, "Không hoàn tác được lượt quẹt.");
      return false;
    }
  };

  const blockStudent = async (targetStudentId: string, reason?: string): Promise<void> => {
    if (!backendAuthed) return;
    try {
      await apiFetch(`/students/me/blocks/${targetStudentId}`, {
        method: "POST",
        body: JSON.stringify({ reason: reason || null }),
      });
      await refreshWorkspace({ force: true });
    } catch (err) {
      reportError(err, "Không chặn được người dùng.");
      throw err;
    }
  };

  const submitReport = async (payload: {
    conversationId?: string;
    reportedStudentId?: string;
    reason: string;
    details?: string;
  }): Promise<void> => {
    if (!backendAuthed) return;
    try {
      await apiFetch("/reports", {
        method: "POST",
        body: JSON.stringify({
          conversation_id: payload.conversationId ?? null,
          reported_student_id: payload.reportedStudentId ?? null,
          reason: payload.reason,
          details: payload.details ?? null,
        }),
      });
    } catch (err) {
      reportError(err, "Không gửi được báo cáo.");
      throw err;
    }
  };

  const reviewMatch = async (
    matchId: string,
    payload: { rating: number; outcome: "SUCCESS" | "NO_SHOW"; comment?: string }
  ): Promise<void> => {
    if (!backendAuthed) return;
    try {
      await apiFetch(`/class-swap/matches/${matchId}/review`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      await refreshWorkspace({ force: true });
    } catch (err) {
      reportError(err, "Không gửi được đánh giá.");
      throw err;
    }
  };

  const unreadNotificationsCount = notifications.filter((n) => !n.isRead).length;
  const unreadMessagesCount = conversations.reduce((acc, c) => acc + c.unreadCount, 0);

  return (
    <AppStateContext.Provider
      value={{
        student,
        campuses,
        semesters,
        courses,
        isAuthenticated: backendAuthed,
        setAuthenticatedUser,
        refreshAuth,
        logout,
        updateStudent,
        requests,
        addRequest,
        updateRequest,
        updateRequestStatus,
        discoverCards,
        swipeCard,
        undoLastSwipe,
        blockStudent,
        submitReport,
        reviewMatch,
        matches,
        updateMatchStatus,
        conversations,
        messages,
        typingByConv,
        sendMessage,
        sendTyping,
        markConversationRead,
        loadConversationMessages,
        realtimeStatus,
        notifications,
        markNotificationRead,
        markAllNotificationsRead,
        deleteNotification,
        clearReadNotifications,
        unreadNotificationsCount,
        unreadMessagesCount,
        refreshWorkspace,
        soundEnabled,
        toggleSound,
        actionError,
        clearActionError,
      }}
    >
      {children}
      <NotificationToasts
        toasts={toasts}
        onDismiss={dismissToast}
        onSelect={(toast) => {
          if (toast.notificationId) {
            markNotificationRead(toast.notificationId);
          }
        }}
      />
    </AppStateContext.Provider>
  );
}

export function useAppState() {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error("useAppState must be used inside AppStateProvider");
  }
  return ctx;
}
