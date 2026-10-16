import type { Metadata } from "next";
import { LocalWorkbench } from "@/components/local-workbench";
import { PrototypeNavigation } from "@/components/prototype-app";
import "./local.css";

export const metadata: Metadata = { title: "AgentBounty · 本地链上工作台" };

export default function LocalPage() {
  return <><PrototypeNavigation /><LocalWorkbench /></>;
}
