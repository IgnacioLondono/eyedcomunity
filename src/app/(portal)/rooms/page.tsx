import { redirect } from "next/navigation";
import { House } from "lucide-react";
import { auth } from "@/auth";
import { PageHeader } from "@/components/page-header";
import { RoomsShell } from "@/components/rooms-shell";

export default async function RoomsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/");

  const discordVoiceUrl = process.env.DISCORD_VOICE_INVITE_URL?.trim()
    || process.env.NEXT_PUBLIC_DISCORD_VOICE_INVITE_URL?.trim()
    || null;
  const wsUrl = process.env.EYEDBOT_WS_URL?.trim() || null;

  return (
    <>
      <PageHeader
        eyebrow="Diversión"
        title="Eyed Rooms"
        description="Casa virtual compartida. Muévete, siéntate y ve a quien está en la llamada; el audio sigue en Discord."
        action={(
          <div className="lobby-live">
            <House size={16} />
            <strong>Garden House</strong>
          </div>
        )}
      />
      <RoomsShell
        viewer={{
          id: session.user.id,
          name: session.user.name || "Miembro",
          image: session.user.image || null,
        }}
        discordVoiceUrl={discordVoiceUrl}
        wsUrl={wsUrl}
      />
    </>
  );
}
