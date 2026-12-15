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
import type { CommunityVoiceState } from "@/lib/rooms/types";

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

declare global {
  // Cache corto para no martillar EyedBot y no perder peers si falla un poll.
  // eslint-disable-next-line no-var
  var eyedRoomsVoiceCache: Map<string, { value: CommunityVoiceState; expiresAt: number }> | undefined;
}

function voiceCache() {
  if (!global.eyedRoomsVoiceCache) global.eyedRoomsVoiceCache = new Map();
  return global.eyedRoomsVoiceCache;
}

async function loadVoice(userId: string, options?: { fresh?: boolean }): Promise<CommunityVoiceState | null> {
  const cached = voiceCache().get(userId);
  if (!options?.fresh && cached && cached.expiresAt > Date.now()) return cached.value;
  try {
    const value = await getCommunityVoice(userId);
    voiceCache().set(userId, { value, expiresAt: Date.now() + 800 });
    return value;
  } catch {
    return cached?.value || null;
  }
}

async function withVoice(userId: string, roomId: string, voice: CommunityVoiceState | null) {
  const webPeers = await listRoomPresence(roomId, userId);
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
  const voice = await loadVoice(session.user.id);
  return NextResponse.json(await withVoice(session.user.id, roomId, voice));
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

  // Heartbeat primero (no bloquear presencia web por Discord).
  let micOn = parsed.data.micOn;
  let speaking = parsed.data.speaking;

  await upsertRoomPresence(session.user.id, {
    ...parsed.data,
    micOn,
    speaking,
    displayName,
    avatarUrl,
  });

  const voice = await loadVoice(session.user.id, { fresh: true });
  if (voice?.self && !voice.self.micOn) {
    micOn = false;
    speaking = false;
    // Reescribe mute real de Discord para que los demás lo vean.
    await upsertRoomPresence(session.user.id, {
      ...parsed.data,
      micOn: false,
      speaking: false,
      displayName,
      avatarUrl,
    });
  }

  const payload = await withVoice(session.user.id, parsed.data.roomId, voice);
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
