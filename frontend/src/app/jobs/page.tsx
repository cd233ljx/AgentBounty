import { PrototypeApp } from "@/components/prototype-app";
import UpstreamJobsPage from "@/components/upstream-jobs-page";

export const metadata = { title: "任务 · AgentBounty" };

export const dynamic = "force-dynamic";
export default function JobsPage() {
  return process.env.APP_PROFILE?.startsWith("course-local-") ? <PrototypeApp view="jobs" /> : <UpstreamJobsPage />;
}
