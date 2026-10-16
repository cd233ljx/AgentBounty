import { redirect } from "next/navigation";
import UpstreamHomePage from "@/components/upstream-home-page";

export const dynamic = "force-dynamic";

export default function HomePage() {
  if (process.env.APP_PROFILE?.startsWith("course-local-")) redirect("/jobs");
  return <UpstreamHomePage />;
}
