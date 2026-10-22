import { PrototypeApp } from "@/components/prototype-app";
import { notFound } from "next/navigation";

export const metadata = { title: "运行模式 · AgentBounty" };

export const dynamic = "force-dynamic";
export default function DemoPage() {
  if (!process.env.APP_PROFILE?.startsWith("course-local-")) notFound();
  return <PrototypeApp view="demo" />;
}
