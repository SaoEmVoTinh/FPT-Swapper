"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Ban, CheckCheck, Flag, Search, Send, X } from "lucide-react";

import { AppShell } from "@/components/AppShell";
import { MatchStatusBadge } from "@/components/StatusBadge";
import { useAppState } from "@/lib/app-state";

const QUICK_REPLIES = [
  "Chào bạn, lịch rảnh để mình cùng lên FAP / trao đổi là khi nào?",
  "Mình đã kiểm tra kỹ lịch lớp mới rồi, rất phù hợp nhé!",
  "Mình đã bấm xác nhận đổi lớp ở trang Matches rồi.",
];

const REPORT_REASONS = [
  "Thông tin lớp không đúng thực tế",
  "Không phản hồi / bỏ hẹn đổi lớp",
  "Ngôn ngữ thiếu tôn trọng",
  "Khác",
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "SV";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function PartnerAvatar({
  name,
  avatarUrl,
  size = "md",
}: {
  name: string;
  avatarUrl?: string;
  size?: "sm" | "md";
}) {
  const sizeClass = size === "sm" ? "h-9 w-9 text-xs" : "h-10 w-10 text-xs";
  if (avatarUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={avatarUrl}
        alt={name}
        className={`${sizeClass} shrink-0 rounded-full border border-slate-200 object-cover dark:border-slate-700`}
      />
    );
  }
  return (
    <div
      className={`${sizeClass} flex shrink-0 items-center justify-center rounded-full bg-orange-100 font-bold text-orange-700 dark:bg-orange-500/20 dark:text-orange-300`}
    >
      {getInitials(name)}
    </div>
  );
}

