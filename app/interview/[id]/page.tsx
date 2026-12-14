import { redirect } from "next/navigation";
import { InterviewChat } from "@/components/interview-chat";
import { resolveViewer } from "@/lib/accounts";

export const dynamic = "force-dynamic";

export default async function InterviewSessionPage({ params }: PageProps<"/interview/[id]">) {
  const { id } = await params;
  const { account } = await resolveViewer();
  if (!account) redirect("/interview");
  return <InterviewChat sessionId={id} />;
}
