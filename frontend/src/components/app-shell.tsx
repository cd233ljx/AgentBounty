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
      (localProfile && pathname === "/")) {
    return <main>{children}</main>;
  }
  return <UpstreamShell>{children}</UpstreamShell>;
}
