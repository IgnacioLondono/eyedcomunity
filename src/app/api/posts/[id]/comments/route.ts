import { z } from "zod";
import { accessErrorResponse, assertSameOrigin, requireCommunityViewer } from "@/lib/community-auth";
import {
  CirclePermissionError,
  createPostComment,
  listPostComments,
} from "@/lib/circle-store";
import { enforceRateLimit, rateLimitResponse } from "@/lib/rate-limit";

const idSchema = z.string().uuid();
const bodySchema = z.object({
  content: z.string().trim().min(1).max(1000),
});

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { userId } = await requireCommunityViewer();
    const postId = idSchema.parse((await context.params).id);
    const comments = await listPostComments(userId, postId);
    return Response.json({ comments });
  } catch (error) {
    if (error instanceof z.ZodError) return Response.json({ error: "Publicación inválida" }, { status: 400 });
    if (error instanceof CirclePermissionError) return Response.json({ error: error.message }, { status: 403 });
    return accessErrorResponse(error);
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const { userId, session } = await requireCommunityViewer({ mutation: true });
    enforceRateLimit(`post-comment:${userId}`, 60, 10 * 60 * 1000);
    const postId = idSchema.parse((await context.params).id);
    const body = bodySchema.parse(await request.json());
    const comment = await createPostComment(userId, postId, body.content);
    return Response.json({
      comment: {
        ...comment,
        authorName: session.user?.name || comment.authorName,
      },
    });
  } catch (error) {
    const limited = rateLimitResponse(error);
    if (limited) return limited;
    if (error instanceof z.ZodError) return Response.json({ error: "Comentario inválido" }, { status: 400 });
    if (error instanceof CirclePermissionError) return Response.json({ error: error.message }, { status: 403 });
    return accessErrorResponse(error);
  }
}
