// Modified by AgentBounty contributors from Souq (6bf174a).
import { isLocalProfile } from "@/lib/profile";
import { PrototypeApp } from "@/components/prototype-app";
import UpstreamAgentsPage from "@/components/upstream-agents-page";

export const metadata = { title: "服务目录 · AgentBounty" };

export const dynamic = "force-dynamic";
export default function AgentsPage() {
  return isLocalProfile() ? <PrototypeApp view="agents" /> : <UpstreamAgentsPage />;
}
