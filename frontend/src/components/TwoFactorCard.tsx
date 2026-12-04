"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, Loader2, ShieldCheck } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

import { ApiError, apiFetch } from "@/lib/api";

interface TwoFactorCardProps {
  isAuthenticated: boolean;
}

export function TwoFactorCard({ isAuthenticated }: TwoFactorCardProps) {
  const [loading, setLoading] = useState(false);
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [totpSetup, setTotpSetup] = useState<{
    secret: string;
    otpauth_uri: string;
  } | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [disablePassword, setDisablePassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    setLoading(true);
    apiFetch<{ totp_enabled: boolean }>("/auth/2fa/status")
      .then((res) => {
        if (!cancelled) setTotpEnabled(Boolean(res.totp_enabled));
      })
      .catch(() => {
        // ignore status error
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  const handleSetup = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ secret: string; otpauth_uri: string }>(
        "/auth/2fa/setup",
        { method: "POST" },
      );
      setTotpSetup(res);
      setTotpCode("");
      setCopiedSecret(false);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Không khởi tạo được 2FA. Thử lại nhé.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/auth/2fa/enable", {
        method: "POST",
        body: JSON.stringify({ code: totpCode.trim() }),
      });
      setTotpEnabled(true);
      setTotpSetup(null);
      setTotpCode("");
      setNotice("Đã bật 2FA cho tài khoản của bạn.");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Mã OTP không đúng. Kiểm tra lại nhé.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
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
      setNotice("Đã tắt 2FA.");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Không tắt được 2FA. Kiểm tra lại mật khẩu và mã OTP.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
            <ShieldCheck className="h-5 w-5 text-orange-500" />
            Xác thực 2 bước (2FA — TOTP)
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Bảo vệ tài khoản bằng mã OTP 6 số từ app Mật khẩu trên iPhone, Google Authenticator, Microsoft Authenticator hoặc Authy. Miễn phí.
          </p>
        </div>
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
        ) : (
          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              totpEnabled
                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            {totpEnabled ? "Đang bật 2FA" : "Chưa bật 2FA"}
          </span>
        )}
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-200">
          {notice}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-200">
          {error}
        </div>
      )}

      {!totpEnabled ? (
        <div className="space-y-4">
          <button
            type="button"
            disabled={!isAuthenticated || busy}
            onClick={handleSetup}
            className="rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
          >
            {totpSetup ? "Tạo lại mã QR & khóa bí mật" : "Thiết lập 2FA ngay"}
          </button>

          {totpSetup && (
            <form
              onSubmit={handleEnable}
              className="space-y-4 rounded-xl border border-orange-200 bg-orange-50/40 p-4 dark:border-orange-500/35 dark:bg-orange-500/10"
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                <div className="flex shrink-0 flex-col items-center gap-2">
                  <div className="rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm">
                    <QRCodeSVG
                      value={totpSetup.otpauth_uri}
                      size={176}
                      level="M"
                      includeMargin={false}
                    />
                  </div>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Quét bằng Mật khẩu (iPhone) / Authenticator
                  </span>
                </div>

                <div className="min-w-0 flex-1 space-y-3">
                  <p className="text-xs text-slate-700 dark:text-slate-300">
                    Mở app Mật khẩu trên iPhone (hoặc Camera), Google Authenticator hay Microsoft Authenticator rồi quét mã QR bên cạnh, hoặc nhập khóa bí mật bên dưới:
                  </p>
                  <div>
                    <a
                      href={totpSetup.otpauth_uri}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600 hover:underline dark:text-orange-400"
                    >
                      Đang dùng điện thoại? Bấm để mở thẳng trong app Mật khẩu / Authenticator →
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
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm tracking-widest outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-orange-500 dark:hover:bg-orange-600"
                    >
                      {busy ? "Đang xác nhận..." : "Xác nhận kích hoạt"}
                    </button>
                  </div>
                </div>
              </div>
            </form>
          )}
        </div>
      ) : (
        <form
          onSubmit={handleDisable}
          className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/70"
        >
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Tắt 2FA (yêu cầu mật khẩu hiện tại + mã OTP 6 số):
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              type="password"
              required
              disabled={!isAuthenticated || busy}
              value={disablePassword}
              onChange={(e) => setDisablePassword(e.target.value)}
              placeholder="Mật khẩu hiện tại"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              required
              inputMode="numeric"
              maxLength={6}
              disabled={!isAuthenticated || busy}
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              placeholder="Mã OTP 6 số"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm tracking-widest outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
          <button
            type="submit"
            disabled={!isAuthenticated || busy}
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-300"
          >
            {busy ? "Đang tắt..." : "Tắt 2FA"}
          </button>
        </form>
      )}
    </div>
  );
}
