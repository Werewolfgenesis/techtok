import { InterviewHome } from "@/components/interview-home";
import { resolveViewer } from "@/lib/accounts";
import { authFlags } from "@/lib/auth-config";

export const dynamic = "force-dynamic";

export default async function InterviewPage({ searchParams }: PageProps<"/interview">) {
  const { checkout, auth } = await searchParams;
  const { account } = await resolveViewer();
  return (
    <InterviewHome
      signedIn={account !== null}
      checkout={checkout === "success" ? "success" : checkout === "cancel" ? "cancel" : null}
      authError={auth === "error"}
      {...authFlags()}
    />
  );
}
