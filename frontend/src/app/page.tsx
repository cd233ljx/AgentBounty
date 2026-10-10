import { redirect } from "next/navigation";
import UpstreamHomePage from "@/components/upstream-home-page";

export const dynamic = "force-dynamic";

export default function HomePage() {
  if (process.env.APP_PROFILE === "course-local-scripted") redirect("/local");
  return <UpstreamHomePage />;
}
