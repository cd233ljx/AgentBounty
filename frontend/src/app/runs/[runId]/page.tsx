import { isLocalProfile } from "@/lib/profile";
import { PrototypeApp } from "@/components/prototype-app";
import { notFound } from "next/navigation";

export const metadata = { title: "执行过程 · AgentBounty" };

export const dynamic = "force-dynamic";
export default async function RunPage({ params }: { params: Promise<{ runId: string }> }) {
  if (!isLocalProfile()) notFound();
  const { runId } = await params;
  return <PrototypeApp view="run" id={runId} />;
}
