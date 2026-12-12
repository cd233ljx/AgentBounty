import { isLocalProfile } from "@/lib/profile";
import { PrototypeApp } from "@/components/prototype-app";
import { notFound } from "next/navigation";

export const metadata = { title: "验收与结算证据 · AgentBounty" };

export const dynamic = "force-dynamic";
export default async function EvidencePage({ params }: { params: Promise<{ id: string }> }) {
  if (!isLocalProfile()) notFound();
  const { id } = await params;
  return <PrototypeApp view="evidence" id={id} />;
}
