// Modified by AgentBounty contributors from Souq (6bf174a).
import { isLocalProfile } from "@/lib/profile";

const SKILL_URL = "https://raw.githubusercontent.com/s0nderlabs/souq/main/.agents/skills/souq/SKILL.md";

// This upstream reference is fetched only when explicitly requested, never at build time.
export const dynamic = "force-dynamic";

export async function GET() {
  if (isLocalProfile()) return new Response(null, { status: 404 });
  const res = await fetch(SKILL_URL, { next: { revalidate: 300 } }); // cache 5 min
  const text = await res.text();

  return new Response(text, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
