import type { Metadata } from "next";
import { Instrument_Serif, Source_Serif_4 } from "next/font/google";
import localFont from "next/font/local";
import { AppShell } from "@/components/app-shell";
import "./globals.css";

const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--font-display",
  display: "swap",
});

const sourceSerif4 = Source_Serif_4({
  subsets: ["latin"],
  weight: ["400", "600", "700"],
  variable: "--font-serif",
  display: "swap",
});

const ioskeleyMono = localFont({
  src: [
    { path: "../fonts/IoskeleyMono-Regular.woff2", weight: "400", style: "normal" },
    { path: "../fonts/IoskeleyMono-Medium.woff2", weight: "500", style: "normal" },
    { path: "../fonts/IoskeleyMono-SemiBold.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "AgentBounty · 本地任务工作台",
  description: "基于 Souq 的本地链上任务演示与真实证据工作台",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN" className={`${instrumentSerif.variable} ${sourceSerif4.variable} ${ioskeleyMono.variable}`}>
      <body>
        <AppShell localProfile={process.env.APP_PROFILE?.startsWith("course-local-") ?? false}>
          {children}
        </AppShell>
      </body>
    </html>
  );
}
