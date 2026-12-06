import type { Metadata, Viewport } from "next";
import { Roboto, Roboto_Mono } from "next/font/google";
import { PwaRegistrar } from "@/components/PwaManager";
import { AppStateProvider } from "@/lib/app-state";
import { LocaleProvider } from "@/lib/i18n";
import { ThemeInitializer } from "@/lib/theme";
import "./globals.css";

const robotoSans = Roboto({
  variable: "--font-roboto-sans",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "700"],
  display: "swap",
});

const robotoMono = Roboto_Mono({
  variable: "--font-roboto-mono",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "700"],
  display: "swap",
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
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/icon-512.png", type: "image/png", sizes: "512x512" },
    ],
    shortcut: ["/favicon.ico"],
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
};

const THEME_BOOTSTRAP_SCRIPT = `(function(){try{var s=localStorage.getItem("fpt_classswap_theme_v1");var m=(s==="dark"||s==="light")?s:(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");var d=document.documentElement;d.classList.toggle("dark",m==="dark");d.style.colorScheme=m;var c=m==="dark"?"#0f172a":"#ffffff";var t=document.querySelector('meta[name="theme-color"]');if(!t){t=document.createElement("meta");t.name="theme-color";document.head.appendChild(t);}t.content=c;var cs=document.querySelector('meta[name="color-scheme"]');if(!cs){cs=document.createElement("meta");cs.name="color-scheme";document.head.appendChild(cs);}cs.content=m;}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="vi"
      suppressHydrationWarning
      className={`${robotoSans.variable} ${robotoMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
      </head>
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
