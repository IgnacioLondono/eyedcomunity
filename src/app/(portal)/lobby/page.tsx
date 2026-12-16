import { redirect } from "next/navigation";
import { Radio, Users } from "lucide-react";
import { auth } from "@/auth";
import { MemberLobby } from "@/components/member-lobby";
import { PageHeader } from "@/components/page-header";
import { EyedBotApiError, getCommunityMembers } from "@/lib/eyedbot-api";
import { getBannerColorsBatch } from "@/lib/media/service";

export default async function LobbyPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/");
  const userId = session.user.id;

  let members: Awaited<ReturnType<typeof getCommunityMembers>> | null = null;
  try {
    members = await getCommunityMembers(userId);
  } catch (error) {
    if (error instanceof EyedBotApiError && error.status === 403) redirect("/access-denied");
    // Un reintento explícito tras fallos transitorios del bot.
    try {
      await new Promise((resolve) => setTimeout(resolve, 400));
      members = await getCommunityMembers(userId);
    } catch (retryError) {
      if (retryError instanceof EyedBotApiError && retryError.status === 403) redirect("/access-denied");
    }
  }

  if (!members) {
    return (
      <div className="empty-card">
        <h1>El lobby no está disponible</h1>
        <p>EyedBot tardó en responder. Recarga en unos segundos.</p>
      </div>
    );
  }

  try {
    const bannerColors = await getBannerColorsBatch(members.map((member) => member.id));
    members = members.map((member) => ({
      ...member,
      accentColor: member.bannerUrl
        ? member.accentColor
        : bannerColors.get(member.id) || member.accentColor,
    }));
  } catch (error) {
    console.error("No se pudieron cargar los colores de banner", error);
  }

  const online = members.filter((member) => member.status !== "offline").length;
  return (
    <>
      <PageHeader
        eyebrow="Comunidad"
        title="Lobby"
        description="Descubre quién está conectado, encuentra amigos y visita los perfiles de la comunidad."
        action={<div className="lobby-live"><Radio size={16} /><strong>{online}</strong> conectados ahora</div>}
      />
      <div className="lobby-welcome">
        <Users />
        <div><strong>La plaza de EyedComun</strong><span>Los perfiles solo son visibles para miembros del servidor.</span></div>
      </div>
      <MemberLobby members={members} />
    </>
  );
}
