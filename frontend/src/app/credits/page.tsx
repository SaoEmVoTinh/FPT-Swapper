"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft,
  Bug,
  CheckCircle2,
  Coffee,
  Flame,
  Heart,
  Lightbulb,
  Loader2,
  MessageSquareHeart,
  PlusCircle,
  Send,
  Sparkles,
  Users,
} from "lucide-react";

import { AppShell } from "@/components/AppShell";
import { apiFetch, ApiError } from "@/lib/api";
import { useAppState } from "@/lib/app-state";

type FeedbackCategory = "MISSING_COURSE" | "BUG" | "IDEA" | "CHEER";

const FEEDBACK_OPTIONS: Array<{
  key: FeedbackCategory;
  label: string;
  placeholder: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    key: "MISSING_COURSE",
    label: "Thiếu môn / lớp",
    placeholder: "VD: Thiếu mã môn SWP391 hoặc lớp SE1801 ở Campus Đà Nẵng...",
    icon: PlusCircle,
  },
  {
    key: "BUG",
    label: "Báo lỗi",
    placeholder: "VD: Mình bấm nút X trên điện thoại iPhone thì thấy bị...",
    icon: Bug,
  },
  {
    key: "IDEA",
    label: "Ý tưởng hay",
    placeholder: "VD: Ước gì FSwapper có thêm tính năng...",
    icon: Lightbulb,
  },
  {
    key: "CHEER",
    label: "Gửi lời động viên",
    placeholder: "Gửi một câu chúc vui cho tụi mình có thêm động lực code tiếp nhé!",
    icon: Heart,
  },
];

const SPECIAL_THANKS = [
  {
    title: "Hội anh em AI Agents",
    subtitle: "Gemini 4 • Claude 5.5 • ChatGPT",
    desc: "Biệt đội gánh code xuyên đêm gồm Gemini 4 (Neon, Carbon, Hydrogen, Orchestrator), Claude 5.5 (Opus, Sonnet) và ChatGPT — soi lỗi bảo mật, sửa bug từng dòng, lọc hơn 2.600 môn học và không bao giờ kêu mệt lúc 2 giờ sáng.",
    icon: Sparkles,
    badge: "AI Crew",
  },
  {
    title: "Sinh viên 5 cơ sở toàn quốc",
    subtitle: "HN • ĐN • HCM • QN • CT",
    desc: "Nguồn cảm hứng lớn nhất từ những đêm F5 group Facebook tìm người đổi slot 1 thứ 2 cho kịp giờ ngủ nướng.",
    icon: Users,
    badge: "5 Campus",
  },
  {
    title: "Cà phê sữa đá & Trà sữa đêm",
    subtitle: "Nhà tài trợ năng lượng không chính thức",
    desc: "Đồng hành qua hàng chục buổi fix bug lúc 2 giờ sáng, chỉnh từng pixel trên iOS Safari và giữ server sống khỏe qua mùa đăng ký lớp.",
    icon: Coffee,
    badge: "Fuel",
  },
  {
    title: "Và chính bạn!",
    subtitle: "Người đang đọc tới dòng này",
    desc: "Cảm ơn bạn đã ghé qua góc hậu trường nhỏ này. Chúc bạn kỳ này đổi được đúng slot đẹp, giảng viên dễ thương và pass môn nhẹ nhàng!",
    icon: MessageSquareHeart,
    badge: "You ★",
  },
];

const FUN_FACTS = [
  { value: "0%", label: "Quảng cáo làm phiền" },
  { value: "100%", label: "Sinh viên tự làm" },
  { value: "5 Cơ sở", label: "Cùng chung một nhà" },
  { value: "∞", label: "Ly cà phê đã tiêu thụ" },
];

