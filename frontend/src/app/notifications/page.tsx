"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BellRing,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Mail,
  Megaphone,
  MessageSquare,
  RefreshCw,
  Send,
  Settings2,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";

import { AppShell } from "@/components/AppShell";
import { apiFetch } from "@/lib/api";
import { useAppState } from "@/lib/app-state";
import { NotificationItem } from "@/types";

interface NotificationPrefs {
  notify_email: boolean;
  notify_push: boolean;
  vapid_public_key?: string | null;
  push_subscriptions_count: number;
}

type NotificationFilter = "ALL" | "UNREAD" | "MATCH" | "MESSAGE" | "SYSTEM";

function getNotificationCategoryMeta(n: NotificationItem) {
  const text = `${n.title} ${n.body}`.toLowerCase();

  if (
    /cảnh cáo|vi phạm|báo cáo|tạm khóa|ban quản trị|đình chỉ/.test(text)
  ) {
    return {
      filterGroup: "SYSTEM" as const,
      label: "Cảnh báo • BQT",
      Icon: ShieldAlert,
      stripe: "border-l-4 border-l-rose-500",
      unreadBox:
        "border-rose-200 bg-rose-50/50 dark:border-rose-500/35 dark:bg-rose-500/10",
      iconBg: n.isRead
        ? "bg-rose-50 text-rose-500 dark:bg-rose-500/10 dark:text-rose-400"
        : "bg-rose-100 text-rose-600 dark:bg-rose-500/20 dark:text-rose-300",
      badgeClass:
        "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300",
    };
  }

  if (n.type === "MATCH") {
    const confirmed = /đồng thuận|hoàn tất|thành công/.test(text);
    return {
      filterGroup: "MATCH" as const,
      label: confirmed ? "Match • Đã đồng thuận" : "Match • Đổi lớp",
      Icon: confirmed ? CheckCircle2 : Sparkles,
      stripe: confirmed
        ? "border-l-4 border-l-emerald-500"
        : "border-l-4 border-l-orange-500",
      unreadBox: confirmed
        ? "border-emerald-200 bg-emerald-50/45 dark:border-emerald-500/35 dark:bg-emerald-500/10"
        : "border-orange-200 bg-orange-50/45 dark:border-orange-500/35 dark:bg-orange-500/10",
      iconBg: n.isRead
        ? confirmed
          ? "bg-emerald-50 text-emerald-500 dark:bg-emerald-500/10 dark:text-emerald-400"
          : "bg-orange-50 text-orange-500 dark:bg-orange-500/10 dark:text-orange-400"
        : confirmed
          ? "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300"
          : "bg-orange-100 text-orange-600 dark:bg-orange-500/20 dark:text-orange-300",
      badgeClass: confirmed
        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
        : "bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300",
    };
  }

  if (n.type === "MESSAGE") {
    return {
      filterGroup: "MESSAGE" as const,
      label: "Tin nhắn",
      Icon: MessageSquare,
      stripe: "border-l-4 border-l-sky-500",
      unreadBox:
        "border-sky-200 bg-sky-50/45 dark:border-sky-500/35 dark:bg-sky-500/10",
      iconBg: n.isRead
        ? "bg-sky-50 text-sky-500 dark:bg-sky-500/10 dark:text-sky-400"
        : "bg-sky-100 text-sky-600 dark:bg-sky-500/20 dark:text-sky-300",
      badgeClass:
        "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300",
    };
  }

  if (/hết hạn|nhắc nhở/.test(text)) {
    return {
      filterGroup: "SYSTEM" as const,
      label: "Nhắc nhở",
      Icon: Clock,
      stripe: "border-l-4 border-l-amber-500",
      unreadBox:
        "border-amber-200 bg-amber-50/45 dark:border-amber-500/35 dark:bg-amber-500/10",
      iconBg: n.isRead
        ? "bg-amber-50 text-amber-500 dark:bg-amber-500/10 dark:text-amber-400"
        : "bg-amber-100 text-amber-600 dark:bg-amber-500/20 dark:text-amber-300",
      badgeClass:
        "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
    };
  }

  return {
    filterGroup: "SYSTEM" as const,
    label: "Hệ thống",
    Icon: Megaphone,
    stripe: "border-l-4 border-l-indigo-500",
    unreadBox:
      "border-indigo-200 bg-indigo-50/45 dark:border-indigo-500/35 dark:bg-indigo-500/10",
    iconBg: n.isRead
      ? "bg-indigo-50 text-indigo-500 dark:bg-indigo-500/10 dark:text-indigo-400"
      : "bg-indigo-100 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300",
    badgeClass:
      "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300",
  };
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function NotificationsPage() {
  const {
    notifications,
    isAuthenticated,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    clearReadNotifications,
    refreshWorkspace,
  } = useAppState();
  const [filter, setFilter] = useState<NotificationFilter>("ALL");
  const [prefs, setPrefs] = useState<NotificationPrefs>({
    notify_email: true,
    notify_push: true,
    push_subscriptions_count: 0,
  });
  const [prefNotice, setPrefNotice] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [confirmClearRead, setConfirmClearRead] = useState(false);
  const [clearingRead, setClearingRead] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [browserPerm, setBrowserPerm] = useState<NotificationPermission | "unsupported">("default");

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setBrowserPerm(Notification.permission);
    } else {
      setBrowserPerm("unsupported");
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    void refreshWorkspace();
  }, [isAuthenticated, refreshWorkspace]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    apiFetch<NotificationPrefs>("/notifications/preferences")
      .then((data) => {
        if (!cancelled) setPrefs(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  const updatePref = async (patch: Partial<Pick<NotificationPrefs, "notify_email" | "notify_push">>) => {
    setSavingPrefs(true);
    setPrefNotice(null);
    try {
      const updated = await apiFetch<NotificationPrefs>("/notifications/preferences", {
        method: "PUT",
        body: JSON.stringify(patch),
      });
      setPrefs(updated);
      setPrefNotice("Đã lưu tùy chọn thông báo ngoài app.");
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleEnableBrowserPush = async () => {
    setPrefNotice(null);
    if (typeof window === "undefined" || !("Notification" in window)) {
      setPrefNotice("Trình duyệt hiện tại không hỗ trợ Web Push.");
      return;
    }
    const perm = await Notification.requestPermission();
    setBrowserPerm(perm);
    if (perm !== "granted") {
      setPrefNotice("Bạn chưa cấp quyền thông báo cho trình duyệt.");
      return;
    }
    try {
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.ready;
        let sub = await reg.pushManager.getSubscription();
        if (!sub && prefs.vapid_public_key) {
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(prefs.vapid_public_key),
          });
        }
        if (sub) {
          const json = sub.toJSON();
          if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
            await apiFetch("/notifications/push-subscriptions", {
              method: "POST",
              body: JSON.stringify({
                endpoint: json.endpoint,
                keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
                user_agent: navigator.userAgent.slice(0, 200),
              }),
            });
          }
        }
      }
      await updatePref({ notify_push: true });
      setPrefNotice("Đã bật thông báo trình duyệt / Web Push thành công.");
    } catch {
      setPrefNotice("Đã cấp quyền thông báo trình duyệt.");
    }
  };

  const handleTestDispatch = async () => {
    setPrefNotice(null);
    try {
      const res = await apiFetch<{ email_sent: boolean; push_targets: number }>(
        "/notifications/test-dispatch",
        { method: "POST" },
      );
      if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
        new Notification("FSwapper", {
          body: "Thông báo thử nghiệm hoạt động bình thường!",
          icon: "/icon-192.png",
        });
      }
      setPrefNotice(
        `Đã kiểm tra kênh ngoài app (Email SMTP: ${res.email_sent ? "Đã gửi" : "Sẵn sàng khi cấu hình SMTP"} • Push endpoints: ${res.push_targets}).`,
      );
    } catch {
      setPrefNotice("Không thể gửi kiểm tra thông báo.");
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshWorkspace();
    } finally {
      setRefreshing(false);
    }
  };

  const unreadList = useMemo(
    () => notifications.filter((n) => !n.isRead),
    [notifications],
  );
  const readCount = notifications.length - unreadList.length;
  const categoryCounts = useMemo(() => {
    let match = 0;
    let message = 0;
    let system = 0;
    for (const item of notifications) {
      const grp = getNotificationCategoryMeta(item).filterGroup;
      if (grp === "MATCH") match += 1;
      else if (grp === "MESSAGE") message += 1;
      else system += 1;
    }
    return { match, message, system };
  }, [notifications]);

  const visibleNotifications = useMemo(() => {
    if (filter === "ALL") return notifications;
    if (filter === "UNREAD") return unreadList;
    return notifications.filter(
      (n) => getNotificationCategoryMeta(n).filterGroup === filter,
    );
  }, [filter, notifications, unreadList]);

  const handleMarkAllRead = () => {
    void markAllNotificationsRead();
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl space-y-4">
        {/* Compact Header */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 sm:text-2xl">
              Thông báo
            </h1>
            {unreadList.length > 0 && (
              <span className="rounded-full bg-orange-500 px-2 py-0.5 text-xs font-bold text-white">
                {unreadList.length} mới
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {unreadList.length > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                title="Đánh dấu đọc tất cả"
                className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Đọc tất cả</span>
              </button>
            )}
            {readCount > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearRead((v) => !v)}
                title={`Xóa ${readCount} thông báo đã đọc`}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-rose-500/40 dark:hover:bg-rose-500/15 dark:hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Xóa đã đọc</span>
              </button>
            )}
            {isAuthenticated && (
              <>
                <button
                  type="button"
                  onClick={handleRefresh}
                  disabled={refreshing}
                  title="Làm mới"
                  aria-label="Làm mới"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsOpen((v) => !v)}
                  title="Cài đặt Email & Web Push"
                  aria-label="Cài đặt Email & Web Push"
                  aria-expanded={settingsOpen}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-xl border transition-colors ${
                    settingsOpen
                      ? "border-orange-500 bg-orange-500 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  <Settings2 className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Confirm Clear Read Notifications */}
        {confirmClearRead && readCount > 0 && (
          <div className="flex flex-col gap-2.5 rounded-2xl border border-rose-200 bg-rose-50/90 px-4 py-3 text-xs dark:border-rose-500/35 dark:bg-rose-500/15 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-medium text-rose-800 dark:text-rose-200">
              Bạn chắc chắn muốn xóa toàn bộ <strong>{readCount}</strong> thông báo đã đọc? Thao tác này không thể hoàn tác.
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={clearingRead}
                onClick={() => setConfirmClearRead(false)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={clearingRead}
                onClick={async () => {
                  const countToDelete = readCount;
                  setClearingRead(true);
                  try {
                    await clearReadNotifications();
                    setConfirmClearRead(false);
                    setActionNotice(`Đã xóa ${countToDelete} thông báo đã đọc.`);
                  } finally {
                    setClearingRead(false);
                  }
                }}
                className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {clearingRead ? "Đang xóa..." : "Xác nhận xóa"}
              </button>
            </div>
          </div>
        )}

        {actionNotice && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-200">
            <span>{actionNotice}</span>
            <button
              type="button"
              onClick={() => setActionNotice(null)}
              className="shrink-0 font-semibold underline"
            >
              Đóng
            </button>
          </div>
        )}

        {/* Collapsible Out-of-App Settings */}
        {isAuthenticated && settingsOpen && (
          <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                Thông báo ngoài ứng dụng
              </span>
              <button
                type="button"
                onClick={handleTestDispatch}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Send className="h-3 w-3 text-orange-500" />
                Thử gửi
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium dark:border-slate-700">
                <input
                  type="checkbox"
                  checked={prefs.notify_email}
                  disabled={savingPrefs}
                  onChange={(e) => void updatePref({ notify_email: e.target.checked })}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-orange-500"
                />
                <Mail className="h-3.5 w-3.5 text-orange-500" />
                Email
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium dark:border-slate-700">
                <input
                  type="checkbox"
                  checked={prefs.notify_push}
                  disabled={savingPrefs}
                  onChange={(e) => void updatePref({ notify_push: e.target.checked })}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-orange-500"
                />
                <BellRing className="h-3.5 w-3.5 text-orange-500" />
                Web Push
              </label>
              <button
                type="button"
                onClick={handleEnableBrowserPush}
                disabled={browserPerm === "unsupported"}
                className="rounded-lg bg-orange-500 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
              >
                {browserPerm === "granted"
                  ? "Push: Đã bật"
                  : browserPerm === "denied"
                    ? "Push: Đang chặn"
                    : "Cấp quyền Push"}
              </button>
            </div>
            {prefNotice && (
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                {prefNotice}
              </p>
            )}
          </div>
        )}

        {/* Compact Horizontal Filter Pills */}
        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          {[
            { key: "ALL" as const, label: "Tất cả", count: notifications.length },
            { key: "UNREAD" as const, label: "Chưa đọc", count: unreadList.length },
            { key: "MATCH" as const, label: "Match", count: categoryCounts.match },
            { key: "MESSAGE" as const, label: "Tin nhắn", count: categoryCounts.message },
            { key: "SYSTEM" as const, label: "Hệ thống", count: categoryCounts.system },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                filter === tab.key
                  ? "bg-slate-900 text-white dark:bg-orange-500"
                  : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              {tab.label}
              {tab.count > 0 ? ` (${tab.count})` : ""}
            </button>
          ))}
        </div>

        {/* Clean Compact Notification Feed */}
        <div className="space-y-2">
          {visibleNotifications.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
              {filter === "UNREAD"
                ? "Bạn đã đọc hết tất cả thông báo."
                : "Chưa có thông báo nào trong mục này."}
            </div>
          ) : (
            visibleNotifications.map((n) => {
              const meta = getNotificationCategoryMeta(n);
              const Icon = meta.Icon;

              return (
                <div
                  key={n.id}
                  className={`flex items-start justify-between gap-3 rounded-2xl border p-3.5 transition-colors ${meta.stripe} ${
                    n.isRead
                      ? "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                      : meta.unreadBox
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <div
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${meta.iconBg}`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {!n.isRead && (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-orange-500" />
                        )}
                        <span
                          className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          • {n.createdAt}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {n.title}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {n.body}
                      </p>
                      {n.href && (
                        <Link
                          href={n.href}
                          onClick={() => {
                            if (!n.isRead) markNotificationRead(n.id);
                          }}
                          className="mt-1.5 inline-block text-xs font-semibold text-orange-600 hover:underline dark:text-orange-400"
                        >
                          Xem chi tiết →
                        </Link>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={() => markNotificationRead(n.id)}
                        title="Đánh dấu đã đọc"
                        aria-label="Đánh dấu đã đọc"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-emerald-500/40 dark:hover:bg-emerald-500/15 dark:hover:text-emerald-300"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void deleteNotification(n.id)}
                      title="Xóa thông báo"
                      aria-label="Xóa thông báo"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-800 dark:hover:border-rose-500/40 dark:hover:bg-rose-500/15 dark:hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </AppShell>
  );
}
