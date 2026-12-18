"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Archive,
  ArrowLeftRight,
  Ban,
  BarChart3,
  Bell,
  BookOpen,
  Bug,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Copy,
  Download,
  Flag,
  Heart,
  KeyRound,
  Layers,
  Lightbulb,
  LockKeyhole,
  Megaphone,
  MessageSquareHeart,
  Pencil,
  Plus,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from "lucide-react";

import { QRCodeSVG } from "qrcode.react";

import { AppShell } from "@/components/AppShell";
import { MajorSelect } from "@/components/MajorSelect";
import { ApiError, apiFetch } from "@/lib/api";
import { useAppState } from "@/lib/app-state";
import { DEMO_CLASSES } from "@/lib/demo-data";
import { UserRole } from "@/types";

const SUPER_ADMIN_EMAIL = "pmquan1406@gmail.com";

type AdminTab =
  | "users"
  | "requests"
  | "reports"
  | "feedbacks"
  | "academic"
  | "logs"
  | "security";
type AcademicSubTab = "courses" | "semesters" | "campuses" | "classes";
type AccountStatus = "ACTIVE" | "SUSPENDED" | "PENDING_VERIFY";
type ReportStatus = "OPEN" | "UNDER_REVIEW" | "RESOLVED" | "DISMISSED";
type FeedbackStatus = "OPEN" | "REPLIED" | "ARCHIVED";

const FEEDBACK_CATEGORIES: Array<{
  key: "ALL" | "MISSING_COURSE" | "BUG" | "IDEA" | "CHEER";
  label: string;
}> = [
  { key: "ALL", label: "Tất cả loại" },
  { key: "MISSING_COURSE", label: "Thiếu môn / lớp" },
  { key: "BUG", label: "Báo lỗi" },
  { key: "IDEA", label: "Ý tưởng hay" },
  { key: "CHEER", label: "Lời động viên" },
];

interface AdminFeedbackReplyItem {
  id: string;
  admin_id?: string | null;
  admin_email?: string | null;
  admin_name?: string | null;
  message: string;
  created_at: string;
}

interface AdminFeedbackItem {
  id: string;
  student_id?: string | null;
  student_email?: string | null;
  student_code?: string | null;
  student_name?: string | null;
  sender: string;
  category: string;
  category_label: string;
  message: string;
  status: FeedbackStatus;
  replies: AdminFeedbackReplyItem[];
  replied_at?: string | null;
  created_at: string;
}

interface AdminOverview {
  total_students: number;
  active_students: number;
  suspended_students: number;
  total_requests: number;
  active_requests: number;
  matched_requests: number;
  total_matches: number;
  confirmed_matches: number;
  completed_matches: number;
  total_messages: number;
  total_courses: number;
  total_campuses: number;
  open_reports?: number;
  open_feedbacks?: number;
}

interface AdminReportItem {
  id: string;
  reporter_id?: string | null;
  reporter_email?: string | null;
  reporter_label?: string | null;
  reported_student_id?: string | null;
  reported_email?: string | null;
  reported_label?: string | null;
  conversation_id?: string | null;
  reason: string;
  details?: string | null;
  status: ReportStatus;
  resolved_by_email?: string | null;
  resolution_note?: string | null;
  created_at: string;
  updated_at: string;
}

interface AdminUserItem {
  id: string;
  email: string;
  student_code: string;
  full_name?: string | null;
  major?: string | null;
  campus_id: string;
  campus_code?: string | null;
  campus_name?: string | null;
  role: UserRole;
  status: AccountStatus;
  request_count: number;
  created_at: string;
}

interface AdminRequestItem {
  id: string;
  student_id: string;
  student_email: string;
  student_code: string;
  student_name?: string | null;
  campus_name?: string | null;
  course_code?: string | null;
  semester_name?: string | null;
  current_class_code?: string | null;
  target_class_code?: string | null;
  status: string;
  note?: string | null;
  created_at: string;
}

interface AdminAuditLogItem {
  id: string;
  actor_id?: string | null;
  actor_email?: string | null;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  details?: Record<string, unknown> | null;
  created_at: string;
}

interface AdminAnalyticsSeriesItem {
  date: string;
  new_students: number;
  new_requests: number;
  new_matches: number;
  confirmed_matches: number;
  new_messages: number;
}

