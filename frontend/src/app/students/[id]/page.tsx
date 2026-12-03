"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowLeftRight,
  Ban,
  Calendar,
  CheckCircle2,
  Clock,
  Flag,
  Flame,
  GraduationCap,
  IdCard,
  Loader2,
  Mail,
  MapPin,
  MessageSquare,
  Pencil,
  ShieldCheck,
  Sparkles,
  Star,
  UserCheck,
  UserX,
  X,
} from "lucide-react";

import { AppShell } from "@/components/AppShell";
import { ApiError, apiFetch } from "@/lib/api";
import { useAppState } from "@/lib/app-state";
import { normalizeCampusName } from "@/lib/demo-data";
import { useLocale } from "@/lib/i18n";
import { PublicStudentProfile } from "@/types";

type ProfileTab = "posts" | "reviews" | "about";

function formatDate(iso: string | null | undefined, isEn: boolean): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString(isEn ? "en-US" : "vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatMonthYear(iso: string | null | undefined, isEn: boolean): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(isEn ? "en-US" : "vi-VN", {
    month: "long",
    year: "numeric",
  });
}

function StudentPublicProfileContent() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const studentId = params?.id || "";

  const { isAuthenticated, student, blockStudent, submitReport, refreshWorkspace } =
    useAppState();
  const { locale } = useLocale();
  const isEn = locale === "en";

  const [profile, setProfile] = useState<PublicStudentProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ProfileTab>("posts");
  const [blockingBusy, setBlockingBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Report modal
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("Thông tin giả mạo / Spam");
  const [reportDetails, setReportDetails] = useState("");
  const [reportBusy, setReportBusy] = useState(false);

  const loadProfile = useCallback(async () => {
    if (!studentId) return;
    setLoading(true);
    setErrorMsg(null);

    if (!isAuthenticated) {
      if (studentId === student.id || studentId === "me") {
        setProfile({
          student_id: student.id,
          full_name: student.fullName,
          student_code_masked: student.studentCode,
          student_code: student.studentCode,
          email: student.email,
          campus_name: student.campusName,
          major: student.major,
          class_name: student.className,
          avatar_url: student.avatarUrl,
          bio: student.bio,
          joined_at: new Date().toISOString(),
          trust_score: student.trustScore ?? 5.0,
          completed_swaps_count: student.completedSwapsCount ?? 0,
          no_show_count: student.noShowCount ?? 0,
          active_requests_count: 0,
          reviews_count: 0,
          is_self: true,
          is_blocked_by_me: false,
          active_requests: [],
          reviews: [],
        });
        setLoading(false);
        return;
      }
      setErrorMsg(
        isEn
          ? "Please sign in to view other students' profiles."
          : "Vui lòng đăng nhập để xem trang cá nhân của sinh viên khác.",
      );
      setLoading(false);
      return;
    }

    try {
      const data = await apiFetch<PublicStudentProfile>(
        `/students/${encodeURIComponent(studentId)}/public-profile`,
      );
      setProfile({
        ...data,
        campus_name: data.campus_name ? normalizeCampusName(data.campus_name) : null,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : isEn
            ? "Could not load student profile."
            : "Không thể tải hồ sơ sinh viên.",
      );
    } finally {
      setLoading(false);
    }
  }, [studentId, isAuthenticated, student, isEn]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadProfile();
    });
  }, [loadProfile]);

  const handleToggleBlock = async () => {
    if (!profile || profile.is_self || blockingBusy || !isAuthenticated) return;
    setBlockingBusy(true);
    setNotice(null);
    try {
      if (profile.is_blocked_by_me) {
        await apiFetch(`/students/me/blocks/${profile.student_id}`, {
          method: "DELETE",
        });
        await refreshWorkspace();
        setProfile((prev) => (prev ? { ...prev, is_blocked_by_me: false } : prev));
        setNotice(
          isEn
            ? `Unblocked ${profile.full_name}.`
            : `Đã bỏ chặn ${profile.full_name}.`,
        );
      } else {
        await blockStudent(profile.student_id, "Chặn từ trang cá nhân");
        setProfile((prev) => (prev ? { ...prev, is_blocked_by_me: true } : prev));
        setNotice(
          isEn
            ? `Blocked ${profile.full_name}. Their posts will be hidden from Discover.`
            : `Đã chặn ${profile.full_name}. Tin của họ sẽ không hiển thị trên Discover.`,
        );
      }
    } catch (err) {
      setNotice(
        err instanceof ApiError
          ? err.message
          : isEn
            ? "Could not update block status."
            : "Không thể cập nhật trạng thái chặn.",
      );
    } finally {
      setBlockingBusy(false);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || reportBusy) return;
    setReportBusy(true);
    try {
      await submitReport({
        reportedStudentId: profile.student_id,
        reason: reportReason,
        details: reportDetails.trim() || undefined,
      });
      setReportOpen(false);
      setReportDetails("");
      setNotice(
        isEn
          ? "Report submitted. Moderators will review it shortly."
          : "Đã gửi báo cáo vi phạm. Quản trị viên sẽ xem xét sớm.",
      );
    } finally {
      setReportBusy(false);
    }
  };

  const averageRating = useMemo(() => {
    if (!profile || profile.reviews.length === 0) return profile?.trust_score ?? 5.0;
    const sum = profile.reviews.reduce((acc, r) => acc + r.rating, 0);
    return sum / profile.reviews.length;
  }, [profile]);

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => router.back()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {isEn ? "Back" : "Quay lại"}
          </button>
        </div>

        {notice && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-900 dark:border-orange-500/35 dark:bg-orange-500/15 dark:text-orange-200">
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-xs font-semibold underline"
            >
              {isEn ? "Close" : "Đóng"}
            </button>
          </div>
        )}

        {loading ? (
          <div className="flex flex-col items-center justify-center rounded-3xl border border-slate-200 bg-white py-20 dark:border-slate-800 dark:bg-slate-900">
            <Loader2 className="h-8 w-8 animate-spin text-orange-500" />
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
              {isEn ? "Loading profile..." : "Đang tải trang cá nhân..."}
            </p>
          </div>
        ) : errorMsg || !profile ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-slate-800">
              <UserX className="h-7 w-7" />
            </div>
            <h1 className="mt-4 text-lg font-bold text-slate-900 dark:text-slate-100">
              {isEn ? "Profile unavailable" : "Không thể xem trang cá nhân"}
            </h1>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
              {errorMsg ||
                (isEn
                  ? "This student profile could not be found."
                  : "Không tìm thấy hồ sơ sinh viên này.")}
            </p>
            <div className="mt-5 flex justify-center gap-3">
              {!isAuthenticated && (
                <Link
                  href="/login"
                  className="rounded-xl bg-orange-500 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-600"
                >
                  {isEn ? "Sign in" : "Đăng nhập"}
                </Link>
              )}
              <Link
                href="/discover"
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {isEn ? "Back to Discover" : "Về trang Discover"}
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* Facebook-style Cover + Header Card */}
            <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              {/* Cover Banner */}
              <div className="relative h-36 bg-gradient-to-r from-orange-500 via-amber-500 to-orange-400 sm:h-48">
                <div
                  className="absolute inset-0 opacity-20"
                  style={{
                    backgroundImage:
                      "radial-gradient(circle at 20% 25%, white 2px, transparent 2px), radial-gradient(circle at 80% 70%, white 2px, transparent 2px)",
                    backgroundSize: "36px 36px",
                  }}
                />
                {profile.campus_name && (
                  <div className="absolute right-4 top-4 inline-flex items-center gap-1.5 rounded-full bg-black/30 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm">
                    <MapPin className="h-3.5 w-3.5" />
                    Cơ sở {profile.campus_name}
                  </div>
                )}
              </div>

              {/* Avatar + Name + Action Buttons */}
              <div className="px-5 pb-4 sm:px-8">
                <div className="relative -mt-12 flex flex-col gap-4 sm:-mt-14 sm:flex-row sm:items-end sm:justify-between">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:gap-5">
                    {profile.avatar_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={profile.avatar_url}
                        alt={profile.full_name}
                        className="h-24 w-24 shrink-0 rounded-full border-4 border-white bg-white object-cover shadow-md dark:border-slate-900 sm:h-28 sm:w-28"
                      />
                    ) : (
                      <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-full border-4 border-white bg-gradient-to-br from-orange-100 to-amber-100 text-3xl font-extrabold text-orange-700 shadow-md dark:border-slate-900 dark:from-orange-500/30 dark:to-amber-500/20 dark:text-orange-200 sm:h-28 sm:w-28">
                        {profile.full_name.charAt(0).toUpperCase()}
                      </div>
                    )}

                    <div className="pb-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h1 className="text-xl font-extrabold text-slate-900 dark:text-slate-100 sm:text-2xl">
                          {profile.full_name}
                        </h1>
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {profile.student_code || profile.student_code_masked}
                        </span>
                        {profile.match_status && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30">
                            <Sparkles className="h-3 w-3" />
                            {isEn ? "Matched" : "Đã Match"}
                          </span>
                        )}
                      </div>

                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1">
                          <GraduationCap className="h-4 w-4 text-orange-500" />
                          {profile.major}
                        </span>
                        {profile.class_name && (
                          <span>• {isEn ? "Class" : "Lớp"} {profile.class_name}</span>
                        )}
                      </p>

                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                          <Star className="h-3.5 w-3.5 fill-current" />
                          {profile.trust_score.toFixed(1)} {isEn ? "Trust" : "Uy tín"}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {profile.completed_swaps_count}{" "}
                          {isEn ? "swaps completed" : "lần đổi thành công"}
                        </span>
                        {profile.no_show_count > 0 && (
                          <span className="rounded-full bg-rose-50 px-2.5 py-1 font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                            {profile.no_show_count}{" "}
                            {isEn ? "no-shows" : "lần bỏ hẹn"}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2 pb-1">
                    {profile.is_self ? (
                      <Link
                        href="/profile"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-orange-600"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        {isEn ? "Edit Profile" : "Chỉnh sửa hồ sơ"}
                      </Link>
                    ) : (
                      <>
                        {profile.conversation_id ? (
                          <Link
                            href={`/chat?conv=${encodeURIComponent(profile.conversation_id)}`}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-orange-600"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            {isEn ? "Message" : "Nhắn tin"}
                          </Link>
                        ) : profile.active_requests.length > 0 ? (
                          <Link
                            href={`/discover?course=${encodeURIComponent(profile.active_requests[0].course_code)}`}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-orange-600"
                          >
                            <Flame className="h-3.5 w-3.5" />
                            {isEn ? "Find in Discover" : "Tìm trong Discover"}
                          </Link>
                        ) : null}

                        <button
                          type="button"
                          onClick={() => setReportOpen(true)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          <Flag className="h-3.5 w-3.5" />
                          {isEn ? "Report" : "Báo cáo"}
                        </button>

                        <button
                          type="button"
                          disabled={blockingBusy}
                          onClick={handleToggleBlock}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                            profile.is_blocked_by_me
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300"
                              : "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-300"
                          }`}
                        >
                          {blockingBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : profile.is_blocked_by_me ? (
                            <UserCheck className="h-3.5 w-3.5" />
                          ) : (
                            <Ban className="h-3.5 w-3.5" />
                          )}
                          {profile.is_blocked_by_me
                            ? isEn
                              ? "Unblock"
                              : "Bỏ chặn"
                            : isEn
                              ? "Block"
                              : "Chặn"}
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Facebook-style Navigation Tabs */}
                <div className="mt-5 flex gap-1 border-t border-slate-100 pt-2 dark:border-slate-800">
                  {[
                    {
                      key: "posts" as const,
                      label: isEn
                        ? `Swap Posts (${profile.active_requests_count})`
                        : `Bài đăng đổi lớp (${profile.active_requests_count})`,
                    },
                    {
                      key: "reviews" as const,
                      label: isEn
                        ? `Reviews (${profile.reviews_count})`
                        : `Đánh giá (${profile.reviews_count})`,
                    },
                    {
                      key: "about" as const,
                      label: isEn ? "About" : "Giới thiệu",
                    },
                  ].map((tab) => {
                    const active = activeTab === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setActiveTab(tab.key)}
                        className={`relative rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors sm:text-sm ${
                          active
                            ? "bg-orange-50 text-orange-600 dark:bg-orange-500/15 dark:text-orange-300"
                            : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Tab Content */}
            {activeTab === "posts" && (
              <div className="grid gap-5 lg:grid-cols-12">
                {/* Left Sidebar: Intro (like Facebook Intro box) */}
                <aside className="space-y-4 lg:col-span-4">
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      {isEn ? "Intro" : "Giới thiệu"}
                    </h2>
                    {profile.bio ? (
                      <p className="mt-2.5 whitespace-pre-line text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                        {profile.bio}
                      </p>
                    ) : (
                      <p className="mt-2.5 text-xs italic text-slate-400">
                        {isEn
                          ? "No bio added yet."
                          : "Sinh viên chưa thêm giới thiệu bản thân."}
                      </p>
                    )}

                    <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-4 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
                      <div className="flex items-center gap-2.5">
                        <GraduationCap className="h-4 w-4 shrink-0 text-slate-400" />
                        <span>
                          {isEn ? "Major:" : "Ngành:"}{" "}
                          <strong className="text-slate-900 dark:text-slate-100">
                            {profile.major}
                          </strong>
                        </span>
                      </div>
                      {profile.class_name && (
                        <div className="flex items-center gap-2.5">
                          <IdCard className="h-4 w-4 shrink-0 text-slate-400" />
                          <span>
                            {isEn ? "Class:" : "Lớp:"}{" "}
                            <strong className="text-slate-900 dark:text-slate-100">
                              {profile.class_name}
                            </strong>
                          </span>
                        </div>
                      )}
                      {profile.campus_name && (
                        <div className="flex items-center gap-2.5">
                          <MapPin className="h-4 w-4 shrink-0 text-slate-400" />
                          <span>
                            {isEn ? "Campus:" : "Cơ sở:"}{" "}
                            <strong className="text-slate-900 dark:text-slate-100">
                              Cơ sở {profile.campus_name}
                            </strong>
                          </span>
                        </div>
                      )}
                      <div className="flex items-center gap-2.5">
                        <Calendar className="h-4 w-4 shrink-0 text-slate-400" />
                        <span>
                          {isEn ? "Joined" : "Tham gia từ"}{" "}
                          <strong className="text-slate-900 dark:text-slate-100">
                            {formatMonthYear(profile.joined_at, isEn)}
                          </strong>
                        </span>
                      </div>
                    </div>

                    {(profile.email || profile.student_code) && (
                      <div className="mt-4 space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
                        <p className="flex items-center gap-1.5 font-bold">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          {isEn ? "Shared contact info" : "Thông tin liên hệ đã chia sẻ"}
                        </p>
                        {profile.student_code && (
                          <p>
                            MSSV: <strong>{profile.student_code}</strong>
                          </p>
                        )}
                        {profile.email && (
                          <p className="flex items-center gap-1 break-all">
                            <Mail className="h-3.5 w-3.5 shrink-0" />
                            <span>{profile.email}</span>
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </aside>

                {/* Right Feed: Active Swap Posts */}
                <div className="space-y-4 lg:col-span-8">
                  {profile.active_requests.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
                      <ArrowLeftRight className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
                      <p className="mt-3 text-sm font-medium text-slate-600 dark:text-slate-300">
                        {isEn
                          ? "No active swap requests right now."
                          : "Hiện chưa có bài đăng đổi lớp nào đang mở."}
                      </p>
                    </div>
                  ) : (
                    profile.active_requests.map((req) => (
                      <article
                        key={req.id}
                        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3">
                            {profile.avatar_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={profile.avatar_url}
                                alt={profile.full_name}
                                className="h-10 w-10 rounded-full object-cover"
                              />
                            ) : (
                              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-orange-100 text-sm font-bold text-orange-700 dark:bg-orange-500/20 dark:text-orange-300">
                                {profile.full_name.charAt(0).toUpperCase()}
                              </div>
                            )}
                            <div>
                              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                {profile.full_name}{" "}
                                <span className="font-normal text-slate-500 dark:text-slate-400">
                                  {isEn
                                    ? "is looking to swap"
                                    : "đang tìm đổi lớp môn"}{" "}
                                  <strong className="text-orange-600 dark:text-orange-400">
                                    {req.course_code}
                                  </strong>
                                </span>
                              </p>
                              <p className="flex items-center gap-1 text-[11px] text-slate-400">
                                <Clock className="h-3 w-3" />
                                {formatDate(req.created_at, isEn)} • {req.semester_name}
                              </p>
                            </div>
                          </div>

                          <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                            {isEn ? "Open" : "Đang mở"}
                          </span>
                        </div>

                        <p className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-200">
                          {req.course_code} — {req.course_name}
                        </p>

                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                              {isEn ? "Offering class" : "Lớp đang có"}
                            </p>
                            <p className="mt-1 text-base font-bold text-slate-900 dark:text-slate-100">
                              {req.current_class_code}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                              {req.current_schedule_text}
                            </p>
                          </div>

                          <div className="rounded-xl border border-orange-200 bg-orange-50/60 p-3 dark:border-orange-500/30 dark:bg-orange-500/10">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-orange-600 dark:text-orange-400">
                              {isEn ? "Looking for" : "Lớp mong muốn"}
                            </p>
                            <p className="mt-1 text-base font-bold text-orange-700 dark:text-orange-300">
                              {req.target_class_code ||
                                (isEn ? "Any other class" : "Lớp khác bất kỳ")}
                            </p>
                            <p className="mt-0.5 text-xs text-orange-700/80 dark:text-orange-300/80">
                              {req.target_schedule_text ||
                                (isEn
                                  ? "Open to compatible schedules"
                                  : "Linh hoạt lịch học cùng môn")}
                            </p>
                          </div>
                        </div>

                        {req.note && (
                          <div className="mt-3 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs italic text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
                            &ldquo;{req.note}&rdquo;
                          </div>
                        )}

                        {!profile.is_self && (
                          <div className="mt-4 flex justify-end border-t border-slate-100 pt-3 dark:border-slate-800">
                            <Link
                              href={`/discover?course=${encodeURIComponent(req.course_code)}`}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-orange-50 px-3.5 py-2 text-xs font-semibold text-orange-700 hover:bg-orange-100 dark:bg-orange-500/15 dark:text-orange-300 dark:hover:bg-orange-500/25"
                            >
                              <Flame className="h-3.5 w-3.5" />
                              {isEn ? "Swipe on Discover" : "Xem & Quẹt trên Discover"}
                            </Link>
                          </div>
                        )}
                      </article>
                    ))
                  )}
                </div>
              </div>
            )}

            {activeTab === "reviews" && (
              <div className="space-y-4">
                <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      {isEn ? "Swap Partner Reviews" : "Đánh giá từ bạn học đã đổi lớp"}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {isEn
                        ? "Feedback collected after completed swap matches"
                        : "Nhận xét thực tế sau các lần ghép đôi hoàn tất"}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 rounded-xl bg-amber-50 px-4 py-2.5 dark:bg-amber-500/15">
                    <Star className="h-5 w-5 fill-amber-500 text-amber-500" />
                    <div>
                      <p className="text-lg font-extrabold leading-none text-amber-900 dark:text-amber-200">
                        {averageRating.toFixed(1)} / 5.0
                      </p>
                      <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                        {profile.reviews_count} {isEn ? "reviews" : "lượt đánh giá"}
                      </p>
                    </div>
                  </div>
                </div>

                {profile.reviews.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
                    <Star className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
                    <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                      {isEn
                        ? "No reviews yet."
                        : "Chưa có đánh giá nào từ các lượt đổi lớp."}
                    </p>
                  </div>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {profile.reviews.map((rev) => (
                      <div
                        key={rev.id}
                        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            {rev.reviewer_avatar_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={rev.reviewer_avatar_url}
                                alt={rev.reviewer_name}
                                className="h-9 w-9 rounded-full object-cover"
                              />
                            ) : (
                              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                                {rev.reviewer_name.charAt(0).toUpperCase()}
                              </div>
                            )}
                            <div>
                              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                {rev.reviewer_name}
                              </p>
                              <p className="text-[11px] text-slate-400">
                                {formatDate(rev.created_at, isEn)}
                                {rev.course_code ? ` • ${rev.course_code}` : ""}
                              </p>
                            </div>
                          </div>

                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              rev.outcome === "SUCCESS"
                                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                                : "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                            }`}
                          >
                            {rev.outcome === "SUCCESS"
                              ? isEn
                                ? "Completed"
                                : "Thành công"
                              : isEn
                                ? "No-show"
                                : "Bỏ hẹn"}
                          </span>
                        </div>

                        <div className="mt-3 flex items-center gap-1 text-amber-500">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <Star
                              key={star}
                              className={`h-4 w-4 ${
                                star <= rev.rating
                                  ? "fill-current"
                                  : "text-slate-200 dark:text-slate-700"
                              }`}
                            />
                          ))}
                        </div>

                        {rev.comment && (
                          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                            {rev.comment}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === "about" && (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {isEn ? "Student Information" : "Thông tin chi tiết"}
                </h2>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/50">
                    <p className="text-xs font-semibold text-slate-400">
                      {isEn ? "Full Name" : "Họ và tên"}
                    </p>
                    <p className="mt-1 text-sm font-bold text-slate-900 dark:text-slate-100">
                      {profile.full_name}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/50">
                    <p className="text-xs font-semibold text-slate-400">
                      {isEn ? "Student Code" : "Mã số sinh viên"}
                    </p>
                    <p className="mt-1 text-sm font-bold text-slate-900 dark:text-slate-100">
                      {profile.student_code || profile.student_code_masked}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/50">
                    <p className="text-xs font-semibold text-slate-400">
                      {isEn ? "Campus" : "Cơ sở học tập"}
                    </p>
                    <p className="mt-1 text-sm font-bold text-slate-900 dark:text-slate-100">
                      {profile.campus_name ? `Cơ sở ${profile.campus_name}` : "—"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/50">
                    <p className="text-xs font-semibold text-slate-400">
                      {isEn ? "Major & Class" : "Chuyên ngành & Lớp"}
                    </p>
                    <p className="mt-1 text-sm font-bold text-slate-900 dark:text-slate-100">
                      {profile.major}
                      {profile.class_name ? ` • ${profile.class_name}` : ""}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/50 sm:col-span-2">
                    <p className="text-xs font-semibold text-slate-400">
                      {isEn ? "Bio" : "Giới thiệu bản thân"}
                    </p>
                    <p className="mt-1 whitespace-pre-line text-sm text-slate-700 dark:text-slate-200">
                      {profile.bio ||
                        (isEn ? "No bio yet." : "Sinh viên chưa cập nhật giới thiệu.")}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* Report Modal */}
        {reportOpen && profile && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
            <form
              onSubmit={handleSubmitReport}
              className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {isEn
                    ? `Report ${profile.full_name}`
                    : `Báo cáo vi phạm (${profile.full_name})`}
                </h3>
                <button
                  type="button"
                  onClick={() => setReportOpen(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {isEn ? "Reason" : "Lý do báo cáo"}
                </label>
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="Thông tin giả mạo / Spam">Thông tin giả mạo / Spam</option>
                  <option value="Bỏ hẹn sau khi đã xác nhận">Bỏ hẹn sau khi đã xác nhận</option>
                  <option value="Ngôn từ không phù hợp / Quấy rối">Ngôn từ không phù hợp / Quấy rối</option>
                  <option value="Khác">Khác</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {isEn ? "Details (optional)" : "Chi tiết thêm (tùy chọn)"}
                </label>
                <textarea
                  rows={3}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder={
                    isEn
                      ? "Describe what happened..."
                      : "Mô tả ngắn vấn đề bạn gặp phải..."
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setReportOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                >
                  {isEn ? "Cancel" : "Hủy"}
                </button>
                <button
                  type="submit"
                  disabled={reportBusy}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  {reportBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {isEn ? "Submit Report" : "Gửi báo cáo"}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </AppShell>
  );
}

export default function StudentPublicProfilePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-orange-500" />
        </div>
      }
    >
      <StudentPublicProfileContent />
    </Suspense>
  );
}
