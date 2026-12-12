// Modified by AgentBounty contributors from Souq (6bf174a).
import { isLocalProfile } from "@/lib/profile";
import { PrototypeApp } from "@/components/prototype-app";
import UpstreamAgentPage from "@/components/upstream-agent-page";

export const metadata = { title: "参与者历史 · AgentBounty" };

export const dynamic = "force-dynamic";
export default async function AgentPage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  return isLocalProfile() ? <PrototypeApp view="agent" id={address} /> : <UpstreamAgentPage params={Promise.resolve({ address })} />;
}
