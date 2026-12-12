// Modified by AgentBounty contributors from Souq (6bf174a).
import { isLocalProfile } from "@/lib/profile";
import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import "../fonts/google-fonts.css";
import "./globals.css";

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
    <html lang="zh-CN" data-scroll-behavior="smooth">
      <body>
        <AppShell localProfile={isLocalProfile()}>
          {children}
        </AppShell>
      </body>
    </html>
  );
}
