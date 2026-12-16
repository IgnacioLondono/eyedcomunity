import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { createCommunityRoomsTicket } from "@/lib/eyedbot-api";
import { ROOM_ID } from "@/lib/rooms/map";

const bodySchema = z.object({
  roomId: z.string().min(1).max(64).default(ROOM_ID),
});

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload inválido" }, { status: 400 });
  }

  try {
    const ticket = await createCommunityRoomsTicket(session.user.id, parsed.data.roomId);
    return NextResponse.json(ticket, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo emitir ticket";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
