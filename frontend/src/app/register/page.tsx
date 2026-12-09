"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, CheckCircle2, Loader2 } from "lucide-react";
import { LegalDocType, LegalModal } from "@/components/LegalModal";
import { MajorSelect } from "@/components/MajorSelect";
import { ThemeToggle } from "@/components/ThemeToggle";
import { apiFetch, ApiError } from "@/lib/api";
import { AuthMeResponse, useAppState } from "@/lib/app-state";

export default function RegisterPage() {
  const router = useRouter();
  const { campuses, setAuthenticatedUser } = useAppState();
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [campusId, setCampusId] = useState("");
  const [major, setMajor] = useState("Kỹ thuật phần mềm");
  const [className, setClassName] = useState("");
  const [password, setPassword] = useState("");
  const [agreeDataProcessing, setAgreeDataProcessing] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [confirmStep, setConfirmStep] = useState(false);
  const [legalDoc, setLegalDoc] = useState<LegalDocType | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const selectedCampusId = campuses.some((c) => c.id === campusId)
    ? campusId
    : campuses[0]?.id || "";
  const selectedCampusObj = campuses.find((c) => c.id === selectedCampusId);

  const handleReviewStep = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUsername = username.trim().toLowerCase();
    const missingOrInvalid: string[] = [];

    if (!fullName.trim()) {
      missingOrInvalid.push("Biệt danh / Nickname");
    }
    if (!cleanUsername) {
      missingOrInvalid.push("Tên đăng nhập");
    } else if (!/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
      missingOrInvalid.push(
        "Tên đăng nhập (3–32 ký tự, không dấu, chỉ gồm chữ, số, ., _, -)",
      );
    }
    if (!selectedCampusId) {
      missingOrInvalid.push("Campus");
    }
    if (!major.trim()) {
      missingOrInvalid.push("Ngành & Chuyên ngành");
    }
    if (className.trim() && className.trim().length < 2) {
      missingOrInvalid.push("Lớp (tối thiểu 2 ký tự)");
    }
    if (!password) {
      missingOrInvalid.push("Mật khẩu");
    } else if (password.length < 8) {
      missingOrInvalid.push("Mật khẩu (tối thiểu 8 ký tự)");
    }
    if (!agreeDataProcessing) {
      missingOrInvalid.push("Đồng ý xử lý & lưu trữ dữ liệu cá nhân");
    }
    if (!agreeTerms) {
      missingOrInvalid.push("Đồng ý Điều khoản sử dụng");
    }

    if (missingOrInvalid.length > 0) {
      setError(`Bạn đang thiếu hoặc nhập chưa đúng: ${missingOrInvalid.join(", ")}.`);
      return;
    }

    setError("");
    setConfirmStep(true);
  };

  const handleSubmit = async () => {
    setError("");
    setSubmitting(true);
    try {
      const createdUser = await apiFetch<AuthMeResponse>("/auth/register", {
        method: "POST",
        body: JSON.stringify({
          full_name: fullName.trim(),
          username: username.trim().toLowerCase(),
          campus_id: selectedCampusId,
          major: major.trim(),
          class_name: className.trim().toUpperCase() || null,
          password,
          agree_privacy_terms: agreeDataProcessing && agreeTerms,
        }),
      });
      setAuthenticatedUser(createdUser);
      router.push("/dashboard");
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Đăng ký không được, thử lại nhé.");
      }
      setConfirmStep(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 px-4 py-12">
      <div className="relative w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="absolute right-4 top-4">
          <ThemeToggle variant="icon" />
        </div>
        <div className="mb-6 text-center">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <Image
              src="/logo.png"
              alt="FSwapper"
              width={40}
              height={40}
              className="h-10 w-10 rounded-xl object-contain"
            />
            <span className="text-xl font-bold text-slate-900 dark:text-slate-100">
              FSwapper
            </span>
          </Link>
          <h1 className="mt-4 text-2xl font-bold text-slate-900 dark:text-slate-100">
            Tạo tài khoản sinh viên
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Đăng ký để tìm người đổi lớp
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200">
            {error}
          </div>
        )}

        {!confirmStep ? (
          <form onSubmit={handleReviewStep} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                  Biệt danh / Nickname
                </label>
                <input
                  type="text"
                  name="nickname"
                  autoComplete="nickname"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="VD: Sói Cô Độc, J97, Sơn Tùng M-TP..."
                  disabled={submitting}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:disabled:bg-slate-800"
                />
                <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                  Không bắt buộc tên thật, có thể đổi sau.
                </p>
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                  Tên đăng nhập
                </label>
                <input
                  type="text"
                  name="username"
                  autoComplete="username"
                  value={username}
                  autoCapitalize="none"
                  autoCorrect="off"
                  onChange={(e) =>
                    setUsername(e.target.value.toLowerCase().replace(/\s+/g, ""))
                  }
                  placeholder="songgio97"
                  disabled={submitting}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm lowercase placeholder:normal-case outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:disabled:bg-slate-800"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                Campus
              </label>
              <select
                value={selectedCampusId}
                onChange={(e) => setCampusId(e.target.value)}
                disabled={submitting}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:disabled:bg-slate-800"
              >
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                Ngành &amp; Chuyên ngành
              </label>
              <MajorSelect
                value={major}
                onChange={setMajor}
                disabled={submitting}
              />
            </div>

            <div>
              <div className="mb-1.5 flex flex-wrap items-center gap-2">
                <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Lớp (VD: AI21A01, SE1801)
                </label>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  Không bắt buộc
                </span>
              </div>
              <input
                type="text"
                value={className}
                autoCapitalize="characters"
                onChange={(e) => setClassName(e.target.value.toUpperCase())}
                placeholder="Bỏ trống nếu chưa có (VD: AI21A01)"
                disabled={submitting}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm uppercase placeholder:normal-case outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:disabled:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                Mật khẩu (tối thiểu 8 ký tự)
              </label>
              <input
                type="password"
                name="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                disabled={submitting}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:disabled:bg-slate-800"
              />
            </div>

            <div className="space-y-2">
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={agreeDataProcessing}
                  onChange={(e) => setAgreeDataProcessing(e.target.checked)}
                  disabled={submitting}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-orange-500 focus:ring-orange-500"
                />
                <span>
                  Tôi đồng ý cho FSwapper xử lý và lưu trữ thông tin tài khoản tối
                  thiểu trên Supabase để kết nối đổi lớp theo{" "}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setLegalDoc("privacy");
                    }}
                    className="font-semibold text-orange-600 hover:underline dark:text-orange-400"
                  >
                    Chính sách Bảo vệ Dữ liệu Cá nhân
                  </button>
                  .
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={agreeTerms}
                  onChange={(e) => setAgreeTerms(e.target.checked)}
                  disabled={submitting}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-orange-500 focus:ring-orange-500"
                />
                <span>
                  Tôi đã đọc và đồng ý với{" "}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setLegalDoc("terms");
                    }}
                    className="font-semibold text-orange-600 hover:underline dark:text-orange-400"
                  >
                    Điều khoản sử dụng
                  </button>{" "}
                  của nền tảng.
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-500 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-orange-600 transition-colors disabled:opacity-60"
            >
              Kiểm tra lại thông tin
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-200">
              <p className="inline-flex items-center gap-1.5 font-bold">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                Xem lại thông tin trước khi tạo tài khoản
              </p>
              <p className="mt-1">
                <strong>Tên đăng nhập</strong> dùng để vào tài khoản về sau (không cần email hay MSSV). Nhớ lưu lại tên đăng nhập và mật khẩu của bạn nhé.
              </p>
            </div>

            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm dark:border-slate-700 dark:bg-slate-800/70">
              <div className="flex justify-between gap-3 border-b border-slate-200/70 pb-2 dark:border-slate-700">
                <span className="text-slate-500 dark:text-slate-400">Biệt danh / Nickname</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">{fullName.trim()}</span>
              </div>
              <div className="flex justify-between gap-3 border-b border-slate-200/70 pb-2 dark:border-slate-700">
                <span className="text-slate-500 dark:text-slate-400">Tên đăng nhập</span>
                <span className="font-bold text-orange-600 dark:text-orange-400">
                  @{username.trim().toLowerCase()}
                </span>
              </div>
              <div className="flex justify-between gap-3 border-b border-slate-200/70 pb-2 dark:border-slate-700">
                <span className="text-slate-500 dark:text-slate-400">Campus</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {selectedCampusObj ? `${selectedCampusObj.name} (${selectedCampusObj.code})` : "—"}
                </span>
              </div>
              <div className="flex justify-between gap-3 border-b border-slate-200/70 pb-2 dark:border-slate-700">
                <span className="text-slate-500 dark:text-slate-400">Ngành học</span>
                <span className="text-right font-semibold text-slate-900 dark:text-slate-100">{major.trim()}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500 dark:text-slate-400">Lớp</span>
                <span
                  className={
                    className.trim()
                      ? "font-bold uppercase text-slate-900 dark:text-slate-100"
                      : "italic text-slate-400 dark:text-slate-500"
                  }
                >
                  {className.trim() ? className.trim().toUpperCase() : "Chưa nhập"}
                </span>
              </div>
            </div>

            <div className="flex flex-col-reverse gap-2.5 sm:flex-row">
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setError("");
                  setConfirmStep(false);
                }}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <ArrowLeft className="h-4 w-4" />
                Quay lại sửa
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmit}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-orange-500 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-orange-600 disabled:opacity-60"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                {submitting ? "Đang tạo tài khoản..." : "Xác nhận & Đăng ký"}
              </button>
            </div>
          </div>
        )}

        <div className="mt-6 text-center text-sm text-slate-600">
          Đã có tài khoản?{" "}
          <Link
            href="/login"
            className="font-semibold text-orange-600 hover:underline"
          >
            Đăng nhập
          </Link>
        </div>
      </div>

      <LegalModal
        doc={legalDoc}
        onClose={() => setLegalDoc(null)}
        onSwitchDoc={setLegalDoc}
      />
    </div>
  );
}
