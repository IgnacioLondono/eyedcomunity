import { z } from "zod";
import { accessErrorResponse, assertSameOrigin, requireCommunityViewer } from "@/lib/community-auth";
import {
  CirclePermissionError,
  listPostReactions,
  togglePostReaction,
  type CircleReactionEmoji,
} from "@/lib/circle-store";
import { enforceRateLimit, rateLimitResponse } from "@/lib/rate-limit";

const idSchema = z.string().uuid();
const emojiSchema = z.enum(["like", "love", "fire"]);

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { userId } = await requireCommunityViewer();
    const postId = idSchema.parse((await context.params).id);
    const map = await listPostReactions(userId, [postId]);
    return Response.json({ reactions: map.get(postId) || [] });
  } catch (error) {
    if (error instanceof z.ZodError) return Response.json({ error: "Publicación inválida" }, { status: 400 });
    if (error instanceof CirclePermissionError) return Response.json({ error: error.message }, { status: 403 });
    return accessErrorResponse(error);
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireCommunityViewer({ mutation: true });
    enforceRateLimit(`post-react:${userId}`, 90, 10 * 60 * 1000);
    const postId = idSchema.parse((await context.params).id);
    const payload = z.object({ emoji: emojiSchema }).parse(await request.json());
    const result = await togglePostReaction(userId, postId, payload.emoji as CircleReactionEmoji);
    const map = await listPostReactions(userId, [postId]);
    return Response.json({ ...result, reactions: map.get(postId) || [] });
  } catch (error) {
    const limited = rateLimitResponse(error);
    if (limited) return limited;
    if (error instanceof z.ZodError) return Response.json({ error: "Reacción inválida" }, { status: 400 });
    if (error instanceof CirclePermissionError) return Response.json({ error: error.message }, { status: 403 });
    return accessErrorResponse(error);
  }
}
