// Modified by AgentBounty contributors from Souq (6bf174a).
import { isLocalProfile } from "@/lib/profile";
import { PrototypeApp } from "@/components/prototype-app";
import UpstreamHomePage from "@/components/upstream-home-page";

export const dynamic = "force-dynamic";
export const metadata = { title: "任务 · AgentBounty" };

export default function HomePage() {
  if (isLocalProfile()) return <PrototypeApp view="home" />;
  return <UpstreamHomePage />;
}
