// Modified by AgentBounty contributors from Souq (6bf174a).
import { isLocalProfile } from "@/lib/profile";
import { PrototypeApp } from "@/components/prototype-app";
import UpstreamJobsPage from "@/components/upstream-jobs-page";

export const metadata = { title: "任务 · AgentBounty" };

export const dynamic = "force-dynamic";
export default function JobsPage() {
  return isLocalProfile() ? <PrototypeApp view="jobs" /> : <UpstreamJobsPage />;
}
