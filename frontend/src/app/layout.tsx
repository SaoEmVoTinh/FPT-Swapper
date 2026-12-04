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
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL || "https://fswapper.vercel.app",
  ),
  title: "FSwapper — Tìm người đổi lớp",
  description:
    "Tìm bạn cùng đổi lớp, chỉ ghép khi cả hai cùng đồng ý.",
  alternates: {
    canonical: "/",
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "FSwapper",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/icon-512.png", type: "image/png", sizes: "512x512" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  openGraph: {
    url: "https://fswapper.vercel.app/",
    title: "FSwapper — Tìm người đổi lớp",
    description:
      "Tìm bạn cùng đổi lớp: ghép hai chiều, đổi vòng 3 bên, chat trực tiếp.",
    siteName: "FSwapper",
    locale: "vi_VN",
    type: "website",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "FSwapper — Tìm người đổi lớp",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "FSwapper — Tìm người đổi lớp",
    description:
      "Tìm bạn cùng đổi lớp, chỉ ghép khi cả hai cùng đồng ý.",
    images: ["/og-image.png"],
  },
  ...(process.env.NEXT_PUBLIC_FB_APP_ID
    ? { facebook: { appId: process.env.NEXT_PUBLIC_FB_APP_ID } }
    : {}),
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0f172a" },
  ],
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
