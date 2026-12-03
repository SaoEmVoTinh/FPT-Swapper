import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { PwaRegistrar } from "@/components/PwaManager";
import { AppStateProvider } from "@/lib/app-state";
import { LocaleProvider } from "@/lib/i18n";
import { ThemeInitializer } from "@/lib/theme";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "FPT Swapper — Kết nối đổi lớp sinh viên FPT",
  description:
    "Nền tảng kết nối sinh viên FPT để tìm người đổi lớp học tương thích theo cơ chế matching hai chiều.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/icon-512.png", type: "image/png", sizes: "512x512" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  openGraph: {
    title: "FPT Swapper — Kết nối đổi lớp sinh viên FPT",
    description:
      "Nền tảng kết nối sinh viên FPT tìm người đổi lớp học tương thích theo cơ chế matching hai chiều, đổi vòng 3 bên và chat trực tiếp.",
    siteName: "FPT Swapper",
    locale: "vi_VN",
    type: "website",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "FPT Swapper — Kết nối đổi lớp sinh viên FPT",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "FPT Swapper — Kết nối đổi lớp sinh viên FPT",
    description:
      "Nền tảng kết nối sinh viên FPT tìm người đổi lớp học tương thích theo cơ chế matching hai chiều.",
    images: ["/og-image.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#f97316",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="vi"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <ThemeInitializer />
        <PwaRegistrar />
        <LocaleProvider>
          <AppStateProvider>{children}</AppStateProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
