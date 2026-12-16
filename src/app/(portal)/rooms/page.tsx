import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { RoomsShell } from "@/components/rooms-shell";

export default async function RoomsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/");

  const discordVoiceUrl = process.env.DISCORD_VOICE_INVITE_URL?.trim()
    || process.env.NEXT_PUBLIC_DISCORD_VOICE_INVITE_URL?.trim()
    || null;
  // WS público para el navegador; la API de voz/mute va al contenedor EyedBot (server-side).
  const wsUrl = process.env.EYEDBOT_WS_URL?.trim() || null;

  return (
    <div className="rooms-page">
      <RoomsShell
        viewer={{
          id: session.user.id,
          name: session.user.name || "Miembro",
          image: session.user.image || null,
        }}
        discordVoiceUrl={discordVoiceUrl}
        wsUrl={wsUrl}
      />
    </div>
  );
}
