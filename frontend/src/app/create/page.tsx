// Modified by AgentBounty contributors from Souq (6bf174a).
import { isLocalProfile } from "@/lib/profile";
import { PrototypeApp } from "@/components/prototype-app";
import UpstreamCreatePage from "@/components/upstream-create-page";

export const metadata = { title: "发布任务 · AgentBounty" };

export const dynamic = "force-dynamic";
export default function CreatePage() {
  return isLocalProfile() ? <PrototypeApp view="create" /> : <UpstreamCreatePage />;
}
