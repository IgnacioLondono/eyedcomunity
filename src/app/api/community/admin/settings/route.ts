import { z } from "zod";
import { bffMutation } from "@/lib/community-bff";
import { updateCommunitySettings } from "@/lib/eyedbot-api";

const featureKey = z.enum([
  "activity", "achievements", "wrapped", "server", "lobby",
  "ranking", "circle", "plans", "party", "rooms", "challenges", "shop",
]);

const patchSchema = z.object({
  maintenance: z.boolean().optional(),
  achievementNotifications: z.boolean().optional(),
  wrappedSeasonMode: z.enum(["auto", "open", "closed"]).optional(),
  features: z.partialRecord(featureKey, z.boolean()).optional(),
}).refine(
  (value) => value.maintenance !== undefined
    || value.achievementNotifications !== undefined
    || value.wrappedSeasonMode !== undefined
    || value.features !== undefined,
  "No hay cambios",
);

export async function PATCH(request: Request) {
  return bffMutation(request, patchSchema, (userId, input) => (
    updateCommunitySettings(userId, input)
  ));
}
