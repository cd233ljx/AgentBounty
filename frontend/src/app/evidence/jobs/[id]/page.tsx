import { PrototypeApp } from "@/components/prototype-app";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";
export default async function EvidencePage({ params }: { params: Promise<{ id: string }> }) {
  if (!process.env.APP_PROFILE?.startsWith("course-local-")) notFound();
  const { id } = await params;
  return <PrototypeApp view="evidence" id={id} />;
}