export default function CreditsPage() {
  const { student, isAuthenticated } = useAppState();
  const [category, setCategory] = useState<FeedbackCategory>("MISSING_COURSE");
  const [nickname, setNickname] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeOption =
    FEEDBACK_OPTIONS.find((opt) => opt.key === category) || FEEDBACK_OPTIONS[0];

  async function handleSubmitFeedback(e: React.FormEvent) {
    e.preventDefault();
    if (message.trim().length < 5) {
      setErrorMsg("Viết thêm vài chữ cho tụi mình dễ hiểu hơn nhé (tối thiểu 5 ký tự).");
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiFetch<{ message: string }>("/reports/feedback", {
        method: "POST",
        body: JSON.stringify({
          category,
          message: message.trim(),
          nickname: nickname.trim() || undefined,
        }),
      });
      setSuccessMsg(
        res.message || "Đã nhận góp ý của bạn! Cảm ơn bạn nhiều nhé.",
      );
      setMessage("");
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : "Không gửi được góp ý lúc này, bạn thử lại sau chút nhé.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Back link */}
        <div>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-orange-600 dark:text-slate-400 dark:hover:text-orange-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Quay lại Dashboard
          </Link>
        </div>

        {/* Playful Hero */}
        <section className="relative overflow-hidden rounded-3xl border border-orange-200/80 bg-gradient-to-br from-orange-50 via-white to-amber-50/70 p-6 shadow-sm dark:border-orange-500/25 dark:from-slate-900 dark:via-slate-900 dark:to-orange-950/30 sm:p-8">
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-orange-200/80 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800">
              <Image
                src="/logo.png"
                alt="FSwapper"
                width={48}
                height={48}
                className="h-12 w-12 rounded-xl object-contain"
              />
            </div>
            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-500/10 px-3 py-1 text-[11px] font-bold text-orange-600 dark:bg-orange-500/20 dark:text-orange-300">
                <Flame className="h-3.5 w-3.5" />
                Góc hậu trường &amp; Hộp thư góp ý
              </span>
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
                Ai đứng sau FSwapper vậy?
              </h1>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                FSwapper ra đời từ nỗi đau chung của sinh viên mỗi đầu kỳ: lướt mỏi tay trong group chat chỉ để tìm một người chịu đổi slot 1 sáng thứ 2. Tụi mình làm web này để mọi người ghép đổi nhanh, gọn và bớt mệt hơn một chút.
              </p>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {FUN_FACTS.map((item) => (
              <div
                key={item.label}
                className="rounded-2xl border border-orange-200/60 bg-white/85 p-3 text-center dark:border-slate-800 dark:bg-slate-900/80"
              >
                <p className="text-lg font-extrabold text-orange-600 dark:text-orange-400">
                  {item.value}
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  {item.label}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Credits Section */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-orange-500" />
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Credits — Đội ngũ làm nên FSwapper
            </h2>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Quân
                  </p>
                  <p className="text-xs font-semibold text-orange-600 dark:text-orange-400">
                    Co-Creator • Lớp AI21A01 • Campus Đà Nẵng
                  </p>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  Builder
                </span>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                Chuyên hệ thống hóa ý tưởng, kiến trúc sản phẩm, dọn bug xuyên đêm và chăm chút từng chi tiết trải nghiệm cho sinh viên trên cả điện thoại lẫn máy tính.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Hoàng
                  </p>
                  <p className="text-xs font-semibold text-orange-600 dark:text-orange-400">
                    Co-Creator • Lớp AI21A01 • Campus Đà Nẵng
                  </p>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  Builder
                </span>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                Đồng hành lên ý tưởng, thiết kế luồng đổi lớp chuẩn thực tế của sinh viên và cùng nhau biến FSwapper từ bản nháp thành web chạy thật cho cả 5 cơ sở.
              </p>
            </div>
          </div>
        </section>

        {/* Special Thanks To */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Heart className="h-4 w-4 text-rose-500" />
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Special Thanks To
            </h2>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {SPECIAL_THANKS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600 dark:bg-orange-500/15 dark:text-orange-400">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {item.title}
                        </h3>
                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {item.subtitle}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-orange-700 dark:bg-orange-500/15 dark:text-orange-300">
                      {item.badge}
                    </span>
                  </div>
                  <p className="mt-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {item.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Interactive Feedback Box */}
        <section
          id="gop-y"
          className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6"
        >
          <div className="mb-4 space-y-1">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
              <MessageSquareHeart className="h-4 w-4 text-orange-500" />
              Hộp thư góp ý &amp; Báo thiếu môn
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Thấy thiếu mã môn, gặp lỗi lạ hay có ý tưởng vui vui nào muốn thêm vào FSwapper? Nhắn thẳng cho tụi mình ở đây nhé!
            </p>
          </div>

          <form onSubmit={handleSubmitFeedback} className="space-y-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {FEEDBACK_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = category === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setCategory(opt.key)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                      active
                        ? "border-orange-500 bg-orange-50 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300"
                        : "border-slate-200 bg-slate-50/70 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Tên hoặc biệt danh của bạn (không bắt buộc)
              </label>
              <input
                type="text"
                maxLength={80}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder={
                  isAuthenticated && student.fullName
                    ? `Mặc định: ${student.fullName}`
                    : "VD: Sinh viên K20 ẩn danh..."
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-orange-400 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Nội dung góp ý *
              </label>
              <textarea
                rows={4}
                required
                minLength={5}
                maxLength={1000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={activeOption.placeholder}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-orange-400 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
              <p className="mt-1 text-right text-[11px] text-slate-400">
                {message.length}/1000
              </p>
            </div>

            {errorMsg && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-300">
                {errorMsg}
              </div>
            )}

            {successMsg && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            <div className="flex flex-col items-stretch justify-between gap-2 sm:flex-row sm:items-center">
              <p className="text-[11px] text-slate-400 dark:text-slate-500">
                Góp ý của bạn sẽ gửi thẳng tới hộp thông báo của đội ngũ quản trị.
              </p>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-orange-500 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-orange-600 disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                {submitting ? "Đang gửi..." : "Gửi góp ý"}
              </button>
            </div>
          </form>
        </section>
      </div>
    </AppShell>
  );
}
