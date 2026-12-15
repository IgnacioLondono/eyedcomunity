import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { getCommunityVoice } from "@/lib/eyedbot-api";
import { ROOM_ID } from "@/lib/rooms/map";
import { listRoomPresence } from "@/lib/rooms/presence-store";
import { mergeRoomPeersWithVoice } from "@/lib/rooms/voice-merge";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const voice = await getCommunityVoice(session.user.id).catch(() => null);
  const webPeers = await listRoomPresence(ROOM_ID, session.user.id);
  const merged = mergeRoomPeersWithVoice(webPeers, voice, session.user.id);

  const focusLive = Math.max(
    0,
    voice?.focusPeers?.length
      || (voice?.inVoice ? 1 : 0),
  );

  return NextResponse.json({
    roomId: ROOM_ID,
    peers: merged.peers,
    selfId: session.user.id,
    voice: {
      inVoice: Boolean(voice?.inVoice),
      self: merged.selfVoice,
      focusChannelId: voice?.focusChannelId || voice?.self?.channelId || null,
      focusChannelName: merged.focusChannelName || voice?.self?.channelName || null,
      liveCount: focusLive,
      channelCount: voice?.channels?.length || 0,
    },
  }, {
    headers: { "Cache-Control": "no-store" },
  });
}
