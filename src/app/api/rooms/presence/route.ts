import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { ROOM_ID } from "@/lib/rooms/map";
import {
  leaveRoomPresence,
  listRoomPresence,
  upsertRoomPresence,
} from "@/lib/rooms/presence-store";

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

/** Heartbeat liviano: solo MySQL, sin EyedBot/Discord. */
export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const roomId = new URL(request.url).searchParams.get("roomId") || ROOM_ID;
  const peers = await listRoomPresence(roomId, session.user.id);
  return NextResponse.json(
    { roomId, peers, selfId: session.user.id },
    { headers: { "Cache-Control": "no-store" } },
  );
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

  await upsertRoomPresence(session.user.id, {
    ...parsed.data,
    displayName,
    avatarUrl,
  });

  const peers = await listRoomPresence(parsed.data.roomId, session.user.id);
  return NextResponse.json({
    ok: true,
    roomId: parsed.data.roomId,
    peers,
    selfId: session.user.id,
  });
}

export async function DELETE(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const roomId = new URL(request.url).searchParams.get("roomId") || ROOM_ID;
  await leaveRoomPresence(session.user.id, roomId);
  return NextResponse.json({ ok: true });
}
