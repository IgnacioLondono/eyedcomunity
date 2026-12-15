import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { getCommunityVoice } from "@/lib/eyedbot-api";
import { ROOM_ID } from "@/lib/rooms/map";
import {
  leaveRoomPresence,
  listRoomPresence,
  upsertRoomPresence,
} from "@/lib/rooms/presence-store";
import { mergeRoomPeersWithVoice } from "@/lib/rooms/voice-merge";

const payloadSchema = z.object({
  roomId: z.string().min(1).max(64).default(ROOM_ID),
  x: z.number().finite().min(0).max(5000),
  y: z.number().finite().min(0).max(5000),
  facing: z.union([z.literal(1), z.literal(-1)]),
  sitting: z.boolean(),
  seatKey: z.string().max(64).nullable(),
  speaking: z.boolean(),
  micOn: z.boolean(),
  zoneId: z.string().max(32).nullable(),
  displayName: z.string().min(1).max(80),
  avatarUrl: z.string().max(512).nullable(),
});

async function withVoice(userId: string, roomId: string) {
  const webPeers = await listRoomPresence(roomId, userId);
  const voice = await getCommunityVoice(userId).catch(() => null);
  const merged = mergeRoomPeersWithVoice(webPeers, voice, userId);
  return {
    roomId,
    peers: merged.peers,
    selfId: userId,
    voice: {
      inVoice: Boolean(voice?.inVoice),
      self: merged.selfVoice,
      focusChannelId: voice?.focusChannelId || null,
      focusChannelName: merged.focusChannelName,
      liveCount: voice?.liveCount || 0,
      channelCount: voice?.channels?.length || 0,
    },
  };
}

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const roomId = new URL(request.url).searchParams.get("roomId") || ROOM_ID;
  return NextResponse.json(await withVoice(session.user.id, roomId));
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const parsed = payloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload inválido", details: parsed.error.flatten() }, { status: 400 });
  }

  const avatarUrl = parsed.data.avatarUrl
    || (typeof session.user.image === "string" ? session.user.image : null);
  const displayName = parsed.data.displayName
    || session.user.name
    || "Miembro";

  let micOn = parsed.data.micOn;
  let speaking = parsed.data.speaking;
  const voice = await getCommunityVoice(session.user.id).catch(() => null);
  if (voice?.self) {
    // Si Discord te tiene muteado, el anillo se apaga aunque el panel diga lo contrario.
    if (!voice.self.micOn) {
      micOn = false;
      speaking = false;
    }
  }

  await upsertRoomPresence(session.user.id, {
    ...parsed.data,
    micOn,
    speaking,
    displayName,
    avatarUrl,
  });

  const payload = await withVoice(session.user.id, parsed.data.roomId);
  return NextResponse.json({
    ok: true,
    ...payload,
    syncedMicOn: micOn,
  });
}

export async function DELETE(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const roomId = new URL(request.url).searchParams.get("roomId") || ROOM_ID;
  await leaveRoomPresence(session.user.id, roomId);
  return NextResponse.json({ ok: true });
}