interface AdminAnalyticsResponse {
  days: number;
  series: AdminAnalyticsSeriesItem[];
  request_status_breakdown: Record<string, number>;
  match_status_breakdown: Record<string, number>;
}

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("vi-VN", {
      dateStyle: "short",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}

export default function AdminPage() {
  const {
    student,
    isAuthenticated,
    campuses,
    semesters,
    courses,
    refreshWorkspace,
  } = useAppState();

  const isSuperAdmin =
    isAuthenticated &&
    (student.role === "SUPER_ADMIN" ||
      student.email.trim().toLowerCase() === SUPER_ADMIN_EMAIL);
  const isAdminOrAbove =
    isSuperAdmin || (isAuthenticated && student.role === "ADMIN");
  const isStaff =
    isAdminOrAbove || (isAuthenticated && student.role === "MODERATOR");

  const [tab, setTab] = useState<AdminTab>("users");
  const [academicTab, setAcademicTab] = useState<AcademicSubTab>("courses");

  // Admin 2FA state
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [totpSetup, setTotpSetup] = useState<{
    secret: string;
    otpauth_uri: string;
  } | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [disablePassword, setDisablePassword] = useState("");
  const [busy2FA, setBusy2FA] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [analytics, setAnalytics] = useState<AdminAnalyticsResponse | null>(null);
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [requests, setRequests] = useState<AdminRequestItem[]>([]);
  const [reports, setReports] = useState<AdminReportItem[]>([]);
  const [feedbacks, setFeedbacks] = useState<AdminFeedbackItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogItem[]>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [selectedRequestIds, setSelectedRequestIds] = useState<string[]>([]);
  const [reportFilter, setReportFilter] = useState<string>("ALL");
  const [reportNotes, setReportNotes] = useState<Record<string, string>>({});
  const [busyReportId, setBusyReportId] = useState<string | null>(null);
  const [feedbackCategoryFilter, setFeedbackCategoryFilter] =
    useState<string>("ALL");
  const [feedbackStatusFilter, setFeedbackStatusFilter] =
    useState<string>("ALL");
  const [feedbackSearch, setFeedbackSearch] = useState("");
  const [feedbackReplyDrafts, setFeedbackReplyDrafts] = useState<
    Record<string, string>
  >({});
  const [busyFeedbackId, setBusyFeedbackId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [flashMsg, setFlashMsg] = useState("");

  // Broadcast announcement state
  const [broadcastTitle, setBroadcastTitle] = useState("");
  const [broadcastBody, setBroadcastBody] = useState("");
  const [broadcastCampusId, setBroadcastCampusId] = useState("");
  const [sendingBroadcast, setSendingBroadcast] = useState(false);

  // Course edit + Timetable import state
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [editCourseName, setEditCourseName] = useState("");
  const [editCourseCredits, setEditCourseCredits] = useState(3);
  const [importingTkb, setImportingTkb] = useState(false);
  const [importCampusId, setImportCampusId] = useState("");
  const [importSemesterId, setImportSemesterId] = useState("");

  // User search + create form
  const [userSearch, setUserSearch] = useState("");
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newFullName, setNewFullName] = useState("");
  const [newMajor, setNewMajor] = useState("Kỹ thuật phần mềm");
  const [newCampusId, setNewCampusId] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<UserRole>("STUDENT");
  const [creatingUser, setCreatingUser] = useState(false);

  // Per-user actions
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(
    null,
  );
  const [resetUserTarget, setResetUserTarget] = useState<AdminUserItem | null>(
    null,
  );
  const [resetPasswordValue, setResetPasswordValue] = useState("");

  // Swap requests filter + delete
  const [requestSearch, setRequestSearch] = useState("");
  const [requestStatusFilter, setRequestStatusFilter] = useState<string>("ACTIVE");
  const [requestCampusFilter, setRequestCampusFilter] = useState<string>("ALL");
  const [requestCourseFilter, setRequestCourseFilter] = useState<string>("ALL");
  const [requestCurrentClassFilter, setRequestCurrentClassFilter] = useState("");
  const [requestTargetClassFilter, setRequestTargetClassFilter] = useState("");
  const [requestIncludeOpenTarget, setRequestIncludeOpenTarget] = useState(true);
  const [requestSort, setRequestSort] = useState<"newest" | "course">("newest");
  const [requestOnlySameCourseCampus, setRequestOnlySameCourseCampus] =
    useState(false);
  const [showSameCoursePanel, setShowSameCoursePanel] = useState(true);
  const [copiedRequestId, setCopiedRequestId] = useState<string | null>(null);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [notifyModal, setNotifyModal] = useState<{
    sourceKey?: string;
    courseCode?: string;
    campusName?: string;
    recipients: Array<{
      studentId: string;
      name: string;
      studentCode: string;
      email: string;
      postCount: number;
      swaps: string[];
    }>;
  } | null>(null);
  const [notifySelectedStudentIds, setNotifySelectedStudentIds] = useState<string[]>([]);
  const [notifyTitle, setNotifyTitle] = useState("");
  const [notifyBody, setNotifyBody] = useState("");
  const [sendingTargetedNotify, setSendingTargetedNotify] = useState(false);
  const [notifiedClusterKeys, setNotifiedClusterKeys] = useState<Record<string, number>>({});

  // Add course form
  const [courseCode, setCourseCode] = useState("");
  const [courseName, setCourseName] = useState("");
  const [courseCredits, setCourseCredits] = useState(3);
  const [creatingCourse, setCreatingCourse] = useState(false);

  const selectedCampusId = newCampusId || campuses[0]?.id || "";

  const loadAdminBundle = useCallback(async (searchQuery: string) => {
    const qParam = searchQuery.trim()
      ? `?q=${encodeURIComponent(searchQuery.trim())}`
      : "";
    const [ov, an, usr, reqs, reps, fbs, logs] = await Promise.all([
      apiFetch<AdminOverview>("/admin/overview"),
      apiFetch<AdminAnalyticsResponse>("/admin/analytics?days=14"),
      apiFetch<AdminUserItem[]>(`/admin/users${qParam}`),
      apiFetch<AdminRequestItem[]>("/admin/requests?limit=500"),
      apiFetch<AdminReportItem[]>("/admin/reports"),
      apiFetch<AdminFeedbackItem[]>("/admin/feedbacks?limit=500"),
      apiFetch<AdminAuditLogItem[]>("/admin/audit-logs?limit=50"),
    ]);
    return { ov, an, usr, reqs, reps, fbs, logs };
  }, []);

  useEffect(() => {
    if (!isStaff) return;
    let cancelled = false;
    Promise.all([
      loadAdminBundle(""),
      apiFetch<{ totp_enabled: boolean }>("/auth/2fa/status"),
    ])
      .then(([data, twoFa]) => {
        if (cancelled) return;
        setOverview(data.ov);
        setAnalytics(data.an);
        setUsers(data.usr);
        setRequests(data.reqs);
        setReports(data.reps);
        setFeedbacks(data.fbs);
        setAuditLogs(data.logs);
        setTotpEnabled(Boolean(twoFa.totp_enabled));
        setErrorMsg("");
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof ApiError
            ? err.message
            : "Không tải được dữ liệu quản trị.",
        );
      });
    return () => {
      cancelled = true;
    };
  }, [isStaff, loadAdminBundle]);

  async function refreshAll(searchOverride?: string) {
    if (!isStaff) return;
    setLoading(true);
    setErrorMsg("");
    try {
      const data = await loadAdminBundle(
        searchOverride !== undefined ? searchOverride : userSearch,
      );
      setOverview(data.ov);
      setAnalytics(data.an);
      setUsers(data.usr);
      setRequests(data.reqs);
      setReports(data.reps);
      setFeedbacks(data.fbs);
      setAuditLogs(data.logs);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : "Không tải lại được dữ liệu quản trị.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCampusId) {
      setErrorMsg("Bạn chưa chọn cơ sở.");
      return;
    }
    setCreatingUser(true);
    setErrorMsg("");
    setFlashMsg("");
    try {
      const created = await apiFetch<AdminUserItem>("/admin/users", {
        method: "POST",
        body: JSON.stringify({
          email: newEmail.trim().toLowerCase(),
          full_name: newFullName.trim(),
          major: newMajor,
          campus_id: selectedCampusId,
          password: newPassword,
          role: newRole,
        }),
      });
      setFlashMsg(
        `Đã tạo tài khoản ${created.full_name || created.email} (@${created.email}).`,
      );
      setNewEmail("");
      setNewFullName("");
      setNewPassword("");
      setNewRole("STUDENT");
      setShowCreateUser(false);
      await refreshAll();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : "Không tạo được tài khoản.",
      );
    } finally {
      setCreatingUser(false);
    }
  }

  async function handleToggleStatus(target: AdminUserItem) {
    const nextStatus: AccountStatus =
      target.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    setBusyUserId(target.id);
    setErrorMsg("");
    setFlashMsg("");
    try {
      await apiFetch<AdminUserItem>(`/admin/users/${target.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setFlashMsg(
        nextStatus === "SUSPENDED"
          ? `Đã khóa tài khoản ${target.email}.`
          : `Đã mở khóa tài khoản ${target.email}.`,
      );
      await refreshAll();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : "Không cập nhật được trạng thái tài khoản.",
      );
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetUserTarget) return;
    setBusyUserId(resetUserTarget.id);
    setErrorMsg("");
    setFlashMsg("");
    try {
      await apiFetch(`/admin/users/${resetUserTarget.id}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ new_password: resetPasswordValue }),
      });
      setFlashMsg(
        `Đã đặt lại mật khẩu cho tài khoản ${resetUserTarget.email}.`,
      );
      setResetUserTarget(null);
      setResetPasswordValue("");
      await refreshAll();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : "Không đặt lại được mật khẩu.",
      );
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleChangeRole(target: AdminUserItem, nextRole: UserRole) {
    setBusyUserId(target.id);
    setErrorMsg("");
    setFlashMsg("");
    try {
      await apiFetch(`/admin/users/${target.id}/role`, {
        method: "PATCH",
        body: JSON.stringify({ role: nextRole }),
      });
      setFlashMsg(`Đã đổi vai trò của ${target.email} thành ${nextRole}.`);
      await refreshAll();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : "Không đổi được vai trò.",
      );
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleSetup2FA() {
    setBusy2FA(true);
    setErrorMsg("");
    setFlashMsg("");
    try {
      const res = await apiFetch<{ secret: string; otpauth_uri: string }>(
        "/auth/2fa/setup",
        { method: "POST" },
      );
      setTotpSetup(res);
      setTotpCode("");
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : "Không khởi tạo được 2FA.",
      );
    } finally {
      setBusy2FA(false);
    }
  }

  async function handleEnable2FA(e: React.FormEvent) {
    e.preventDefault();
    setBusy2FA(true);
    setErrorMsg("");
    setFlashMsg("");
    try {
      await apiFetch("/auth/2fa/enable", {
        method: "POST",
        body: JSON.stringify({ code: totpCode.trim() }),
      });
      setTotpEnabled(true);
      setTotpSetup(null);
      setTotpCode("");
      setFlashMsg("Đã bật 2FA cho tài khoản quản trị.");
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : "Mã OTP không đúng.",
      );
    } finally {
      setBusy2FA(false);
    }
  }

  async function handleDisable2FA(e: React.FormEvent) {
    e.preventDefault();
    setBusy2FA(true);
    setErrorMsg("");
    setFlashMsg("");
    try {
      await apiFetch("/auth/2fa/disable", {
        method: "POST",
        body: JSON.stringify({
          password: disablePassword,
          code: totpCode.trim(),
        }),
      });
      setTotpEnabled(false);
      setDisablePassword("");
      setTotpCode("");
      setFlashMsg("Đã tắt 2FA.");
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : "Không tắt được 2FA.",
      );
    } finally {
      setBusy2FA(false);
    }
  }

  async function handleDeleteUser(target: AdminUserItem) {
    setBusyUserId(target.id);
    setErrorMsg("");
    setFlashMsg("");
    try {
      await apiFetch(`/admin/users/${target.id}`, {
        method: "DELETE",
      });
      setConfirmDeleteUserId(null);
      setFlashMsg(`Đã xóa tài khoản ${target.email} cùng dữ liệu liên quan.`);
      await refreshAll();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : "Không xóa được tài khoản.",
      );
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleDeleteRequest(reqId: string) {
    setBusyRequestId(reqId);
    setErrorMsg("");
    setFlashMsg("");
    try {
      await apiFetch(`/admin/requests/${reqId}`, { method: "DELETE" });
      setFlashMsg("Đã xóa tin đăng đổi lớp.");
      await refreshAll();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : "Không xóa được tin đăng.",
      );
    } finally {
      setBusyRequestId(null);
    }
  }

  async function handleCreateCourse(e: React.FormEvent) {
    e.preventDefault();
    setCreatingCourse(true);
    setErrorMsg("");
    setFlashMsg("");
    try {
      await apiFetch("/academic/courses", {
        method: "POST",
        body: JSON.stringify({
          code: courseCode.trim().toUpperCase(),
          name: courseName.trim(),
          credits: Number(courseCredits) || 3,
        }),
      });
      setFlashMsg(`Đã thêm môn ${courseCode.trim().toUpperCase()}.`);
      setCourseCode("");
      setCourseName("");
      setCourseCredits(3);
      await Promise.all([refreshWorkspace(), refreshAll()]);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : "Không thêm được môn học.",
      );
    } finally {
      setCreatingCourse(false);
    }
  }

  async function handleResolveReport(
    reportId: string,
    status: ReportStatus,
    action: "NONE" | "WARN" | "SUSPEND",
  ) {
    setBusyReportId(reportId);
    setErrorMsg("");
    setFlashMsg("");
    try {
      await apiFetch<AdminReportItem>(`/admin/reports/${reportId}`, {
        method: "PATCH",
        body: JSON.stringify({
          status,
          action,
          resolution_note: reportNotes[reportId]?.trim() || null,
        }),
      });
      setFlashMsg(
        action === "SUSPEND"
          ? "Đã xử lý báo cáo và tạm khóa tài khoản vi phạm."
          : action === "WARN"
            ? "Đã xử lý báo cáo và gửi cảnh cáo."
            : "Đã cập nhật trạng thái báo cáo.",
      );
      await refreshAll();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : "Không xử lý được báo cáo.",
      );
    } finally {
      setBusyReportId(null);
    }
  }

  function handleExportCsv(
    resource: "users" | "requests" | "reports" | "feedbacks" | "audit_logs",
  ) {
    window.open(`/api/v1/admin/export/${resource}`, "_blank", "noopener,noreferrer");
  }

  async function handleReplyFeedback(feedbackId: string) {
    const replyText = (feedbackReplyDrafts[feedbackId] || "").trim();
    if (replyText.length < 2) {
      setErrorMsg("Vui lòng nhập nội dung phản hồi (ít nhất 2 ký tự).");
      return;
    }
    setBusyFeedbackId(feedbackId);
    setErrorMsg("");
    setFlashMsg("");
    try {
      const updated = await apiFetch<AdminFeedbackItem>(
        `/admin/feedbacks/${feedbackId}/reply`,
        {
          method: "POST",
          body: JSON.stringify({ reply_message: replyText }),
        },
      );
      setFeedbacks((prev) =>
        prev.map((item) => (item.id === feedbackId ? updated : item)),
      );
      setFeedbackReplyDrafts((prev) => ({ ...prev, [feedbackId]: "" }));
      setFlashMsg(
        updated.student_id
          ? "Đã gửi phản hồi tới mục Thông báo của sinh viên."
          : "Đã lưu phản hồi cho góp ý.",
      );
      await refreshAll();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : "Không gửi được phản hồi góp ý.",
      );
    } finally {
      setBusyFeedbackId(null);
    }
  }

  async function handleUpdateFeedbackStatus(
    feedbackId: string,
    nextStatus: FeedbackStatus,
  ) {
    setBusyFeedbackId(feedbackId);
    setErrorMsg("");
    setFlashMsg("");
    try {
      const updated = await apiFetch<AdminFeedbackItem>(
        `/admin/feedbacks/${feedbackId}/status`,
        {
          method: "PATCH",
          body: JSON.stringify({ status: nextStatus }),
        },
      );
      setFeedbacks((prev) =>
        prev.map((item) => (item.id === feedbackId ? updated : item)),
      );
      setFlashMsg(
        nextStatus === "ARCHIVED"
          ? "Đã lưu trữ góp ý."
          : nextStatus === "OPEN"
            ? "Đã mở lại góp ý."
            : "Đã cập nhật trạng thái góp ý.",
      );
      await refreshAll();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : "Không cập nhật được trạng thái góp ý.",
      );
    } finally {
      setBusyFeedbackId(null);
    }
  }

  async function handleBulkUserStatus(newStatus: "ACTIVE" | "SUSPENDED") {
    if (selectedUserIds.length === 0) return;
    setErrorMsg("");
    setFlashMsg("");
    try {
      const res = await apiFetch<{ updated: number; skipped: number }>(
        "/admin/users/bulk-status",
        {
          method: "POST",
          body: JSON.stringify({ student_ids: selectedUserIds, status: newStatus }),
        },
      );
      setSelectedUserIds([]);
      setFlashMsg(
        `Đã cập nhật ${res.updated} tài khoản (bỏ qua ${res.skipped}).`,
      );
      await refreshAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Thao tác hàng loạt bị lỗi.");
    }
  }

  async function handleBulkDeleteRequests() {
    if (selectedRequestIds.length === 0) return;
    setErrorMsg("");
    setFlashMsg("");
    try {
      const res = await apiFetch<{ deleted: number }>("/admin/requests/bulk-delete", {
        method: "POST",
        body: JSON.stringify({ request_ids: selectedRequestIds }),
      });
      setSelectedRequestIds([]);
      setFlashMsg(`Đã xóa ${res.deleted} tin đăng.`);
      await refreshAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Không xóa hàng loạt được.");
    }
  }

  async function handleUpdateCourse(courseId: string) {
    if (!editCourseName.trim()) return;
    setErrorMsg("");
    setFlashMsg("");
    try {
      await apiFetch(`/academic/courses/${courseId}`, {
        method: "PUT",
        body: JSON.stringify({
          name: editCourseName.trim(),
          credits: Number(editCourseCredits) || 3,
        }),
      });
      setEditingCourseId(null);
      setFlashMsg("Đã cập nhật thông tin môn học.");
      await Promise.all([refreshWorkspace(), refreshAll()]);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Không sửa được môn học.");
    }
  }

  async function handleDeleteCourse(courseId: string, code: string) {
    setErrorMsg("");
    setFlashMsg("");
    try {
      await apiFetch(`/academic/courses/${courseId}`, { method: "DELETE" });
      setFlashMsg(`Đã xóa môn học ${code}.`);
      await Promise.all([refreshWorkspace(), refreshAll()]);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Không xóa được môn học.");
    }
  }

  async function handleTimetableFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImportingTkb(true);
    setErrorMsg("");
    setFlashMsg("");
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        if (typeof reader.result !== "string") return;
        const res = await apiFetch<{
          created_classes: number;
          updated_classes: number;
          created_schedules: number;
          errors: string[];
        }>("/admin/academic/import-timetable", {
          method: "POST",
          body: JSON.stringify({
            filename: file.name,
            content_base64: reader.result,
            semester_id: importSemesterId || semesters.find((s) => s.isActive)?.id || null,
            campus_id: importCampusId || campuses[0]?.id || null,
          }),
        });
        setFlashMsg(
          `Import TKB thành công: +${res.created_classes} lớp mới, cập nhật ${res.updated_classes} lớp, +${res.created_schedules} lịch học${res.errors.length ? ` (${res.errors.length} dòng lỗi)` : ""}.`,
        );
        await Promise.all([refreshWorkspace(), refreshAll()]);
      } catch (err) {
        setErrorMsg(err instanceof ApiError ? err.message : "Import TKB bị lỗi.");
      } finally {
        setImportingTkb(false);
      }
    };
    reader.readAsDataURL(file);
  }

  function handleDownloadSampleTkbCsv() {
    const sample =
      "course_code,class_code,day_of_week,slot,campus_code,semester_code\n" +
      "PRJ301,SE1805,Thứ 2 & Thứ 4,Slot 1 (07:00 - 09:15),HN,FA2025\n" +
      "VOV112,Lớp 02,Thứ 3 & Thứ 5,Slot 2 (08:45 - 10:15),HN,FA2025\n";
    const blob = new Blob(["\ufeff" + sample], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "fswapper_timetable_template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleSendBroadcast(e: React.FormEvent) {
    e.preventDefault();
    if (!broadcastTitle.trim() || !broadcastBody.trim()) return;
    setSendingBroadcast(true);
    setErrorMsg("");
    setFlashMsg("");
    try {
      const res = await apiFetch<{ sent_count: number }>("/admin/broadcast", {
        method: "POST",
        body: JSON.stringify({
          title: broadcastTitle.trim(),
          body: broadcastBody.trim(),
          campus_id: broadcastCampusId || null,
        }),
      });
      setBroadcastTitle("");
      setBroadcastBody("");
      setFlashMsg(`Đã gửi thông báo tới ${res.sent_count} tài khoản.`);
      await refreshAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Không gửi được thông báo.");
    } finally {
      setSendingBroadcast(false);
    }
  }

  const requestCampusOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of requests) {
      if (requestStatusFilter !== "ALL" && r.status !== requestStatusFilter) continue;
      const name = r.campus_name || "Chưa rõ cơ sở";
      counts.set(name, (counts.get(name) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [requests, requestStatusFilter]);

  const requestCourseOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of requests) {
      if (requestStatusFilter !== "ALL" && r.status !== requestStatusFilter) continue;
      if (
        requestCampusFilter !== "ALL" &&
        (r.campus_name || "Chưa rõ cơ sở") !== requestCampusFilter
      ) {
        continue;
      }
      const code = (r.course_code || "").toUpperCase();
      if (!code) continue;
      counts.set(code, (counts.get(code) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [requests, requestStatusFilter, requestCampusFilter]);

  const requestStatusCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: requests.length };
    for (const r of requests) {
      counts[r.status] = (counts[r.status] || 0) + 1;
    }
    return counts;
  }, [requests]);

  const requestStatusPills = useMemo(() => {
    const knownStatuses: Array<{
      key: string;
      label: string;
      alwaysShow?: boolean;
    }> = [
      { key: "ACTIVE", label: "Đang mở", alwaysShow: true },
      { key: "PAUSED", label: "Tạm ẩn" },
      { key: "MATCHED", label: "Đã ghép", alwaysShow: true },
      { key: "COMPLETED", label: "Hoàn tất" },
      { key: "CANCELLED", label: "Đã hủy", alwaysShow: true },
      { key: "EXPIRED", label: "Hết hạn", alwaysShow: true },
      { key: "DRAFT", label: "Nháp" },
    ];
    const knownKeys = new Set(knownStatuses.map((s) => s.key));
    const pills = knownStatuses.filter(
      (st) =>
        st.alwaysShow ||
        (requestStatusCounts[st.key] || 0) > 0 ||
        requestStatusFilter === st.key,
    );
    for (const key of Object.keys(requestStatusCounts)) {
      if (key !== "ALL" && !knownKeys.has(key) && requestStatusCounts[key] > 0) {
        pills.push({ key, label: key });
      }
    }
    pills.push({ key: "ALL", label: "Tất cả", alwaysShow: true });
    return pills;
  }, [requestStatusCounts, requestStatusFilter]);

  const { sameCourseCampusClusters, sameCourseClusterMap } = useMemo(() => {
    const grouped = new Map<
      string,
      {
        key: string;
        campusName: string;
        courseCode: string;
        items: AdminRequestItem[];
      }
    >();

    for (const r of requests) {
      if (requestStatusFilter !== "ALL" && r.status !== requestStatusFilter) {
        continue;
      }
      const courseCode = (r.course_code || "").trim().toUpperCase();
      if (!courseCode) continue;
      const campusName = r.campus_name || "Chưa rõ cơ sở";
      const key = `${campusName}::${courseCode}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.items.push(r);
      } else {
        grouped.set(key, { key, campusName, courseCode, items: [r] });
      }
    }

    const clusters = Array.from(grouped.values())
      .filter((g) => g.items.length >= 2)
      .map((g) => {
        const studentIds = new Set(g.items.map((it) => it.student_id));
        let potentialMatchPairs = 0;
        for (let i = 0; i < g.items.length; i++) {
          for (let j = i + 1; j < g.items.length; j++) {
            const a = g.items[i];
            const b = g.items[j];
            if (a.student_id === b.student_id) continue;
            const aCur = (a.current_class_code || "").trim().toUpperCase();
            const aTgt = (a.target_class_code || "").trim().toUpperCase();
            const bCur = (b.current_class_code || "").trim().toUpperCase();
            const bTgt = (b.target_class_code || "").trim().toUpperCase();
            if (aCur && bCur && aCur === bCur) continue;
            const aWantsB = !aTgt || (bCur !== "" && aTgt === bCur);
            const bWantsA = !bTgt || (aCur !== "" && bTgt === aCur);
            if (aWantsB && bWantsA) {
              potentialMatchPairs += 1;
            }
          }
        }
        return {
          ...g,
          uniqueStudentCount: studentIds.size,
          hasDuplicateStudent: g.items.length > studentIds.size,
          potentialMatchPairs,
        };
      })
      .sort((a, b) => {
        if (b.potentialMatchPairs !== a.potentialMatchPairs) {
          return b.potentialMatchPairs - a.potentialMatchPairs;
        }
        if (b.items.length !== a.items.length) {
          return b.items.length - a.items.length;
        }
        return a.courseCode.localeCompare(b.courseCode);
      });

    const map = new Map(clusters.map((c) => [c.key, c]));
    return { sameCourseCampusClusters: clusters, sameCourseClusterMap: map };
  }, [requests, requestStatusFilter]);

  const filteredRequests = useMemo(() => {
    const q = requestSearch.trim().toLowerCase();
    const curFilter = requestCurrentClassFilter.trim().toLowerCase();
    const tgtFilter = requestTargetClassFilter.trim().toLowerCase();

    const list = requests.filter((r) => {
      if (requestStatusFilter !== "ALL" && r.status !== requestStatusFilter) {
        return false;
      }
      if (requestOnlySameCourseCampus) {
        const courseCode = (r.course_code || "").trim().toUpperCase();
        const campusName = r.campus_name || "Chưa rõ cơ sở";
        if (!courseCode || !sameCourseClusterMap.has(`${campusName}::${courseCode}`)) {
          return false;
        }
      }
      if (
        requestCampusFilter !== "ALL" &&
        (r.campus_name || "Chưa rõ cơ sở") !== requestCampusFilter
      ) {
        return false;
      }
      if (
        requestCourseFilter !== "ALL" &&
        (r.course_code || "").toUpperCase() !== requestCourseFilter
      ) {
        return false;
      }
      if (
        curFilter &&
        !(r.current_class_code ?? "").toLowerCase().includes(curFilter)
      ) {
        return false;
      }
      if (tgtFilter) {
        const tgtCode = (r.target_class_code ?? "").toLowerCase();
        const matchesExact = tgtCode.includes(tgtFilter);
        const isOpenTarget = !r.target_class_code;
        if (!matchesExact && !(requestIncludeOpenTarget && isOpenTarget)) {
          return false;
        }
      }
      if (q) {
        const matched =
          r.student_email.toLowerCase().includes(q) ||
          r.student_code.toLowerCase().includes(q) ||
          (r.student_name ?? "").toLowerCase().includes(q) ||
          (r.campus_name ?? "").toLowerCase().includes(q) ||
          (r.course_code ?? "").toLowerCase().includes(q) ||
          (r.current_class_code ?? "").toLowerCase().includes(q) ||
          (r.target_class_code ?? "").toLowerCase().includes(q) ||
          (r.note ?? "").toLowerCase().includes(q);
        if (!matched) return false;
      }
      return true;
    });

    if (requestSort === "course") {
      return [...list].sort((a, b) => {
        const byCourse = (a.course_code || "").localeCompare(b.course_code || "");
        if (byCourse !== 0) return byCourse;
        const byCampus = (a.campus_name || "").localeCompare(b.campus_name || "");
        if (byCampus !== 0) return byCampus;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
    }
    return list;
  }, [
    requests,
    requestSearch,
    requestStatusFilter,
    requestCampusFilter,
    requestCourseFilter,
    requestCurrentClassFilter,
    requestTargetClassFilter,
    requestIncludeOpenTarget,
    requestSort,
    requestOnlySameCourseCampus,
    sameCourseClusterMap,
  ]);

  const hasActiveRequestFilters =
    requestSearch.trim() !== "" ||
    requestStatusFilter !== "ALL" ||
    requestCampusFilter !== "ALL" ||
    requestCourseFilter !== "ALL" ||
    requestCurrentClassFilter.trim() !== "" ||
    requestTargetClassFilter.trim() !== "" ||
    requestOnlySameCourseCampus;

  function resetRequestFilters() {
    setRequestSearch("");
    setRequestStatusFilter("ALL");
    setRequestCampusFilter("ALL");
    setRequestCourseFilter("ALL");
    setRequestCurrentClassFilter("");
    setRequestTargetClassFilter("");
    setRequestIncludeOpenTarget(true);
    setRequestOnlySameCourseCampus(false);
    setRequestSort("newest");
  }

  async function handleCopyRequestForFb(r: AdminRequestItem) {
    const origin =
      typeof window !== "undefined" && window.location.origin
        ? window.location.origin
        : "https://fswapper.vercel.app";
    const campusPart = r.campus_name ? ` (${r.campus_name})` : "";
    const fromCls = r.current_class_code || "chưa rõ lớp";
    const toCls = r.target_class_code || "bất kỳ lớp nào phù hợp";
    const notePart = r.note ? ` — Ghi chú: "${r.note}"` : "";
    const text = `Trên FSwapper đang có bạn${campusPart} đăng đổi môn ${r.course_code || ""}: từ lớp ${fromCls} → ${toCls}${notePart}. Bạn vào xem & ghép trực tiếp ở đây nhé: ${origin}/discover`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedRequestId(r.id);
      setTimeout(() => {
        setCopiedRequestId((prev) => (prev === r.id ? null : prev));
      }, 2000);
    } catch {
      setErrorMsg("Không copy được vào clipboard.");
    }
  }

  function openNotifyModalFromItems(
    items: AdminRequestItem[],
    meta?: {
      sourceKey?: string;
      courseCode?: string;
      campusName?: string;
      potentialMatchPairs?: number;
    },
  ) {
    if (items.length === 0) return;
    const byStudent = new Map<
      string,
      {
        studentId: string;
        name: string;
        studentCode: string;
        email: string;
        postCount: number;
        swaps: string[];
      }
    >();
    for (const it of items) {
      const swapLabel = `${it.current_class_code || "?"} → ${it.target_class_code || "Bất kỳ"}`;
      const existing = byStudent.get(it.student_id);
      if (existing) {
        existing.postCount += 1;
        existing.swaps.push(swapLabel);
      } else {
        byStudent.set(it.student_id, {
          studentId: it.student_id,
          name: it.student_name || it.student_code || it.student_email,
          studentCode: it.student_code,
          email: it.student_email,
          postCount: 1,
          swaps: [swapLabel],
        });
      }
    }
    const recipients = Array.from(byStudent.values());
    const courseSet = new Set(
      items.map((it) => (it.course_code || "").trim().toUpperCase()).filter(Boolean),
    );
    const campusSet = new Set(
      items.map((it) => it.campus_name || "Chưa rõ cơ sở").filter(Boolean),
    );
    const courseCode =
      meta?.courseCode || (courseSet.size === 1 ? Array.from(courseSet)[0] : undefined);
    const campusName =
      meta?.campusName || (campusSet.size === 1 ? Array.from(campusSet)[0] : undefined);

    const swapSummary = items
      .slice(0, 5)
      .map((it) => `${it.current_class_code || "?"} → ${it.target_class_code || "Bất kỳ"}`)
      .join(", ");

    let defaultTitle: string;
    let defaultBody: string;
    if (recipients.length === 1 && items.length > 1 && courseCode) {
      defaultTitle = `Nhắc nhở: Bạn đang có ${items.length} tin đăng trùng môn ${courseCode}`;
      defaultBody = `Admin phát hiện bạn đang có ${items.length} tin đăng cùng môn ${courseCode}${campusName ? ` (${campusName})` : ""}. Bạn vui lòng vào mục Tin đăng của tôi trên FSwapper để kiểm tra, giữ lại tin phù hợp nhất và ẩn hoặc hủy tin trùng nhé!`;
    } else if (courseCode && (meta?.potentialMatchPairs ?? 0) > 0) {
      defaultTitle = `Có bạn cùng môn ${courseCode} đang muốn đổi lớp phù hợp!`;
      defaultBody = `Admin phát hiện có ${recipients.length} sinh viên cùng môn ${courseCode}${campusName ? ` tại ${campusName}` : ""} đang đăng đổi lớp (${swapSummary}) và có khả năng khớp lớp với bạn. Hãy vào mục Khám phá (Discover) trên FSwapper để quẹt và nhắn tin trao đổi ngay nhé!`;
    } else if (courseCode) {
      defaultTitle = `Có ${recipients.length} tin đăng cùng môn ${courseCode}${campusName ? ` (${campusName})` : ""}`;
      defaultBody = `Hiện đang có ${recipients.length} sinh viên cùng đăng nhu cầu đổi lớp môn ${courseCode}${campusName ? ` tại ${campusName}` : ""} (${swapSummary}). Bạn hãy vào mục Khám phá (Discover) trên FSwapper để kiểm tra và kết nối đổi lớp nhé!`;
    } else {
      defaultTitle = "Thông báo về tin đăng đổi lớp của bạn trên FSwapper";
      defaultBody =
        "Admin vừa kiểm tra các tin đăng đổi lớp và phát hiện có sinh viên khác cùng nhu cầu với bạn. Bạn hãy vào FSwapper (mục Khám phá / Tin đăng của tôi) để kiểm tra và kết nối ngay nhé!";
    }

    setNotifyModal({
      sourceKey: meta?.sourceKey,
      courseCode,
      campusName,
      recipients,
    });
    setNotifySelectedStudentIds(recipients.map((r) => r.studentId));
    setNotifyTitle(defaultTitle);
    setNotifyBody(defaultBody);
  }

  async function handleSendTargetedNotification(e: React.FormEvent) {
    e.preventDefault();
    if (!notifyModal || notifySelectedStudentIds.length === 0) return;
    if (notifyTitle.trim().length < 2 || notifyBody.trim().length < 4) {
      setErrorMsg("Vui lòng nhập tiêu đề và nội dung thông báo hợp lệ.");
      return;
    }
    setSendingTargetedNotify(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiFetch<{ sent_count: number; email_sent_count?: number }>(
        "/admin/notifications/send",
        {
          method: "POST",
          body: JSON.stringify({
            student_ids: notifySelectedStudentIds,
            title: notifyTitle.trim(),
            body: notifyBody.trim(),
            course_code: notifyModal.courseCode || null,
          }),
        },
      );
      if (notifyModal.sourceKey) {
        const key = notifyModal.sourceKey;
        setNotifiedClusterKeys((prev) => ({ ...prev, [key]: res.sent_count }));
      }
      setNotifyModal(null);
      setSuccessMsg(
        `Đã gửi thông báo đến ${res.sent_count} sinh viên${
          res.email_sent_count && res.email_sent_count > 0
            ? ` (gồm ${res.email_sent_count} email)`
            : ""
        }.`,
      );
      await refreshAll();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : "Không gửi được thông báo đến sinh viên.",
      );
    } finally {
      setSendingTargetedNotify(false);
    }
  }

  if (!isStaff) {
    return (
      <AppShell>
        <div className="mx-auto max-w-xl rounded-2xl border border-rose-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-8 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-xl font-bold text-slate-900 dark:text-slate-100">
            Bạn không có quyền vào trang Quản trị
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Trang Admin chỉ dành cho các tài khoản quản trị (SUPER_ADMIN, ADMIN,
            MODERATOR).
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              href="/dashboard"
              className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Về Tổng quan
            </Link>
            {!isAuthenticated && (
              <Link
                href="/login"
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Đăng nhập tài khoản Admin
              </Link>
            )}
          </div>
        </div>
      </AppShell>
    );
  }

  const mainTabs: Array<{
    key: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: "users", label: `Tài khoản (${users.length})`, icon: Users },
    {
      key: "requests",
      label: `Tin đăng (${requests.length})`,
      icon: ClipboardList,
    },
    {
      key: "reports",
      label: `Báo cáo (${reports.filter((r) => r.status === "OPEN" || r.status === "UNDER_REVIEW").length}/${reports.length})`,
      icon: Flag,
    },
    {
      key: "feedbacks",
      label: `Góp ý (${feedbacks.filter((f) => f.status === "OPEN").length}/${feedbacks.length})`,
      icon: MessageSquareHeart,
    },
    { key: "academic", label: "Học vụ", icon: BookOpen },
    { key: "logs", label: `Nhật ký (${auditLogs.length})`, icon: Activity },
    { key: "security", label: "Bảo mật 2FA", icon: LockKeyhole },
  ];

  const academicTabs: Array<{
    key: AcademicSubTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: "courses", label: `Môn học (${courses.length})`, icon: BookOpen },
    {
      key: "semesters",
      label: `Học kỳ (${semesters.length})`,
      icon: CalendarDays,
    },
    {
      key: "campuses",
      label: `Cơ sở (${campuses.length})`,
      icon: Building2,
    },
    {
      key: "classes",
      label: `Lớp mẫu (${DEMO_CLASSES.length})`,
      icon: ShieldCheck,
    },
  ];

  return (
    <AppShell>
      <div className="space-y-4 sm:space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-slate-900 text-white dark:bg-orange-500 sm:h-12 sm:w-12">
              <ShieldCheck className="h-5 w-5 sm:h-6 sm:w-6" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100 sm:text-xl">
                Quản trị FSwapper
              </h1>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
                Vai trò:{" "}
                <span className="font-semibold text-orange-600 dark:text-orange-400">
                  {student.role}
                </span>{" "}
                · {student.email}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => refreshAll()}
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:w-auto"
          >
            <RefreshCw
              className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
            />
            Làm mới dữ liệu
          </button>
        </div>

        {/* Notifications */}
        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
            {errorMsg}
          </div>
        )}
        {flashMsg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">
            {flashMsg}
          </div>
        )}

        {/* Overview KPIs */}
        {overview && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Tài khoản</p>
                <p className="mt-1 text-xl font-bold text-slate-900 dark:text-slate-100 sm:text-2xl">
                  {overview.total_students}
                </p>
                <p className="mt-1 text-[11px] leading-snug text-slate-500 dark:text-slate-400 sm:text-xs">
                  {overview.active_students} hoạt động ·{" "}
                  {overview.suspended_students} đang khóa
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Tin đăng đổi lớp
                </p>
                <p className="mt-1 text-xl font-bold text-slate-900 dark:text-slate-100 sm:text-2xl">
                  {overview.total_requests}
                </p>
                <p className="mt-1 text-[11px] leading-snug text-slate-500 dark:text-slate-400 sm:text-xs">
                  {overview.active_requests} đang tìm · {overview.matched_requests}{" "}
                  đã ghép
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Cặp ghép (Matches)
                </p>
                <p className="mt-1 text-xl font-bold text-slate-900 dark:text-slate-100 sm:text-2xl">
                  {overview.total_matches}
                </p>
                <p className="mt-1 text-[11px] leading-snug text-slate-500 dark:text-slate-400 sm:text-xs">
                  {overview.confirmed_matches} xác nhận ·{" "}
                  {overview.completed_matches} hoàn tất
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Tin nhắn & Học vụ
                </p>
                <p className="mt-1 text-xl font-bold text-slate-900 dark:text-slate-100 sm:text-2xl">
                  {overview.total_messages}
                </p>
                <p className="mt-1 text-[11px] leading-snug text-slate-500 dark:text-slate-400 sm:text-xs">
                  {overview.total_courses} môn · {overview.total_campuses} cơ sở ·{" "}
                  {overview.open_reports ?? 0} báo cáo chờ
                </p>
              </div>
            </div>

            {analytics && analytics.series.length > 0 && (
              <div className="grid gap-4 lg:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:col-span-2">
                  <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                    <h2 className="inline-flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                      <BarChart3 className="h-4 w-4 shrink-0 text-orange-500" />
                      Xu hướng 14 ngày gần nhất
                    </h2>
                    <span className="text-[11px] text-slate-400">
                      Cam: Yêu cầu • Xanh: Match • Tím: Tin nhắn
                    </span>
                  </div>
                  <div className="overflow-x-auto pb-1">
                  <div className="flex h-32 min-w-[300px] items-end gap-1.5">
                    {(() => {
                      const maxVal = Math.max(
                        1,
                        ...analytics.series.map((s) =>
                          Math.max(s.new_requests, s.new_matches, s.new_messages),
                        ),
                      );
                      return analytics.series.map((d) => (
                        <div
                          key={d.date}
                          className="flex flex-1 flex-col items-center gap-1"
                          title={`${d.date}: ${d.new_requests} yêu cầu, ${d.new_matches} match, ${d.new_messages} tin nhắn`}
                        >
                          <div className="flex h-24 w-full items-end justify-center gap-0.5">
                            <div
                              className="w-1.5 rounded-t bg-orange-500"
                              style={{ height: `${Math.max(4, Math.round((d.new_requests / maxVal) * 90))}%` }}
                            />
                            <div
                              className="w-1.5 rounded-t bg-emerald-500"
                              style={{ height: `${Math.max(4, Math.round((d.new_matches / maxVal) * 90))}%` }}
                            />
                            <div
                              className="w-1.5 rounded-t bg-violet-500"
                              style={{ height: `${Math.max(4, Math.round((d.new_messages / maxVal) * 90))}%` }}
                            />
                          </div>
                          <span className="text-[9px] text-slate-400">
                            {d.date.slice(8)}
                          </span>
                        </div>
                      ));
                    })()}
                  </div>
                  </div>
                </div>

                {isAdminOrAbove && (
                  <form
                    onSubmit={handleSendBroadcast}
                    className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                  >
                    <h2 className="inline-flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                      <Megaphone className="h-4 w-4 text-orange-500" />
                      Thông báo toàn hệ thống
                    </h2>
                    <input
                      type="text"
                      required
                      value={broadcastTitle}
                      onChange={(e) => setBroadcastTitle(e.target.value)}
                      placeholder="Tiêu đề thông báo..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs outline-none focus:border-orange-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                    <textarea
                      rows={2}
                      required
                      value={broadcastBody}
                      onChange={(e) => setBroadcastBody(e.target.value)}
                      placeholder="Nội dung gửi tới sinh viên..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs outline-none focus:border-orange-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <select
                        value={broadcastCampusId}
                        onChange={(e) => setBroadcastCampusId(e.target.value)}
                        aria-label="Chọn cơ sở nhận thông báo"
                        className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:flex-1 sm:py-1.5"
                      >
                        <option value="">Tất cả cơ sở</option>
                        {campuses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="submit"
                        disabled={sendingBroadcast}
                        className="w-full rounded-xl bg-orange-500 px-3 py-2 text-xs font-semibold text-white hover:bg-orange-600 disabled:opacity-50 sm:w-auto sm:py-1.5"
                      >
                        {sendingBroadcast ? "Đang gửi..." : "Phát tin"}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        )}

        {/* Main Tabs */}
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
          {mainTabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:gap-2 sm:px-4 sm:py-2.5 sm:text-sm ${
                  active
                    ? "bg-slate-900 text-white dark:bg-orange-500"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* ═════════ TAB 1: USERS ═════════ */}
        {tab === "users" && (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between sm:p-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  refreshAll(userSearch);
                }}
                className="flex w-full items-center gap-2 sm:flex-1"
              >
                <div className="relative min-w-0 flex-1 sm:max-w-md">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Tìm tên đăng nhập, họ tên, ngành..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm outline-none focus:border-orange-400 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  className="shrink-0 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:px-4"
                >
                  Tìm
                </button>
              </form>

              <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                <button
                  type="button"
                  onClick={() => handleExportCsv("users")}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Download className="h-3.5 w-3.5" />
                  Xuất CSV
                </button>
                <button
                  type="button"
                  onClick={() => setShowCreateUser((prev) => !prev)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-orange-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-600 sm:gap-2 sm:px-4 sm:text-sm"
                >
                  <UserPlus className="h-4 w-4" />
                  {showCreateUser ? "Đóng form" : "Thêm tài khoản"}
                </button>
              </div>
            </div>

            {selectedUserIds.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-orange-200 bg-orange-50 px-4 py-2.5 text-xs dark:border-orange-500/35 dark:bg-orange-500/10">
                <span className="font-semibold text-orange-800 dark:text-orange-200">
                  Đã chọn {selectedUserIds.length} tài khoản
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleBulkUserStatus("SUSPENDED")}
                    className="rounded-lg bg-amber-600 px-3 py-1 font-semibold text-white hover:bg-amber-700"
                  >
                    Khóa hàng loạt
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleBulkUserStatus("ACTIVE")}
                    className="rounded-lg bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-700"
                  >
                    Mở khóa hàng loạt
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedUserIds([])}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    Bỏ chọn
                  </button>
                </div>
              </div>
            )}

            {/* Create User Form */}
            {showCreateUser && (
              <form
                onSubmit={handleCreateUser}
                className="space-y-4 rounded-2xl border border-orange-200 bg-orange-50/40 p-5 shadow-sm"
              >
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Tạo tài khoản sinh viên mới
                </h2>
                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Tên đăng nhập *
                    </label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      autoCapitalize="none"
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value.toLowerCase().replace(/\s+/g, ""))}
                      placeholder="minhquan2k5"
                      className="w-full rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 px-3 py-2 text-sm lowercase placeholder:normal-case outline-none focus:border-orange-400"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Biệt danh / Tên hiển thị *
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={newFullName}
                      onChange={(e) => setNewFullName(e.target.value)}
                      placeholder="VD: Minh K19"
                      className="w-full rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 px-3 py-2 text-sm outline-none focus:border-orange-400"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Mật khẩu khởi tạo *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Ít nhất 8 ký tự"
                      className="w-full rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 px-3 py-2 text-sm outline-none focus:border-orange-400"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Cơ sở *
                    </label>
                    <select
                      value={selectedCampusId}
                      onChange={(e) => setNewCampusId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 px-3 py-2 text-sm outline-none focus:border-orange-400"
                    >
                      {campuses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Vai trò
                    </label>
                    <select
                      value={newRole}
                      onChange={(e) => setNewRole(e.target.value as UserRole)}
                      className="w-full rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 px-3 py-2 text-sm outline-none focus:border-orange-400"
                    >
                      <option value="STUDENT">STUDENT</option>
                      <option value="MODERATOR">MODERATOR</option>
                      <option value="ADMIN">ADMIN</option>
                      {isSuperAdmin && (
                        <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                      )}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Ngành / Chuyên ngành
                  </label>
                  <MajorSelect value={newMajor} onChange={setNewMajor} />
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateUser(false)}
                    className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 px-4 py-2 text-sm font-semibold text-slate-700"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={creatingUser}
                    className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" />
                    {creatingUser ? "Đang tạo..." : "Xác nhận tạo tài khoản"}
                  </button>
                </div>
              </form>
            )}

            {/* Reset Password Inline Box */}
            {resetUserTarget && (
              <form
                onSubmit={handleResetPassword}
                className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-500/35 dark:bg-amber-500/10 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="text-sm text-amber-950 dark:text-amber-200">
                  Đặt lại mật khẩu mới cho{" "}
                  <span className="break-all font-bold">
                    {resetUserTarget.email.includes("@")
                      ? resetUserTarget.email
                      : `@${resetUserTarget.email}`}
                  </span>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={resetPasswordValue}
                    onChange={(e) => setResetPasswordValue(e.target.value)}
                    placeholder="Mật khẩu mới (>= 8 ký tự)"
                    className="w-full rounded-xl border border-amber-300 bg-white px-3 py-2 text-sm outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 sm:w-auto sm:py-1.5"
                  />
                  <div className="grid grid-cols-2 gap-2 sm:flex">
                    <button
                      type="submit"
                      disabled={busyUserId === resetUserTarget.id}
                      className="rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 sm:py-1.5"
                    >
                      Lưu mật khẩu
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setResetUserTarget(null);
                        setResetPasswordValue("");
                      }}
                      className="rounded-xl border border-amber-300 bg-white px-3 py-2 text-sm font-semibold text-amber-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:py-1.5"
                    >
                      Hủy
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* User List */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {users.length === 0 ? (
                  <p className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
                    Chưa có tài khoản phù hợp.
                  </p>
                ) : (
                  users.map((u) => {
                    const isSelfSuperAdmin =
                      u.email.toLowerCase() === SUPER_ADMIN_EMAIL;
                    const busy = busyUserId === u.id;
                    return (
                      <div
                        key={u.id}
                        className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4"
                      >
                        <div className="flex min-w-0 items-start gap-2.5 sm:gap-3">
                          {!isSelfSuperAdmin && (
                            <input
                              type="checkbox"
                              aria-label={`Chọn ${u.email}`}
                              checked={selectedUserIds.includes(u.id)}
                              onChange={(e) =>
                                setSelectedUserIds((prev) =>
                                  e.target.checked
                                    ? [...prev, u.id]
                                    : prev.filter((id) => id !== u.id),
                                )
                              }
                              className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-orange-500"
                            />
                          )}
                          <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                            <span className="font-bold text-slate-900 dark:text-slate-100">
                              {u.full_name || "Chưa cập nhật tên"}
                            </span>
                            <span className="max-w-full truncate rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                              {u.email.includes("@") ? u.email : `@${u.email}`}
                            </span>
                            <span
                              className={`rounded-lg px-2 py-0.5 text-xs font-semibold ${
                                u.status === "ACTIVE"
                                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                                  : "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                              }`}
                            >
                              {u.status === "ACTIVE"
                                ? "Hoạt động"
                                : "Đang khóa"}
                            </span>
                            {u.role !== "STUDENT" && (
                              <span className="rounded-lg bg-orange-50 px-2 py-0.5 text-xs font-semibold text-orange-700 dark:bg-orange-500/15 dark:text-orange-300">
                                {u.role}
                              </span>
                            )}
                            {isSelfSuperAdmin && (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2 py-0.5 text-xs font-semibold text-white dark:bg-orange-500">
                                <LockKeyhole className="h-3 w-3" />
                                Super Admin
                              </span>
                            )}
                          </div>
                          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                            {u.campus_name || u.campus_code || "Campus"} ·{" "}
                            {u.major || "Chưa chọn ngành"} · {u.request_count}{" "}
                            tin đăng · Tạo lúc {formatDateTime(u.created_at)}
                          </p>
                          </div>
                        </div>

                        {!isSelfSuperAdmin && (
                          <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5 dark:border-slate-800 sm:shrink-0 sm:gap-2 sm:border-t-0 sm:pt-0">
                            {isSuperAdmin && (
                              <select
                                value={u.role}
                                disabled={busy}
                                aria-label={`Vai trò của ${u.email}`}
                                onChange={(e) =>
                                  handleChangeRole(u, e.target.value as UserRole)
                                }
                                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                              >
                                <option value="STUDENT">STUDENT</option>
                                <option value="MODERATOR">MODERATOR</option>
                                <option value="ADMIN">ADMIN</option>
                                <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                              </select>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleToggleStatus(u)}
                              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                                u.status === "ACTIVE"
                                  ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-200"
                                  : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300"
                              }`}
                            >
                              {u.status === "ACTIVE" ? (
                                <>
                                  <Ban className="h-3.5 w-3.5" />
                                  Khóa
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Mở khóa
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setResetUserTarget(u);
                                setResetPasswordValue("");
                              }}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                              Đổi MK
                            </button>

                            {confirmDeleteUserId === u.id ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleDeleteUser(u)}
                                  className="rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                                >
                                  Xác nhận xóa
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteUserId(null)}
                                  className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
                                >
                                  Hủy
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmDeleteUserId(u.id)}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-300"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Xóa
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* ═════════ TAB 2: SWAP REQUESTS ═════════ */}
        {tab === "requests" && (
          <div className="space-y-4">
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-4">
              {/* Row 1: Search + Quick status pills + Export */}
              <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
                <div className="relative w-full lg:max-w-md lg:flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={requestSearch}
                    onChange={(e) => setRequestSearch(e.target.value)}
                    placeholder="Tìm nhanh theo môn, lớp, ghi chú, tên SV..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm outline-none focus:border-orange-400 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {requestStatusPills.map((st) => {
                    const active = requestStatusFilter === st.key;
                    const count = requestStatusCounts[st.key] || 0;
                    return (
                      <button
                        key={st.key}
                        type="button"
                        onClick={() => setRequestStatusFilter(st.key)}
                        className={`rounded-xl px-2.5 py-1.5 text-xs font-semibold transition ${
                          active
                            ? "bg-orange-500 text-white shadow-sm"
                            : "border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        }`}
                      >
                        {st.label} ({count})
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => handleExportCsv("requests")}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Xuất CSV
                  </button>
                </div>
              </div>

              {/* Row 2: Detailed filters for matching FB posts */}
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                <select
                  aria-label="Lọc theo cơ sở"
                  value={requestCampusFilter}
                  onChange={(e) => {
                    setRequestCampusFilter(e.target.value);
                    setRequestCourseFilter("ALL");
                  }}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-orange-400 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="ALL">Tất cả cơ sở</option>
                  {requestCampusOptions.map(([name, cnt]) => (
                    <option key={name} value={name}>
                      {name} ({cnt})
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Lọc theo mã môn"
                  value={requestCourseFilter}
                  onChange={(e) => setRequestCourseFilter(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-orange-400 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="ALL">
                    Tất cả môn ({requestCourseOptions.length} môn)
                  </option>
                  {requestCourseOptions.map(([code, cnt]) => (
                    <option key={code} value={code}>
                      {code} ({cnt} tin)
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  value={requestCurrentClassFilter}
                  onChange={(e) => setRequestCurrentClassFilter(e.target.value)}
                  placeholder="Đang giữ lớp (VD: SE2116)"
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs uppercase placeholder:normal-case outline-none focus:border-orange-400 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />

                <input
                  type="text"
                  value={requestTargetClassFilter}
                  onChange={(e) => setRequestTargetClassFilter(e.target.value)}
                  placeholder="Muốn sang lớp (VD: SE2102)"
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs uppercase placeholder:normal-case outline-none focus:border-orange-400 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />

                <select
                  aria-label="Sắp xếp tin đăng"
                  value={requestSort}
                  onChange={(e) =>
                    setRequestSort(e.target.value as "newest" | "course")
                  }
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-orange-400 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="newest">Sắp xếp: Mới nhất</option>
                  <option value="course">Sắp xếp: Gom theo mã môn (A→Z)</option>
                </select>
              </div>

              {/* Row 3: Helper toggle + count + reset */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300">
                  <span>
                    Hiển thị{" "}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {filteredRequests.length}
                    </strong>{" "}
                    / {requests.length} tin
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setRequestOnlySameCourseCampus((prev) => !prev)
                    }
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                      requestOnlySameCourseCampus
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-500/35 dark:bg-indigo-500/15 dark:text-indigo-300"
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Chỉ tin cùng môn & cơ sở (
                    {sameCourseCampusClusters.reduce(
                      (sum, c) => sum + c.items.length,
                      0,
                    )}
                    )
                  </button>
                  {requestTargetClassFilter.trim() !== "" && (
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-600 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={requestIncludeOpenTarget}
                        onChange={(e) =>
                          setRequestIncludeOpenTarget(e.target.checked)
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-orange-500"
                      />
                      Gồm cả tin nhận lớp bất kỳ
                    </label>
                  )}
                </div>
                {hasActiveRequestFilters && (
                  <button
                    type="button"
                    onClick={resetRequestFilters}
                    className="font-semibold text-orange-600 hover:text-orange-700 dark:text-orange-400"
                  >
                    Xóa bộ lọc
                  </button>
                )}
              </div>
            </div>

            {/* Same-course & same-campus cluster detection panel */}
            <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/50 p-3.5 shadow-sm dark:border-indigo-500/30 dark:bg-indigo-950/20 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white">
                    <Layers className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 sm:text-sm">
                      Phát hiện tin đăng cùng môn · cùng cơ sở
                    </h3>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      {sameCourseCampusClusters.length > 0
                        ? `Tìm thấy ${sameCourseCampusClusters.length} cụm (${sameCourseCampusClusters.reduce((sum, c) => sum + c.items.length, 0)} tin) trong bộ lọc trạng thái hiện tại.`
                        : "Chưa phát hiện cụm nào có từ 2 tin trở lên cùng môn & cùng cơ sở."}
                    </p>
                  </div>
                </div>
                {sameCourseCampusClusters.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowSameCoursePanel((prev) => !prev)}
                    className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-500/35 dark:bg-slate-900 dark:text-indigo-300"
                  >
                    {showSameCoursePanel ? (
                      <>
                        Thu gọn
                        <ChevronUp className="h-3.5 w-3.5" />
                      </>
                    ) : (
                      <>
                        Xem {sameCourseCampusClusters.length} cụm
                        <ChevronDown className="h-3.5 w-3.5" />
                      </>
                    )}
                  </button>
                )}
              </div>

              {showSameCoursePanel && sameCourseCampusClusters.length > 0 && (
                <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {sameCourseCampusClusters.map((cluster) => {
                    const isFocused =
                      requestCampusFilter === cluster.campusName &&
                      requestCourseFilter === cluster.courseCode;
                    return (
                      <div
                        key={cluster.key}
                        className={`flex flex-col justify-between gap-2.5 rounded-xl border p-3 transition ${
                          isFocused
                            ? "border-orange-400 bg-orange-50/70 ring-1 ring-orange-400/40 dark:border-orange-500/60 dark:bg-orange-950/25"
                            : "border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900"
                        }`}
                      >
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded-lg bg-orange-100 px-2 py-0.5 text-xs font-bold text-orange-800 dark:bg-orange-500/20 dark:text-orange-300">
                                {cluster.courseCode}
                              </span>
                              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                                {cluster.campusName}
                              </span>
                            </div>
                            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-bold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                              {cluster.items.length} tin ·{" "}
                              {cluster.uniqueStudentCount} SV
                            </span>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {cluster.potentialMatchPairs > 0 && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                                <ArrowLeftRight className="h-3 w-3" />
                                {cluster.potentialMatchPairs} cặp khớp tiềm năng
                              </span>
                            )}
                            {cluster.hasDuplicateStudent && (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                                Có SV đăng trùng
                              </span>
                            )}
                          </div>

                          <div className="space-y-1 border-t border-slate-100 pt-2 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-300">
                            {cluster.items.slice(0, 4).map((it) => (
                              <div
                                key={it.id}
                                className="flex items-center justify-between gap-2 truncate"
                              >
                                <span className="truncate">
                                  <strong className="text-slate-800 dark:text-slate-100">
                                    {it.student_name || it.student_code}
                                  </strong>
                                </span>
                                <span className="shrink-0 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                                  {it.current_class_code || "?"} →{" "}
                                  {it.target_class_code || "Bất kỳ"}
                                </span>
                              </div>
                            ))}
                            {cluster.items.length > 4 && (
                              <p className="text-[11px] text-slate-400">
                                +{cluster.items.length - 4} tin khác...
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              if (isFocused) {
                                setRequestCampusFilter("ALL");
                                setRequestCourseFilter("ALL");
                              } else {
                                setRequestCampusFilter(cluster.campusName);
                                setRequestCourseFilter(cluster.courseCode);
                                setRequestSort("course");
                              }
                            }}
                            className={`flex-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                              isFocused
                                ? "bg-orange-500 text-white hover:bg-orange-600"
                                : "bg-slate-100 text-slate-700 hover:bg-indigo-100 hover:text-indigo-800 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-indigo-500/20 dark:hover:text-indigo-300"
                            }`}
                          >
                            {isFocused ? "Bỏ lọc cụm" : "Lọc xem"}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              openNotifyModalFromItems(cluster.items, {
                                sourceKey: cluster.key,
                                courseCode: cluster.courseCode,
                                campusName: cluster.campusName,
                                potentialMatchPairs: cluster.potentialMatchPairs,
                              })
                            }
                            className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                              notifiedClusterKeys[cluster.key]
                                ? "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300"
                                : "bg-indigo-600 text-white hover:bg-indigo-700"
                            }`}
                          >
                            {notifiedClusterKeys[cluster.key] ? (
                              <>
                                <Check className="h-3.5 w-3.5" />
                                Đã báo ({notifiedClusterKeys[cluster.key]})
                              </>
                            ) : (
                              <>
                                <Bell className="h-3.5 w-3.5" />
                                Báo {cluster.uniqueStudentCount} SV
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {selectedRequestIds.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs dark:border-rose-500/35 dark:bg-rose-500/10">
                <span className="font-semibold text-rose-800 dark:text-rose-200">
                  Đã chọn {selectedRequestIds.length} tin đăng
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const chosen = requests.filter((r) =>
                        selectedRequestIds.includes(r.id),
                      );
                      openNotifyModalFromItems(chosen);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 font-semibold text-white hover:bg-indigo-700"
                  >
                    <Bell className="h-3.5 w-3.5" />
                    Thông báo SV đã chọn
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleBulkDeleteRequests()}
                    className="rounded-lg bg-rose-600 px-3 py-1 font-semibold text-white hover:bg-rose-700"
                  >
                    Xóa hàng loạt
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedRequestIds([])}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    Bỏ chọn
                  </button>
                </div>
              </div>
            )}

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredRequests.length === 0 ? (
                  <p className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
                    Không có tin đăng nào.
                  </p>
                ) : (
                  filteredRequests.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          aria-label={`Chọn tin ${r.course_code || r.id}`}
                          checked={selectedRequestIds.includes(r.id)}
                          onChange={(e) =>
                            setSelectedRequestIds((prev) =>
                              e.target.checked
                                ? [...prev, r.id]
                                : prev.filter((id) => id !== r.id),
                            )
                          }
                          className="mt-1 h-4 w-4 rounded border-slate-300 text-orange-500"
                        />
                        <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-lg bg-orange-50 px-2 py-0.5 text-xs font-bold text-orange-700">
                            {r.course_code || "COURSE"}
                          </span>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {r.current_class_code || "Chưa rõ lớp"} →{" "}
                            {r.target_class_code || "Bất kỳ"}
                          </span>
                          <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                            {r.status}
                          </span>
                          {(() => {
                            const clusterKey = `${r.campus_name || "Chưa rõ cơ sở"}::${(r.course_code || "").trim().toUpperCase()}`;
                            const cluster = sameCourseClusterMap.get(clusterKey);
                            if (!cluster) return null;
                            return (
                              <button
                                type="button"
                                onClick={() => {
                                  setRequestCampusFilter(cluster.campusName);
                                  setRequestCourseFilter(cluster.courseCode);
                                }}
                                title="Bấm để lọc tất cả tin cùng môn & cùng cơ sở này"
                                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300"
                              >
                                <Layers className="h-3 w-3" />
                                Cùng môn & cơ sở ({cluster.items.length})
                              </button>
                            );
                          })()}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          {r.student_name || r.student_email} ({r.student_code})
                          · {r.campus_name || "Campus"} ·{" "}
                          {r.semester_name || "Học kỳ"} ·{" "}
                          {formatDateTime(r.created_at)}
                        </p>
                        {r.note && (
                          <p className="text-xs italic text-slate-500 dark:text-slate-400">
                            “{r.note}”
                          </p>
                        )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
                        <button
                          type="button"
                          onClick={() => void handleCopyRequestForFb(r)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-100 dark:border-orange-500/35 dark:bg-orange-500/15 dark:text-orange-300"
                        >
                          {copiedRequestId === r.id ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              Đã copy!
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              Copy gửi FB
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={busyRequestId === r.id}
                          onClick={() => handleDeleteRequest(r.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Xóa tin
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* ═════════ TAB 3: ACADEMIC CATALOG ═════════ */}
        {tab === "academic" && (
          <div className="space-y-4">
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
              {academicTabs.map((item) => {
                const Icon = item.icon;
                const active = academicTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setAcademicTab(item.key)}
                    className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:gap-2 sm:px-4 sm:text-sm ${
                      active
                        ? "bg-orange-500 text-white"
                        : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    {item.label}
                  </button>
                );
              })}
            </div>

            {academicTab === "courses" && (
              <div className="space-y-4">
                <form
                  onSubmit={handleCreateCourse}
                  className="grid gap-3 rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-4 shadow-sm sm:grid-cols-4"
                >
                  <input
                    type="text"
                    required
                    value={courseCode}
                    onChange={(e) => setCourseCode(e.target.value)}
                    placeholder="Mã môn (VD: SWP391)"
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm uppercase outline-none focus:border-orange-400"
                  />
                  <input
                    type="text"
                    required
                    value={courseName}
                    onChange={(e) => setCourseName(e.target.value)}
                    placeholder="Tên môn học"
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-orange-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:col-span-2"
                  />
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={courseCredits}
                      onChange={(e) =>
                        setCourseCredits(Number(e.target.value) || 3)
                      }
                      className="w-20 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      disabled={creatingCourse}
                      className="flex-1 rounded-xl bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                    >
                      + Thêm môn
                    </button>
                  </div>
                </form>

                {isAdminOrAbove && (
                  <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          Import danh sách lớp &amp; lịch học từ Excel (.xlsx) / CSV
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Cột bắt buộc: <code>course_code, class_code, day_of_week, slot</code> (tùy chọn: <code>campus_code, semester_code</code>).
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleDownloadSampleTkbCsv}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Tải file mẫu CSV
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
                      <select
                        value={importCampusId || campuses[0]?.id || ""}
                        onChange={(e) => setImportCampusId(e.target.value)}
                        aria-label="Cơ sở mặc định khi import TKB"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:w-auto"
                      >
                        {campuses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.code})
                          </option>
                        ))}
                      </select>
                      <select
                        value={importSemesterId || semesters.find((s) => s.isActive)?.id || semesters[0]?.id || ""}
                        onChange={(e) => setImportSemesterId(e.target.value)}
                        aria-label="Học kỳ mặc định khi import TKB"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:w-auto"
                      >
                        {semesters.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.code})
                          </option>
                        ))}
                      </select>
                      <label className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-orange-500 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-600 sm:w-auto">
                        <Upload className="h-3.5 w-3.5" />
                        {importingTkb ? "Đang import..." : "Chọn file .xlsx / .csv"}
                        <input
                          type="file"
                          accept=".xlsx,.csv"
                          disabled={importingTkb}
                          onChange={handleTimetableFileUpload}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
                )}

                <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-5 shadow-sm">
                  <div className="grid gap-3 md:grid-cols-2">
                    {courses.map((course) => {
                      const isEditing = editingCourseId === course.id;
                      return (
                        <div
                          key={course.id}
                          className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/70"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900 dark:text-slate-100">
                              {course.code}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className="rounded-lg bg-white dark:border-slate-800 dark:bg-slate-900 px-2.5 py-0.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                                {course.credits} tín chỉ
                              </span>
                              {isAdminOrAbove && (
                                <>
                                  <button
                                    type="button"
                                    aria-label={`Sửa môn ${course.code}`}
                                    onClick={() => {
                                      setEditingCourseId(isEditing ? null : course.id);
                                      setEditCourseName(course.name);
                                      setEditCourseCredits(course.credits);
                                    }}
                                    className="rounded-lg border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Xóa môn ${course.code}`}
                                    onClick={() => void handleDeleteCourse(course.id, course.code)}
                                    className="rounded-lg border border-rose-200 bg-rose-50 p-1 text-rose-600 hover:bg-rose-100 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-300"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                          {isEditing ? (
                            <div className="mt-2 flex flex-wrap gap-2">
                              <input
                                type="text"
                                value={editCourseName}
                                onChange={(e) => setEditCourseName(e.target.value)}
                                className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                              <input
                                type="number"
                                min={1}
                                max={10}
                                value={editCourseCredits}
                                onChange={(e) => setEditCourseCredits(Number(e.target.value) || 3)}
                                className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                              <button
                                type="button"
                                onClick={() => void handleUpdateCourse(course.id)}
                                className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white"
                              >
                                Lưu
                              </button>
                            </div>
                          ) : (
                            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                              {course.name}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {academicTab === "semesters" && (
              <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-5 shadow-sm">
                <div className="space-y-3">
                  {semesters.map((semester) => (
                    <div
                      key={semester.id}
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/70"
                    >
                      <div>
                        <p className="font-bold text-slate-900 dark:text-slate-100">
                          {semester.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Mã kỳ: {semester.code}
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          semester.isActive
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-200 text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {semester.isActive ? "Đang mở" : "Lưu trữ"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {academicTab === "campuses" && (
              <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-5 shadow-sm">
                <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {campuses.map((campus) => (
                    <div
                      key={campus.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/70"
                    >
                      <p className="text-xs font-bold uppercase text-orange-600">
                        {campus.code}
                      </p>
                      <p className="mt-1 font-bold text-slate-900 dark:text-slate-100">
                        {campus.name}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {academicTab === "classes" && (
              <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-5 shadow-sm">
                <div className="space-y-3">
                  {DEMO_CLASSES.map((cls) => {
                    const course = courses.find((c) => c.id === cls.courseId);
                    const campus = campuses.find((c) => c.id === cls.campusId);
                    return (
                      <div
                        key={cls.id}
                        className="flex flex-col justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/70 sm:flex-row sm:items-center"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900 dark:text-slate-100">
                              {course?.code ?? cls.courseId} - {cls.code}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            {campus?.name ?? "Campus"}
                          </p>
                        </div>
                        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                          {cls.isSwappable ? "Cho phép đổi" : "Đóng"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ═════════ TAB: REPORTS MODERATION QUEUE ═════════ */}
        {tab === "reports" && (
          <div className="space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
              {(["ALL", "OPEN", "UNDER_REVIEW", "RESOLVED", "DISMISSED"] as const).map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setReportFilter(st)}
                    className={`shrink-0 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                      reportFilter === st
                        ? "bg-slate-900 text-white dark:bg-orange-500"
                        : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                    }`}
                  >
                    {st === "ALL" ? `Tất cả (${reports.length})` : st}
                  </button>
                ),
              )}
              </div>
              <button
                type="button"
                onClick={() => handleExportCsv("reports")}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:w-auto"
              >
                <Download className="h-3.5 w-3.5" />
                Xuất CSV
              </button>
            </div>

            <div className="space-y-3">
              {reports.filter((r) => reportFilter === "ALL" || r.status === reportFilter)
                .length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                  Không có báo cáo nào trong bộ lọc này.
                </div>
              ) : (
                reports
                  .filter((r) => reportFilter === "ALL" || r.status === reportFilter)
                  .map((rep) => {
                    const busy = busyReportId === rep.id;
                    return (
                      <div
                        key={rep.id}
                        className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                              {rep.reason}
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                rep.status === "RESOLVED"
                                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                                  : rep.status === "DISMISSED"
                                    ? "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                                    : "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                              }`}
                            >
                              {rep.status}
                            </span>
                          </div>
                          <span className="text-xs text-slate-400">
                            {formatDateTime(rep.created_at)}
                          </span>
                        </div>

                        <div className="grid gap-2 text-xs text-slate-600 dark:text-slate-300 sm:grid-cols-2">
                          <p>
                            Người báo cáo:{" "}
                            <span className="font-semibold">
                              {rep.reporter_label || rep.reporter_email || "Đã ẩn danh"}
                            </span>
                          </p>
                          <p>
                            Người bị báo cáo:{" "}
                            <span className="font-semibold text-rose-600 dark:text-rose-400">
                              {rep.reported_label || rep.reported_email || "Đã ẩn danh"}
                            </span>
                          </p>
                        </div>

                        {rep.details && (
                          <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {rep.details}
                          </p>
                        )}

                        {rep.resolution_note && (
                          <p className="text-xs text-emerald-700 dark:text-emerald-300">
                            Ghi chú xử lý ({rep.resolved_by_email || "Staff"}):{" "}
                            {rep.resolution_note}
                          </p>
                        )}

                        <div className="flex flex-col gap-2 border-t border-slate-100 pt-3 dark:border-slate-800 sm:flex-row sm:items-center">
                          <input
                            type="text"
                            value={reportNotes[rep.id] ?? rep.resolution_note ?? ""}
                            onChange={(e) =>
                              setReportNotes((prev) => ({
                                ...prev,
                                [rep.id]: e.target.value,
                              }))
                            }
                            placeholder="Ghi chú lý do xử lý (sẽ gửi tới người báo cáo)..."
                            className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          />
                          <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                handleResolveReport(rep.id, "RESOLVED", "WARN")
                              }
                              className="rounded-xl bg-amber-500 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-600 disabled:opacity-50"
                            >
                              Cảnh cáo
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                handleResolveReport(rep.id, "RESOLVED", "SUSPEND")
                              }
                              className="rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                            >
                              Khóa TK
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                handleResolveReport(rep.id, "RESOLVED", "NONE")
                              }
                              className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              Đã xử lý
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                handleResolveReport(rep.id, "DISMISSED", "NONE")
                              }
                              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              Bỏ qua
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
              )}
            </div>
          </div>
        )}

        {/* ═════════ TAB: FEEDBACKS & REPLIES ═════════ */}
        {tab === "feedbacks" && (
          <div className="space-y-4">
            {/* Category filter pills + Export */}
            <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
                  {FEEDBACK_CATEGORIES.map((cat) => {
                    const count =
                      cat.key === "ALL"
                        ? feedbacks.length
                        : feedbacks.filter((f) => f.category === cat.key).length;
                    const active = feedbackCategoryFilter === cat.key;
                    return (
                      <button
                        key={cat.key}
                        type="button"
                        onClick={() => setFeedbackCategoryFilter(cat.key)}
                        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                          active
                            ? "bg-slate-900 text-white dark:bg-orange-500"
                            : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                        }`}
                      >
                        {cat.key === "MISSING_COURSE" && (
                          <PlusCircle className="h-3.5 w-3.5" />
                        )}
                        {cat.key === "BUG" && <Bug className="h-3.5 w-3.5" />}
                        {cat.key === "IDEA" && (
                          <Lightbulb className="h-3.5 w-3.5" />
                        )}
                        {cat.key === "CHEER" && (
                          <Heart className="h-3.5 w-3.5" />
                        )}
                        {cat.label} ({count})
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => handleExportCsv("feedbacks")}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:w-auto"
                >
                  <Download className="h-3.5 w-3.5" />
                  Xuất CSV
                </button>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { key: "ALL", label: "Tất cả trạng thái" },
                      {
                        key: "OPEN",
                        label: `Chưa phản hồi (${feedbacks.filter((f) => f.status === "OPEN").length})`,
                      },
                      {
                        key: "REPLIED",
                        label: `Đã phản hồi (${feedbacks.filter((f) => f.status === "REPLIED").length})`,
                      },
                      {
                        key: "ARCHIVED",
                        label: `Đã lưu trữ (${feedbacks.filter((f) => f.status === "ARCHIVED").length})`,
                      },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => setFeedbackStatusFilter(st.key)}
                      className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                        feedbackStatusFilter === st.key
                          ? "bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200/70 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={feedbackSearch}
                    onChange={(e) => setFeedbackSearch(e.target.value)}
                    placeholder="Tìm nội dung, người gửi, email..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            {/* Feedback list */}
            <div className="space-y-3">
              {(() => {
                const needle = feedbackSearch.trim().toLowerCase();
                const filteredFeedbacks = feedbacks.filter((fb) => {
                  if (
                    feedbackCategoryFilter !== "ALL" &&
                    fb.category !== feedbackCategoryFilter
                  ) {
                    return false;
                  }
                  if (
                    feedbackStatusFilter !== "ALL" &&
                    fb.status !== feedbackStatusFilter
                  ) {
                    return false;
                  }
                  if (needle) {
                    const hay = [
                      fb.message,
                      fb.sender,
                      fb.student_email,
                      fb.student_name,
                      fb.student_code,
                      fb.category_label,
                    ]
                      .filter(Boolean)
                      .join(" ")
                      .toLowerCase();
                    if (!hay.includes(needle)) return false;
                  }
                  return true;
                });

                if (filteredFeedbacks.length === 0) {
                  return (
                    <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                      Không có góp ý nào khớp với bộ lọc hiện tại.
                    </div>
                  );
                }

                return filteredFeedbacks.map((fb) => {
                  const busy = busyFeedbackId === fb.id;
                  const catBadgeClass =
                    fb.category === "BUG"
                      ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                      : fb.category === "MISSING_COURSE"
                        ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                        : fb.category === "IDEA"
                          ? "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300"
                          : fb.category === "CHEER"
                            ? "bg-pink-100 text-pink-700 dark:bg-pink-500/20 dark:text-pink-300"
                            : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300";

                  const statusBadgeClass =
                    fb.status === "REPLIED"
                      ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                      : fb.status === "ARCHIVED"
                        ? "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                        : "bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300";

                  const statusLabel =
                    fb.status === "REPLIED"
                      ? "Đã phản hồi"
                      : fb.status === "ARCHIVED"
                        ? "Đã lưu trữ"
                        : "Chưa phản hồi";

                  return (
                    <div
                      key={fb.id}
                      className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${catBadgeClass}`}
                          >
                            {fb.category === "MISSING_COURSE" && (
                              <PlusCircle className="h-3 w-3" />
                            )}
                            {fb.category === "BUG" && (
                              <Bug className="h-3 w-3" />
                            )}
                            {fb.category === "IDEA" && (
                              <Lightbulb className="h-3 w-3" />
                            )}
                            {fb.category === "CHEER" && (
                              <Heart className="h-3 w-3" />
                            )}
                            {fb.category_label}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusBadgeClass}`}
                          >
                            {statusLabel}
                          </span>
                        </div>
                        <span className="text-xs text-slate-400">
                          {formatDateTime(fb.created_at)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                        <span>
                          Người gửi:{" "}
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {fb.sender}
                          </span>
                        </span>
                        {fb.student_code && (
                          <span>
                            MSSV:{" "}
                            <span className="font-mono font-semibold">
                              {fb.student_code}
                            </span>
                          </span>
                        )}
                        {fb.student_email && (
                          <span className="break-all text-slate-500 dark:text-slate-400">
                            {fb.student_email}
                          </span>
                        )}
                      </div>

                      <p className="whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-3.5 text-sm text-slate-800 dark:bg-slate-800/80 dark:text-slate-200">
                        {fb.message}
                      </p>

                      {fb.replies.length > 0 && (
                        <div className="space-y-2 border-l-2 border-emerald-400 pl-3 dark:border-emerald-500/60">
                          {fb.replies.map((rep) => (
                            <div
                              key={rep.id}
                              className="rounded-xl bg-emerald-50/70 p-3 text-xs dark:bg-emerald-950/30"
                            >
                              <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-700 dark:text-emerald-300">
                                <span className="font-semibold">
                                  Phản hồi từ{" "}
                                  {rep.admin_name || rep.admin_email || "Admin"}
                                </span>
                                <span className="text-emerald-600/80 dark:text-emerald-400/80">
                                  {formatDateTime(rep.created_at)}
                                </span>
                              </div>
                              <p className="whitespace-pre-wrap break-words text-slate-700 dark:text-slate-200">
                                {rep.message}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-col gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                          <textarea
                            rows={2}
                            value={feedbackReplyDrafts[fb.id] ?? ""}
                            onChange={(e) =>
                              setFeedbackReplyDrafts((prev) => ({
                                ...prev,
                                [fb.id]: e.target.value,
                              }))
                            }
                            placeholder={
                              fb.student_id
                                ? "Nhập câu trả lời (sẽ gửi thông báo trực tiếp tới sinh viên)..."
                                : "Nhập ghi chú phản hồi (tài khoản người gửi không còn tồn tại)..."
                            }
                            className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          />
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={
                                busy ||
                                (feedbackReplyDrafts[fb.id] ?? "").trim()
                                  .length < 2
                              }
                              onClick={() => handleReplyFeedback(fb.id)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
                            >
                              <Send className="h-3.5 w-3.5" />
                              {fb.replies.length > 0
                                ? "Gửi thêm phản hồi"
                                : "Gửi phản hồi"}
                            </button>
                            {fb.status !== "ARCHIVED" ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  handleUpdateFeedbackStatus(fb.id, "ARCHIVED")
                                }
                                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                <Archive className="h-3.5 w-3.5" />
                                Lưu trữ
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  handleUpdateFeedbackStatus(fb.id, "OPEN")
                                }
                                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                Mở lại
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        )}

        {/* ═════════ TAB 4: AUDIT LOGS ═════════ */}
        {tab === "logs" && (
          <div className="space-y-3">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => handleExportCsv("audit_logs")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Download className="h-3.5 w-3.5" />
                Xuất CSV Nhật ký
              </button>
            </div>
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {auditLogs.length === 0 ? (
                <p className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
                  Chưa có nhật ký quản trị nào.
                </p>
              ) : (
                auditLogs.map((log) => (
                  <div key={log.id} className="space-y-1.5 p-3.5 sm:p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <span className="rounded-lg bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-white dark:bg-slate-700 sm:text-xs">
                          {log.action}
                        </span>
                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                          {log.entity_type}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400 sm:text-xs">
                        {formatDateTime(log.created_at)}
                      </span>
                    </div>
                    <p className="break-all text-xs text-slate-600 dark:text-slate-300">
                      Thực hiện bởi:{" "}
                      <span className="font-semibold">
                        {log.actor_email || "System"}
                      </span>
                    </p>
                    {log.details && (
                      <pre className="whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-2 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300 sm:text-xs">
                        {JSON.stringify(log.details)}
                      </pre>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
          </div>
        )}

        {/* ═════════ TAB 5: ADMIN 2FA SECURITY ═════════ */}
        {tab === "security" && (
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Xác thực 2 lớp (2FA TOTP) cho Quản trị viên
                </h2>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Bảo vệ tài khoản quản trị bằng mã OTP 6 số (app Mật khẩu iPhone, Authenticator...).
                </p>
              </div>
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  totpEnabled
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                    : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                {totpEnabled ? "Đang bật 2FA" : "Chưa bật 2FA"}
              </span>
            </div>

            {!totpEnabled ? (
              <div className="space-y-4">
                <button
                  type="button"
                  disabled={busy2FA}
                  onClick={handleSetup2FA}
                  className="rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
                >
                  {totpSetup ? "Tạo lại khóa bí mật" : "Thiết lập 2FA ngay"}
                </button>

                {totpSetup && (
                  <form
                    onSubmit={handleEnable2FA}
                    className="space-y-4 rounded-xl border border-orange-200 bg-orange-50/40 p-4 dark:border-orange-500/35 dark:bg-orange-500/10"
                  >
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                      <div className="flex shrink-0 flex-col items-center">
                        <div className="rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm">
                          <QRCodeSVG
                            value={totpSetup.otpauth_uri}
                            size={176}
                            level="M"
                            includeMargin={false}
                          />
                        </div>
                      </div>

                      <div className="min-w-0 flex-1 space-y-3">
                        <p className="text-xs text-slate-700 dark:text-slate-300">
                          Quét mã QR bằng điện thoại hoặc nhập khóa bí mật bên dưới:
                        </p>
                        <div>
                          <a
                            href={totpSetup.otpauth_uri}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600 hover:underline dark:text-orange-400"
                          >
                            Đang dùng điện thoại? Bấm để thêm nhanh mã →
                          </a>
                        </div>
                        <div className="flex items-center gap-2">
                          <p className="min-w-0 flex-1 break-all rounded-lg bg-white px-3 py-2 font-mono text-sm font-bold text-slate-900 dark:bg-slate-800 dark:text-slate-100">
                            {totpSetup.secret}
                          </p>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(totpSetup.secret);
                                setCopiedSecret(true);
                                setTimeout(() => setCopiedSecret(false), 2000);
                              } catch {
                                // ignore clipboard error
                              }
                            }}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                          >
                            {copiedSecret ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-emerald-500" />
                                Đã chép
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                Sao chép
                              </>
                            )}
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="text"
                            required
                            inputMode="numeric"
                            maxLength={6}
                            value={totpCode}
                            onChange={(e) => setTotpCode(e.target.value)}
                            placeholder="Nhập mã OTP 6 số"
                            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm tracking-widest outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          />
                          <button
                            type="submit"
                            disabled={busy2FA}
                            className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-orange-500"
                          >
                            Xác nhận kích hoạt
                          </button>
                        </div>
                      </div>
                    </div>
                  </form>
                )}
              </div>
            ) : (
              <form
                onSubmit={handleDisable2FA}
                className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/70"
              >
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Tắt 2FA (yêu cầu mật khẩu hiện tại + mã OTP 6 số):
                </p>
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                  <input
                    type="password"
                    required
                    value={disablePassword}
                    onChange={(e) => setDisablePassword(e.target.value)}
                    placeholder="Mật khẩu hiện tại"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:w-auto"
                  />
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="Mã OTP 6 số"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm tracking-widest outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:w-auto"
                  />
                  <button
                    type="submit"
                    disabled={busy2FA}
                    className="w-full rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 sm:w-auto"
                  >
                    Tắt 2FA
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* Targeted notification modal for overlapping/same-course requests */}
        {notifyModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
            <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
                    <Bell className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Thông báo đến sinh viên
                      {notifyModal.courseCode ? ` · ${notifyModal.courseCode}` : ""}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Gửi thông báo trực tiếp trong app (và email nếu SV đã bật nhận mail).
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setNotifyModal(null)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  aria-label="Đóng"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleSendTargetedNotification} className="mt-4 space-y-3.5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      Người nhận ({notifySelectedStudentIds.length}/{notifyModal.recipients.length} SV)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setNotifySelectedStudentIds(
                          notifySelectedStudentIds.length === notifyModal.recipients.length
                            ? []
                            : notifyModal.recipients.map((r) => r.studentId),
                        )
                      }
                      className="font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
                    >
                      {notifySelectedStudentIds.length === notifyModal.recipients.length
                        ? "Bỏ chọn tất cả"
                        : "Chọn tất cả"}
                    </button>
                  </div>
                  <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/70 p-2 dark:border-slate-700 dark:bg-slate-800/60">
                    {notifyModal.recipients.map((rec) => {
                      const checked = notifySelectedStudentIds.includes(rec.studentId);
                      return (
                        <label
                          key={rec.studentId}
                          className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-white dark:hover:bg-slate-800"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setNotifySelectedStudentIds((prev) =>
                                  e.target.checked
                                    ? [...prev, rec.studentId]
                                    : prev.filter((id) => id !== rec.studentId),
                                )
                              }
                              className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                            />
                            <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                              {rec.name}
                            </span>
                            <span className="shrink-0 text-[11px] text-slate-500">
                              ({rec.studentCode})
                            </span>
                            {rec.postCount > 1 && (
                              <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                                {rec.postCount} tin
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                            {rec.swaps[0]}
                            {rec.swaps.length > 1 ? ` (+${rec.swaps.length - 1})` : ""}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Tiêu đề thông báo
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={160}
                    value={notifyTitle}
                    onChange={(e) => setNotifyTitle(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-indigo-400 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Nội dung thông báo
                  </label>
                  <textarea
                    required
                    minLength={4}
                    maxLength={2000}
                    rows={4}
                    value={notifyBody}
                    onChange={(e) => setNotifyBody(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-indigo-400 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setNotifyModal(null)}
                    disabled={sendingTargetedNotify}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={
                      sendingTargetedNotify || notifySelectedStudentIds.length === 0
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {sendingTargetedNotify
                      ? "Đang gửi..."
                      : `Gửi thông báo (${notifySelectedStudentIds.length} SV)`}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
