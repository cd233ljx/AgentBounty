import { PrototypeApp } from "@/components/prototype-app";
import UpstreamCreatePage from "@/components/upstream-create-page";

export const metadata = { title: "发布任务 · AgentBounty" };

export const dynamic = "force-dynamic";
export default function CreatePage() {
  return process.env.APP_PROFILE?.startsWith("course-local-") ? <PrototypeApp view="create" /> : <UpstreamCreatePage />;
}
