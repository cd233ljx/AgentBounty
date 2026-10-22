import { PrototypeApp } from "@/components/prototype-app";
import UpstreamHomePage from "@/components/upstream-home-page";

export const dynamic = "force-dynamic";
export const metadata = { title: "任务 · AgentBounty" };

export default function HomePage() {
  if (process.env.APP_PROFILE?.startsWith("course-local-")) return <PrototypeApp view="home" />;
  return <UpstreamHomePage />;
}
