"use client";

import { Providers } from "@/providers";
import { Nav } from "@/components/nav";

export default function UpstreamShell({ children }: { children: React.ReactNode }) {
  return <Providers><Nav /><main>{children}</main></Providers>;
}