export default function ChatPage() {
  const {
    student,
    isAuthenticated,
    conversations,
    matches,
    messages,
    typingByConv,
    sendMessage,
    sendTyping,
    markConversationRead,
    loadConversationMessages,
    realtimeStatus,
    updateMatchStatus,
    submitReport,
    blockStudent,
    refreshWorkspace,
    actionError,
    clearActionError,
  } = useAppState();

  useEffect(() => {
    if (!isAuthenticated) return;
    void refreshWorkspace();
  }, [isAuthenticated, refreshWorkspace]);

  const [selectedId, setSelectedId] = useState<string | null>(
    conversations[0]?.id || null,
  );

  useEffect(() => {
    const convParam = new URLSearchParams(window.location.search).get("conv");
    if (convParam) {
      queueMicrotask(() => setSelectedId(convParam));
    }
  }, []);

  const [convSearch, setConvSearch] = useState("");
  const [draft, setDraft] = useState("");
  const [reportedIds, setReportedIds] = useState<Record<string, boolean>>({});
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);
  const [blockingPartner, setBlockingPartner] = useState(false);
  const [confirmBlockOpen, setConfirmBlockOpen] = useState(false);
  const [busyMatchId, setBusyMatchId] = useState<string | null>(null);
  const [chatNotice, setChatNotice] = useState<string | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const prevConvIdRef = useRef<string | null>(null);
  const prevMsgCountRef = useRef(0);
  const typingStopRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingActiveRef = useRef(false);
  const lastTypingSentRef = useRef(0);
  const lastMarkedMsgIdRef = useRef<string | null>(null);

  const matchById = useMemo(() => {
    const map = new Map<string, (typeof matches)[number]>();
    for (const m of matches) {
      map.set(m.id, m);
    }
    return map;
  }, [matches]);

  const filteredConversations = useMemo(() => {
    const q = convSearch.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.partnerName.toLowerCase().includes(q) ||
        c.courseCode.toLowerCase().includes(q) ||
        c.myClassCode.toLowerCase().includes(q) ||
        c.partnerClassCode.toLowerCase().includes(q) ||
        (c.matches || []).some(
          (m) =>
            m.courseCode.toLowerCase().includes(q) ||
            m.myClassCode.toLowerCase().includes(q) ||
            m.partnerClassCode.toLowerCase().includes(q),
        ),
    );
  }, [conversations, convSearch]);

  const activeConv =
    conversations.find((c) => c.id === selectedId) || conversations[0] || null;

  const activeMessages = useMemo(
    () => (activeConv ? messages.filter((m) => m.conversationId === activeConv.id) : []),
    [activeConv, messages],
  );

  useEffect(() => {
    if (activeConv?.id) {
      loadConversationMessages(activeConv.id);
    }
  }, [activeConv?.id, loadConversationMessages]);

  // Fallback fast polling for active chat when WebSocket is disconnected (e.g. serverless)
  useEffect(() => {
    if (!isAuthenticated || !activeConv?.id || realtimeStatus === "connected") return;
    const convId = activeConv.id;
    const timer = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void loadConversationMessages(convId, { silent: true });
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [isAuthenticated, activeConv?.id, realtimeStatus, loadConversationMessages]);

  // Immediately sync active chat when workspace polling detects a new unread message
  useEffect(() => {
    if (isAuthenticated && activeConv?.id && activeConv.unreadCount > 0) {
      void loadConversationMessages(activeConv.id, { silent: true });
    }
  }, [isAuthenticated, activeConv?.id, activeConv?.unreadCount, loadConversationMessages]);

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;

    const convId = activeConv?.id ?? null;
    const convChanged = prevConvIdRef.current !== convId;
    const countIncreased = activeMessages.length > prevMsgCountRef.current;
    prevConvIdRef.current = convId;
    prevMsgCountRef.current = activeMessages.length;

    if (convChanged) {
      container.scrollTop = container.scrollHeight;
      return;
    }

    if (countIncreased) {
      const latest = activeMessages[activeMessages.length - 1];
      const isFromMe = latest?.senderId === student.id;
      const distanceFromBottom =
        container.scrollHeight - container.scrollTop - container.clientHeight;
      if (isFromMe || distanceFromBottom < 140) {
        container.scrollTo({
          top: container.scrollHeight,
          behavior: "smooth",
        });
      }
    }
  }, [activeConv?.id, activeMessages, student.id]);

  useEffect(() => {
    if (!activeConv?.id || activeMessages.length === 0) return;
    const latest = activeMessages[activeMessages.length - 1];
    if (
      latest &&
      latest.senderId !== student.id &&
      lastMarkedMsgIdRef.current !== latest.id
    ) {
      lastMarkedMsgIdRef.current = latest.id;
      markConversationRead(activeConv.id);
    }
  }, [activeConv?.id, activeMessages, student.id, markConversationRead]);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !draft.trim()) return;
    if (typingStopRef.current) clearTimeout(typingStopRef.current);
    if (typingActiveRef.current) {
      typingActiveRef.current = false;
      sendTyping(activeConv.id, false);
    }
    sendMessage(activeConv.id, draft);
    setDraft("");
  };

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (!activeConv) return;
    const hasText = Boolean(val.trim());
    if (typingStopRef.current) clearTimeout(typingStopRef.current);

    if (hasText) {
      const now = Date.now();
      if (!typingActiveRef.current || now - lastTypingSentRef.current >= 2000) {
        typingActiveRef.current = true;
        lastTypingSentRef.current = now;
        sendTyping(activeConv.id, true);
      }
      typingStopRef.current = setTimeout(() => {
        if (typingActiveRef.current) {
          typingActiveRef.current = false;
          sendTyping(activeConv.id, false);
        }
      }, 2200);
    } else if (typingActiveRef.current) {
      typingActiveRef.current = false;
      sendTyping(activeConv.id, false);
    }
  };

  const isReported = activeConv ? Boolean(reportedIds[activeConv.id]) : false;

  const handleBlockPartner = async () => {
    if (!activeConv?.partnerId || blockingPartner) return;
    setBlockingPartner(true);
    clearActionError();
    try {
      await blockStudent(activeConv.partnerId, "Chặn từ màn hình Chat");
      setConfirmBlockOpen(false);
      setChatNotice(`Đã chặn ${activeConv.partnerName}. Bạn có thể bỏ chặn trong Hồ sơ → Hoạt động & Dữ liệu.`);
    } catch {
      // handled by actionError
    } finally {
      setBlockingPartner(false);
    }
  };

  const handleMatchAction = async (
    matchId: string,
    action: "confirm" | "complete",
  ) => {
    if (!matchId || busyMatchId) return;
    setBusyMatchId(matchId);
    clearActionError();
    try {
      await updateMatchStatus(matchId, action);
    } finally {
      setBusyMatchId(null);
    }
  };

  const handleSubmitReport = async () => {
    if (!activeConv || submittingReport) return;
    setSubmittingReport(true);
    clearActionError();
    try {
      await submitReport({
        conversationId: isAuthenticated ? activeConv.id : undefined,
        reportedStudentId: activeConv.partnerId,
        reason: reportReason,
        details: reportDetails.trim() || undefined,
      });
      setReportedIds((prev) => ({ ...prev, [activeConv.id]: true }));
      setReportDetails("");
      setReportModalOpen(false);
      setChatNotice("Đã gửi báo cáo vi phạm tới Ban quản trị để xem xét.");
    } catch {
      // handled by actionError
    } finally {
      setSubmittingReport(false);
    }
  };

  return (
    <AppShell>
      <div className="space-y-4">
        {actionError && (
          <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-200">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={clearActionError}
              className="text-xs font-semibold underline"
            >
              Đóng
            </button>
          </div>
        )}
        {chatNotice && (
          <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-200">
            <span>{chatNotice}</span>
            <button
              type="button"
              onClick={() => setChatNotice(null)}
              className="text-xs font-semibold underline"
            >
              Đóng
            </button>
          </div>
        )}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              Tin nhắn 1-1
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Chỉ mở cuộc trò chuyện khi hai bên đã Match
            </p>
          </div>
          {realtimeStatus !== "disconnected" && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
                realtimeStatus === "connected"
                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                  : "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  realtimeStatus === "connected"
                    ? "bg-emerald-500"
                    : "bg-amber-500 animate-pulse"
                }`}
              />
              {realtimeStatus === "connected"
                ? "Trực tuyến"
                : "Đang kết nối..."}
            </span>
          )}
        </div>

        <div className="grid h-[calc(100vh-14rem)] min-h-[500px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900 md:grid-cols-3">
          {/* Conversation List */}
          <div
            className={`flex min-h-0 flex-col border-r border-slate-200 dark:border-slate-800 ${
              selectedId ? "hidden md:flex" : "flex"
            }`}
          >
            <div className="space-y-2.5 border-b border-slate-100 p-3.5 dark:border-slate-800">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Hội thoại ({conversations.length})
              </div>
              {conversations.length > 0 && (
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={convSearch}
                    onChange={(e) => setConvSearch(e.target.value)}
                    placeholder="Tìm tên hoặc mã môn..."
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-7 text-xs outline-none focus:border-orange-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  {convSearch && (
                    <button
                      type="button"
                      onClick={() => setConvSearch("")}
                      aria-label="Xóa tìm kiếm hội thoại"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto">
              {filteredConversations.length === 0 ? (
                <p className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
                  {conversations.length === 0
                    ? "Chưa có cuộc trò chuyện nào."
                    : "Không tìm thấy hội thoại phù hợp."}
                </p>
              ) : (
                filteredConversations.map((conv) => {
                  const isSelected = activeConv?.id === conv.id;
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(conv.id);
                        setConfirmBlockOpen(false);
                      }}
                      className={`w-full border-b border-slate-100 p-3.5 text-left transition-colors dark:border-slate-800 ${
                        isSelected
                          ? "bg-orange-50/70 dark:bg-orange-500/15"
                          : "hover:bg-slate-50 dark:hover:bg-slate-800/70"
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <PartnerAvatar
                          name={conv.partnerName}
                          avatarUrl={conv.partnerAvatarUrl}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {conv.partnerName}
                            </span>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {conv.unreadCount > 0 && (
                                <span className="rounded-full bg-orange-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                  {conv.unreadCount}
                                </span>
                              )}
                              <span className="text-[11px] text-slate-400">
                                {conv.lastMessageAt}
                              </span>
                            </div>
                          </div>
                          <p className="mt-0.5 truncate text-xs font-medium text-orange-600 dark:text-orange-400">
                            {conv.matches && conv.matches.length > 1 ? (
                              <>
                                {Array.from(new Set(conv.matches.map((m) => m.courseCode))).join(" • ")}
                                <span className="ml-1.5 rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700 dark:bg-orange-500/20 dark:text-orange-300">
                                  {conv.matches.length} kèo
                                </span>
                              </>
                            ) : (
                              <>
                                {conv.courseCode}: {conv.myClassCode} ⇄{" "}
                                {conv.partnerClassCode}
                              </>
                            )}
                          </p>
                          <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                            {conv.lastMessage}
                          </p>
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Active Chat Pane */}
          <div
            className={`flex h-full min-h-0 flex-col md:col-span-2 ${
              !selectedId ? "hidden md:flex" : "flex"
            }`}
          >
            {!activeConv ? (
              <div className="flex flex-1 items-center justify-center p-8 text-sm text-slate-500 dark:text-slate-400">
                Chọn một cuộc trò chuyện để bắt đầu nhắn tin.
              </div>
            ) : (
              <>
                {/* Swap Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/90">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setSelectedId(null)}
                      className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800 md:hidden"
                    >
                      <ArrowLeft className="h-4 w-4" />
                    </button>
                    {activeConv.partnerId ? (
                      <Link
                        href={`/students/${activeConv.partnerId}`}
                        title="Xem trang cá nhân"
                        className="shrink-0 rounded-full transition-opacity hover:opacity-85"
                      >
                        <PartnerAvatar
                          name={activeConv.partnerName}
                          avatarUrl={activeConv.partnerAvatarUrl}
                          size="sm"
                        />
                      </Link>
                    ) : (
                      <PartnerAvatar
                        name={activeConv.partnerName}
                        avatarUrl={activeConv.partnerAvatarUrl}
                        size="sm"
                      />
                    )}
                    <div>
                      <div className="flex items-center gap-2">
                        {activeConv.partnerId ? (
                          <Link
                            href={`/students/${activeConv.partnerId}`}
                            className="text-sm font-bold text-slate-900 hover:text-orange-600 hover:underline dark:text-slate-100 dark:hover:text-orange-400"
                            title="Xem trang cá nhân"
                          >
                            {activeConv.partnerName}
                          </Link>
                        ) : (
                          <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {activeConv.partnerName}
                          </span>
                        )}
                        {(!activeConv.matches || activeConv.matches.length <= 1) && (
                          <MatchStatusBadge status={activeConv.matchStatus} />
                        )}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {activeConv.matches && activeConv.matches.length > 1 ? (
                          <span>
                            {activeConv.matches.length} kèo đổi lớp cùng đối tác này
                          </span>
                        ) : (
                          <>
                            {activeConv.courseCode} • {activeConv.myClassCode} ⇄{" "}
                            {activeConv.partnerClassCode}
                          </>
                        )}
                        {typingByConv[activeConv.id] && (
                          <span className="ml-2 font-semibold text-orange-600 dark:text-orange-400">
                            • Đang nhập...
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {(!activeConv.matches || activeConv.matches.length <= 1) &&
                      activeConv.matchStatus === "PENDING_CONFIRMATION" &&
                      (matchById.get(activeConv.matchId)?.myConfirmed ? (
                        <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300">
                          Đã xác nhận (chờ đối tác)
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busyMatchId === activeConv.matchId}
                          onClick={() =>
                            void handleMatchAction(activeConv.matchId, "confirm")
                          }
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                        >
                          {busyMatchId === activeConv.matchId
                            ? "Đang xác nhận..."
                            : "Xác nhận đổi lớp"}
                        </button>
                      ))}
                    {(!isAuthenticated || activeConv.partnerId) && (
                      <button
                        type="button"
                        disabled={isReported}
                        onClick={() => setReportModalOpen(true)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        <Flag className="h-3.5 w-3.5" />
                        {isReported ? "Đã báo cáo" : "Báo cáo"}
                      </button>
                    )}
                    {isAuthenticated && activeConv.partnerId && (
                      <button
                        type="button"
                        disabled={blockingPartner}
                        onClick={() => setConfirmBlockOpen((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-60 dark:border-rose-500/35 dark:bg-slate-800 dark:text-rose-300 dark:hover:bg-rose-500/15"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Chặn
                      </button>
                    )}
                  </div>
                </div>

                {confirmBlockOpen && activeConv.partnerId && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-200 bg-rose-50/90 px-4 py-2.5 text-xs dark:border-rose-500/35 dark:bg-rose-500/15">
                    <span className="font-medium text-rose-800 dark:text-rose-200">
                      Chặn <strong>{activeConv.partnerName}</strong>? Hai bạn sẽ không thể nhắn tin hoặc thấy tin đăng của nhau nữa.
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        disabled={blockingPartner}
                        onClick={() => setConfirmBlockOpen(false)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        Hủy
                      </button>
                      <button
                        type="button"
                        disabled={blockingPartner}
                        onClick={() => void handleBlockPartner()}
                        className="rounded-lg bg-rose-600 px-2.5 py-1 font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                      >
                        {blockingPartner ? "Đang chặn..." : "Xác nhận chặn"}
                      </button>
                    </div>
                  </div>
                )}

                {/* Multi-Match Swap Strip (when sharing 2+ swaps with the same partner) */}
                {activeConv.matches && activeConv.matches.length > 1 && (
                  <div className="flex gap-2 overflow-x-auto border-b border-slate-200 bg-white/90 px-4 py-2 dark:border-slate-800 dark:bg-slate-900/70">
                    {activeConv.matches.map((m) => {
                      const fullMatch = matchById.get(m.matchId);
                      return (
                        <div
                          key={m.matchId}
                          className="flex shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800/80"
                        >
                          <span className="font-semibold text-slate-800 dark:text-slate-100">
                            {m.courseCode}: {m.myClassCode} ⇄ {m.partnerClassCode}
                          </span>
                          <MatchStatusBadge status={m.matchStatus} />
                          {m.matchStatus === "PENDING_CONFIRMATION" &&
                            (fullMatch?.myConfirmed ? (
                              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                                Đã xác nhận
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={busyMatchId === m.matchId}
                                onClick={() => void handleMatchAction(m.matchId, "confirm")}
                                className="rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                              >
                                Xác nhận
                              </button>
                            ))}
                          {m.matchStatus === "CONFIRMED" && (
                            <button
                              type="button"
                              disabled={busyMatchId === m.matchId}
                              onClick={() => void handleMatchAction(m.matchId, "complete")}
                              className="rounded-md bg-orange-500 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-orange-600 disabled:opacity-60"
                            >
                              Hoàn tất
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Messages */}
                <div
                  ref={messagesContainerRef}
                  className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-white p-4 dark:bg-slate-950/60"
                >
                  {activeMessages.map((msg, msgIdx) => {
                    if (msg.messageType === "SYSTEM") {
                      return (
                        <div key={msg.id} className="flex justify-center py-1">
                          <span className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {msg.content}
                          </span>
                        </div>
                      );
                    }
                    const isMe = msg.senderId === student.id;
                    const isLastMine =
                      isMe &&
                      msgIdx ===
                        activeMessages.reduce(
                          (last, item, idx) => (item.senderId === student.id ? idx : last),
                          -1,
                        );
                    const isReadByPartner = Boolean(
                      isLastMine &&
                        activeConv.partnerLastReadAt &&
                        msg.rawCreatedAt &&
                        new Date(activeConv.partnerLastReadAt).getTime() >=
                          new Date(msg.rawCreatedAt).getTime(),
                    );
                    return (
                      <div
                        key={msg.id}
                        className={`flex ${isMe ? "justify-end" : "justify-start"}`}
                      >
                        <div
                          className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-sm shadow-xs ${
                            isMe
                              ? "rounded-br-sm bg-orange-500 text-white"
                              : "rounded-bl-sm bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100"
                          }`}
                        >
                          <p className="whitespace-pre-wrap break-words leading-relaxed">
                            {msg.content}
                          </p>
                          <p
                            className={`mt-1 flex items-center gap-1 text-[10px] ${
                              isMe
                                ? "justify-end text-orange-100"
                                : "text-slate-400 dark:text-slate-500"
                            }`}
                          >
                            <span>{msg.createdAt}</span>
                            {msg.pending ? " • Đang gửi..." : ""}
                            {msg.failed ? " • Gửi thất bại" : ""}
                            {isReadByPartner && (
                              <span className="inline-flex items-center gap-0.5 font-semibold">
                                • <CheckCheck className="h-3 w-3" /> Đã xem
                              </span>
                            )}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                  {typingByConv[activeConv.id] && (
                    <div className="flex justify-start">
                      <div className="rounded-2xl rounded-bl-sm bg-slate-100 px-3.5 py-2 text-xs italic text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        {activeConv.partnerName} đang nhập...
                      </div>
                    </div>
                  )}
                </div>

                {/* Quick Replies */}
                <div className="flex gap-1.5 overflow-x-auto border-t border-slate-100 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
                  {QUICK_REPLIES.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setDraft(q)}
                      className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-600 hover:border-orange-200 hover:bg-orange-50 hover:text-orange-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-orange-500/40 dark:hover:bg-orange-500/15 dark:hover:text-orange-300"
                    >
                      {q}
                    </button>
                  ))}
                </div>

                {/* Input */}
                <form
                  onSubmit={handleSend}
                  className="flex items-center gap-2 border-t border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-900"
                >
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => handleDraftChange(e.target.value)}
                    placeholder="Nhập tin nhắn trao đổi lịch đổi lớp..."
                    className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={!draft.trim()}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-500 text-white transition-colors hover:bg-orange-600 disabled:opacity-50"
                    aria-label="Gửi tin nhắn"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Report Modal */}
      {reportModalOpen && activeConv && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Báo cáo vi phạm"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl dark:border dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Báo cáo vi phạm ({activeConv.partnerName})
              </h2>
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2">
              {REPORT_REASONS.map((reason) => (
                <label
                  key={reason}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-xl border p-3 text-sm ${
                    reportReason === reason
                      ? "border-orange-300 bg-orange-50/60 text-slate-900 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-slate-100"
                      : "border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                  }`}
                >
                  <input
                    type="radio"
                    name="reportReason"
                    checked={reportReason === reason}
                    onChange={() => setReportReason(reason)}
                  />
                  {reason}
                </label>
              ))}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Mô tả chi tiết (tùy chọn)
              </label>
              <textarea
                rows={3}
                maxLength={1000}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Ghi rõ thời gian hẹn, tin nhắn liên quan hoặc lý do cụ thể..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={submittingReport}
                onClick={handleSubmitReport}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {submittingReport ? "Đang gửi..." : "Gửi báo cáo"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
