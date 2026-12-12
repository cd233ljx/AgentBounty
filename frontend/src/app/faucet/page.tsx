// Modified by AgentBounty contributors from Souq (6bf174a).
import { notFound } from "next/navigation";
import Page from "@/components/upstream-faucet-page";
import { isLocalProfile } from "@/lib/profile";

export const dynamic = "force-dynamic";

export default function UpstreamRoute() {
  if (isLocalProfile()) notFound();
  return <Page />;
}
