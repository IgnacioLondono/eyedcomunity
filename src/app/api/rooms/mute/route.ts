import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { EyedBotApiError, setCommunityVoiceMute } from "@/lib/eyedbot-api";

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const body = await request.json().catch(() => null) as { muted?: unknown } | null;
  const muted = Boolean(body?.muted);

  try {
    const result = await setCommunityVoiceMute(session.user.id, muted);
    return NextResponse.json({
      ok: true,
      muted: result.muted,
      serverMuted: result.serverMuted ?? muted,
      selfMuted: result.selfMuted ?? false,
      channelId: result.channelId ?? null,
    }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof EyedBotApiError) {
      const status = error.status === 403 || error.status === 409 ? error.status
        : error.status >= 400 && error.status < 600 ? error.status
          : 502;
      return NextResponse.json({
        error: error.message || "No se pudo silenciar en Discord",
        code: error.code,
        muted,
      }, { status });
    }
    const message = error instanceof Error ? error.message : "No se pudo silenciar en Discord";
    return NextResponse.json({ error: message, muted }, { status: 502 });
  }
}
