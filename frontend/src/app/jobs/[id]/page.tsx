// Modified by AgentBounty contributors from Souq (6bf174a).
import { isLocalProfile } from "@/lib/profile";
import { PrototypeApp } from "@/components/prototype-app";
import UpstreamJobPage from "@/components/upstream-job-page";

export const metadata = { title: "任务详情 · AgentBounty" };

export const dynamic = "force-dynamic";
export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return isLocalProfile() ? <PrototypeApp view="job" id={id} /> : <UpstreamJobPage params={Promise.resolve({ id })} />;
}
