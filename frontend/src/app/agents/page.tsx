import { PrototypeApp } from "@/components/prototype-app";
import UpstreamAgentsPage from "@/components/upstream-agents-page";

export const metadata = { title: "服务目录 · AgentBounty" };

export const dynamic = "force-dynamic";
export default function AgentsPage() {
  return process.env.APP_PROFILE?.startsWith("course-local-") ? <PrototypeApp view="agents" /> : <UpstreamAgentsPage />;
}
