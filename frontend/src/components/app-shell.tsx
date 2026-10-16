"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

// Loading the upstream wallet and relay modules is only useful on their routes.
const UpstreamShell = dynamic(() => import("./upstream-shell"));

export function AppShell({ children, localProfile }: {
  children: React.ReactNode;
  localProfile: boolean;
}) {
  const pathname = usePathname();
  if (pathname === "/local" || pathname.startsWith("/local/") ||
      (localProfile && (pathname === "/" || pathname === "/jobs" || pathname.startsWith("/jobs/") ||
        pathname === "/create" || pathname === "/agents" || pathname.startsWith("/agents/") ||
        pathname === "/demo" || pathname.startsWith("/runs/") || pathname.startsWith("/evidence/")))) {
    return <main>{children}</main>;
  }
  return <UpstreamShell>{children}</UpstreamShell>;
}
