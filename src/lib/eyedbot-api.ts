import "server-only";

import { createHash, createHmac, randomBytes } from "node:crypto";
import { z } from "zod";
import type {
  ChallengeClaim,
  CommunityAchievements,
  CommunityActivity,
  CommunityChallenges,
  CommunityMemberProfile,
  CommunityParty,
  CommunityProfile,
  CommunityRanking,
  CommunityServer,
  CommunityShopCatalog,
  CommunityShopPurchase,
  CommunityWrapped,
  PartyAction,
  PartyStatus,
  PlanStatus,
  RankingMetric,
  RankingPeriod,
} from "./types";

const snowflake = z.string().regex(/^\d{10,25}$/);
const iso = z.string().datetime();
const nullableIso = iso.nullable();
const nonNegative = z.number().int().nonnegative();
const nullableHttpUrl = z.preprocess(
  (value) => (value === "" || value === undefined ? null : value),
  z.string().url().nullable(),
);
const requestMetadata = { requestId: z.string().min(1) };
const trackingMetadata = {
  trackingStartedAt: nullableIso,
  timezone: z.string().min(1),
  dataFrom: z.string().date().nullable(),
  dataTo: z.string().date().nullable(),
};
const userSchema = z.object({
  id: snowflake,
  username: z.string(),
  displayName: z.string(),
  avatarUrl: nullableHttpUrl,
  joinedAt: nullableIso,
});
const activityDaySchema = z.object({
  date: z.string().date(),
  messages: nonNegative,
  voiceSeconds: nonNegative,
  voiceMinutes: nonNegative,
  xpEarned: nonNegative,
});
const profileSchema = z.object({
  user: userSchema.extend({
    bannerUrl: nullableHttpUrl,
    accentColor: z.string().nullable(),
  }),
  stats: z.object({
    xp: nonNegative, level: nonNegative, messages: nonNegative, voiceMinutes: nonNegative,
    rank: z.number().int().positive().nullable(), memberCount: nonNegative,
  }),
  gacha: z.object({
    coins: nonNegative, collectionSize: nonNegative, pulls: nonNegative, bestRarity: z.string().nullable(),
  }),
  activity: z.array(z.object({
    date: z.string().date(), messages: nonNegative, voiceMinutes: nonNegative, xpEarned: nonNegative,
    voiceSeconds: nonNegative.optional(),
  })),
});
const memberSummarySchema = userSchema.extend({
  bannerUrl: nullableHttpUrl,
  accentColor: z.string().nullable(),
  status: z.enum(["online", "idle", "dnd", "offline"]),
  activity: z.string().nullable(),
  level: nonNegative,
  xp: nonNegative,
  rank: z.number().int().positive().nullable(),
  messages: nonNegative,
  voiceMinutes: nonNegative,
});
const serverSchema = z.object({
  guild: z.object({
    id: snowflake, name: z.string(), iconUrl: nullableHttpUrl,
    memberCount: nonNegative, onlineCount: nonNegative,
  }),
  totals: z.object({ messages: nonNegative, voiceMinutes: nonNegative, joins: nonNegative, leaves: nonNegative }),
  trackingStartedAt: nullableIso,
  daily: z.array(z.object({
    date: z.string().date(), messages: nonNegative, voiceMinutes: nonNegative, joins: nonNegative, leaves: nonNegative,
  })),
  leaderboard: z.array(z.object({
    userId: snowflake, displayName: z.string(), avatarUrl: nullableHttpUrl,
    xp: nonNegative, level: nonNegative, messages: nonNegative, voiceMinutes: nonNegative,
  })),
});
const activitySchema = z.object({
  user: userSchema, ...trackingMetadata, ...requestMetadata,
  activeVoice: z.object({
    userId: snowflake, startedAt: iso, checkpointAt: iso, uncheckpointedSeconds: nonNegative,
  }).nullable(),
  series: z.array(activityDaySchema),
});
const rankingSchema = z.object({
  metric: z.enum(["xp", "messages", "voice"]),
  period: z.enum(["all", "week", "month", "year"]),
  ...trackingMetadata,
  requesterPosition: z.number().int().positive().nullable(),
  items: z.array(z.object({
    position: z.number().int().positive(),
    user: userSchema,
    value: nonNegative,
    voiceSeconds: nonNegative.optional(),
  })),
  nextCursor: z.string().nullable(),
  ...requestMetadata,
});
const definitionSchema = z.object({
  title: z.string(), description: z.string(), metric: z.string(), target: nonNegative,
});
const rewardSchema = z.object({
  xp: nonNegative.optional(),
  eyedCoins: nonNegative.optional(),
}).transform((value) => {
  const eyedCoins = value.eyedCoins || 0;
  const xp = value.xp && value.xp > 0 ? value.xp : eyedCoins;
  return { xp, eyedCoins };
});
const challengesSchema = z.object({
  userId: snowflake,
  period: z.object({ key: z.string(), startsOn: z.string().date(), endsOn: z.string().date(), timezone: z.string() }),
  items: z.array(z.object({
    id: z.string(), definition: definitionSchema, progress: nonNegative, completed: z.boolean(),
    reward: rewardSchema, claimed: z.boolean(), claimedAt: nullableIso,
  })),
  ...requestMetadata,
});
const achievementsSchema = z.object({
  userId: snowflake,
  items: z.array(z.object({
    id: z.string(), definition: definitionSchema, progress: nonNegative, unlocked: z.boolean(),
    unlockedAt: nullableIso, reward: rewardSchema,
  })),
  ...requestMetadata,
});
const planSchema = z.object({
  id: z.string().uuid(), title: z.string(), description: z.string(), location: z.string(),
  startsAt: iso, endsAt: nullableIso, status: z.enum(["upcoming", "active", "completed", "cancelled"]),
  visibility: z.enum(["guild", "private"]), ownerId: snowflake, capacity: nonNegative,
  attendeeCount: nonNegative, isAttendee: z.boolean(), canManage: z.boolean(), version: z.number().int().positive(),
  invitationStatus: z.enum(["pending", "accepted", "rejected"]).nullable(),
  createdAt: iso, updatedAt: iso,
});
const partySchema: z.ZodType<CommunityParty> = z.object({
  id: z.string().uuid(), title: z.string(), gameType: z.enum(["trivia", "dice"]),
  status: z.enum(["waiting", "active", "completed", "cancelled"]), ownerId: snowflake,
  capacity: nonNegative, participantCount: nonNegative, turnUserId: snowflake.nullable(),
  version: z.number().int().positive(),
  state: z.union([
    z.object({
      questionId: z.string().optional(), prompt: z.string().optional(), choices: z.array(z.string()).optional(),
      answeredUserIds: z.array(snowflake).optional(), winners: z.array(snowflake).optional(),
    }),
    z.object({ rolls: z.record(snowflake, nonNegative).optional(), winners: z.array(snowflake).optional() }),
  ]),
  participants: z.array(z.object({ userId: snowflake, joinedAt: iso })),
  isParticipant: z.boolean(), createdAt: iso, updatedAt: iso, completedAt: nullableIso,
});
const wrappedStorySchema = z.object({
  mode: z.enum(["combined", "personal"]).optional(),
  messages: z.object({
    value: nonNegative,
    serverValue: nonNegative.optional(),
    sharePct: z.number().nullable().optional(),
    perActiveDay: nonNegative,
    favoriteDay: z.string().date().nullable(),
    copy: z.string(),
  }),
  voice: z.object({
    hours: z.number().nonnegative(),
    seconds: nonNegative,
    serverHours: z.number().nonnegative().optional(),
    serverSeconds: nonNegative.optional(),
    sharePct: z.number().nullable().optional(),
    copy: z.string(),
  }),
  featuredMembers: z.array(z.object({
    userId: snowflake,
    displayName: z.string(),
    username: z.string(),
    avatarUrl: nullableHttpUrl,
    xpEarned: nonNegative,
    rank: z.number().int().positive(),
  })),
  games: z.array(z.object({
    key: z.string(),
    name: z.string(),
    icon: z.string().nullable(),
    members: nonNegative,
    sessions: nonNegative,
    mine: z.boolean().optional(),
    source: z.string().optional(),
  })),
  gamesCopy: z.string().optional(),
  favoriteGame: z.string().nullable(),
  growth: z.object({
    memberCount: nonNegative,
    activeMembers: nonNegative,
    totalMessages: nonNegative,
    totalVoiceHours: z.number().nonnegative(),
    peakMonth: z.number().int().min(1).max(12).nullable(),
    monthly: z.array(z.object({
      month: z.number().int().min(1).max(12),
      messages: nonNegative,
      voiceSeconds: nonNegative,
      activeMembers: nonNegative,
    })),
    yourActiveDays: nonNegative.optional(),
    yourXpEarned: nonNegative.optional(),
    yourRank: z.number().int().positive().nullable().optional(),
    copy: z.string(),
  }),
  achievements: z.array(z.object({
    id: z.string(),
    title: z.string(),
    description: z.string(),
    rewardXp: nonNegative.optional(),
    unlockedAt: nullableIso,
  })),
  achievementsCopy: z.string(),
  summary: z.object({
    yourMessages: nonNegative,
    serverMessages: nonNegative,
    yourVoiceHours: z.number().nonnegative(),
    serverVoiceHours: z.number().nonnegative(),
    favoriteGame: z.string().nullable(),
    yourRank: z.number().int().positive().nullable(),
    yourLevel: nonNegative,
    activeMembers: nonNegative,
  }).optional(),
  closing: z.string(),
});
const wrappedSchema = z.object({
  year: z.number().int().min(2020), ...trackingMetadata, generatedAt: iso, finalized: z.boolean(),
  schemaVersion: z.number().int().positive(), user: userSchema,
  guild: z.object({
    id: snowflake,
    name: z.string(),
    iconUrl: nullableHttpUrl,
  }).optional(),
  stats: z.object({
    messages: nonNegative, voiceSeconds: nonNegative, voiceMinutes: nonNegative, xpEarned: nonNegative,
    activeDays: nonNegative, favoriteDay: z.string().date().nullable(),
    monthly: z.array(z.object({
      month: z.number().int().min(1).max(12), messages: nonNegative, voiceSeconds: nonNegative,
      voiceMinutes: nonNegative, xpEarned: nonNegative,
    })),
    rank: z.number().int().positive().nullable(),
  }),
  lifetime: z.object({
    messages: nonNegative,
    voiceMinutes: nonNegative,
    xp: nonNegative,
    level: nonNegative,
    updatedAt: nullableIso,
  }),
  highlights: z.array(z.string()),
  story: wrappedStorySchema.optional(),
  season: z.object({
    mode: z.enum(["auto", "open", "closed"]),
    open: z.boolean(),
    year: z.number().int().min(2020),
    opensOn: z.string(),
    autoOpen: z.boolean(),
  }).optional(),
  ...requestMetadata,
});
const featureKeyList = [
  "activity", "achievements", "wrapped", "server", "lobby",
  "ranking", "circle", "plans", "party", "rooms", "challenges", "shop",
] as const;
const featureKeySchema = z.enum(featureKeyList);
const communitySettingsSchema = z.object({
  maintenance: z.boolean(),
  achievementNotifications: z.boolean(),
  wrappedSeasonMode: z.enum(["auto", "open", "closed"]).catch("auto"),
  features: z.record(featureKeySchema, z.boolean()).transform((features) => (
    Object.fromEntries(featureKeyList.map((key) => [key, features[key] !== false])) as Record<(typeof featureKeyList)[number], boolean>
  )),
  updatedAt: nullableIso,
  updatedBy: snowflake.nullable(),
});
const settingsResponseSchema = z.object({
  settings: communitySettingsSchema,
  isAdmin: z.boolean(),
  ...requestMetadata,
});
const settingsCache = new Map<string, { value: z.infer<typeof settingsResponseSchema>; expiresAt: number }>();
const wrappedCache = new Map<string, { value: CommunityWrapped; expiresAt: number }>();
const getResponseCache = new Map<string, { value: unknown; expiresAt: number }>();
const WRAPPED_CACHE_TTL_MS = 120_000;
const SETTINGS_CACHE_TTL_MS = 90_000;
const GET_CACHE_TTL_MS = 60_000;

function readGetCache<T>(key: string): T | null {
  const hit = getResponseCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    getResponseCache.delete(key);
    return null;
  }
  return hit.value as T;
}

function writeGetCache(key: string, value: unknown, ttlMs = GET_CACHE_TTL_MS) {
  getResponseCache.set(key, { value, expiresAt: Date.now() + ttlMs });
  if (getResponseCache.size > 256) {
    const oldest = getResponseCache.keys().next().value;
    if (oldest) getResponseCache.delete(oldest);
  }
}
const shopProductSchema = z.object({
  id: z.string().uuid(),
  type: z.enum(["character", "role", "item"]),
  name: z.string().min(1),
  description: z.string(),
  imageUrl: nullableHttpUrl,
  category: z.string().min(1).max(64),
  priceCoins: nonNegative,
  stock: nonNegative.nullable(),
  remainingStock: nonNegative.nullable(),
  soldCount: nonNegative,
  perUserLimit: nonNegative.nullable(),
  purchasedQuantity: nonNegative,
  ownedQuantity: nonNegative,
  active: z.boolean(),
  sortOrder: nonNegative,
  rarity: z.string().nullable().optional().default(null),
  source: z.enum(["gacha", "community"]).optional().default("community"),
  sourceId: z.string().nullable().optional().default(null),
  hasCatalogImage: z.boolean().optional().default(false),
});
const shopCatalogSchema = z.object({
  products: z.array(shopProductSchema),
  categories: z.array(z.string().min(1)).default([]),
  rarities: z.array(z.string().min(1)).optional().default([]),
  balance: nonNegative,
  ...requestMetadata,
});
const shopPurchaseSchema = z.object({
  purchaseId: z.string().uuid(),
  productId: z.string().uuid(),
  quantity: z.number().int().positive(),
  spentCoins: nonNegative,
  balance: nonNegative,
  status: z.literal("completed"),
  idempotent: z.boolean(),
  ...requestMetadata,
});

export class EyedBotApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code = "EYEDBOT_REQUEST_FAILED",
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = "EyedBotApiError";
  }
}

type RequestOptions<T> = {
  userId: string;
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  schema: z.ZodType<T>;
  headers?: HeadersInit;
  timeoutMs?: number;
};

export function canonicalCommunityRequest(input: {
  method: string; path: string; body?: string; userId: string; timestamp: string; nonce: string;
}) {
  const path = input.path.split("?")[0] || "/";
  const bodyHash = createHash("sha256").update(input.body ?? "", "utf8").digest("hex");
  return [
    input.method.toUpperCase(), path, bodyHash, snowflake.parse(input.userId),
    input.timestamp.trim(), input.nonce.trim(),
  ].join("\n");
}

export function buildCommunitySignedHeaders(input: {
  method: string; path: string; body?: string; userId: string; timestamp?: string; nonce?: string;
}) {
  const secret = process.env.COMMUNITY_SIGNING_SECRET?.trim();
  const apiKey = process.env.COMMUNITY_API_KEY?.trim();
  if (!secret || !apiKey) throw new EyedBotApiError("La API comunitaria no está configurada", 503, "SERVICE_NOT_CONFIGURED");
  const timestamp = input.timestamp ?? String(Date.now());
  const nonce = input.nonce ?? randomBytes(24).toString("base64url");
  const canonical = canonicalCommunityRequest({ ...input, timestamp, nonce });
  const signature = createHmac("sha256", secret).update(canonical).digest("hex");
  return {
    Authorization: `Bearer ${apiKey}`,
    "X-Community-User-Id": snowflake.parse(input.userId),
    "X-Community-Timestamp": timestamp,
    "X-Community-Nonce": nonce,
    "X-Community-Signature": signature,
  };
}

export function getEyedBotUrl(path: string) {
  const baseUrl = process.env.EYEDBOT_API_URL?.replace(/\/+$/, "");
  if (!baseUrl) throw new EyedBotApiError("La API comunitaria no está configurada", 503, "SERVICE_NOT_CONFIGURED");
  if (!path.startsWith("/")) throw new TypeError("La ruta de EyedBot debe ser absoluta");
  return `${baseUrl}${path}`;
}

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableEyedBotError(error: unknown) {
  if (!(error instanceof EyedBotApiError)) return false;
  return error.status === 502 || error.status === 503 || error.status === 504 || error.code === "EYEDBOT_UNAVAILABLE";
}

export async function eyedBotRequest<T>(path: string, options: RequestOptions<T>): Promise<T> {
  const method = options.method ?? "GET";
  const body = options.body === undefined ? "" : JSON.stringify(options.body);
  const cacheKey = method === "GET" ? `${options.userId}:${path}` : "";
  if (cacheKey) {
    const cached = readGetCache<T>(cacheKey);
    if (cached) return cached;
  }

  const attempts = method === "GET" ? 3 : 1;
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const signed = buildCommunitySignedHeaders({ method, path, body, userId: options.userId });
      const response = await fetch(getEyedBotUrl(path), {
        method,
        headers: {
          ...signed,
          Accept: "application/json",
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...options.headers,
        },
        body: body || undefined,
        cache: "no-store",
        signal: AbortSignal.timeout(options.timeoutMs ?? 12_000),
      }).catch((error) => {
        throw new EyedBotApiError(
          error instanceof Error ? error.message : "EyedBot no está disponible",
          503,
          "EYEDBOT_UNAVAILABLE",
        );
      });

      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        const parsed = z.object({
          error: z.union([z.string(), z.object({ code: z.string(), message: z.string() })]).optional(),
          requestId: z.string().optional(),
        }).safeParse(payload);
        const error = parsed.success ? parsed.data.error : undefined;
        throw new EyedBotApiError(
          typeof error === "string" ? error : error?.message || "No se pudo consultar EyedBot",
          response.status,
          typeof error === "object" ? error.code : "EYEDBOT_REQUEST_FAILED",
          parsed.success ? parsed.data.requestId : undefined,
        );
      }
      const parsed = options.schema.safeParse(payload);
      if (!parsed.success) {
        console.error("Contrato inválido de EyedBot", { path, issues: parsed.error.issues });
        throw new EyedBotApiError("EyedBot devolvió una respuesta incompatible", 502, "INVALID_UPSTREAM_RESPONSE");
      }
      if (cacheKey) writeGetCache(cacheKey, parsed.data);
      return parsed.data;
    } catch (error) {
      lastError = error;
      if (attempt >= attempts || !isRetryableEyedBotError(error)) break;
      await sleep(250 * attempt);
    }
  }
  throw lastError;
}

function userPath(userId: string) {
  return encodeURIComponent(snowflake.parse(userId));
}

export function getCommunityProfile(userId: string) {
  return eyedBotRequest<CommunityProfile>(`/api/community/profile/${userPath(userId)}`, { userId, schema: profileSchema });
}

export function getCommunityShop(userId: string) {
  return eyedBotRequest<CommunityShopCatalog>("/api/community/shop", {
    userId,
    schema: shopCatalogSchema,
    timeoutMs: 20_000,
  });
}

export function purchaseCommunityShopProduct(
  userId: string,
  input: { productId: string; quantity: number; idempotencyKey: string },
) {
  return eyedBotRequest<CommunityShopPurchase>("/api/community/shop/purchases", {
    userId,
    method: "POST",
    body: input,
    schema: shopPurchaseSchema,
  });
}

export async function getCommunitySettings(userId: string) {
  const cached = settingsCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const value = await eyedBotRequest("/api/community/settings", {
    userId,
    schema: settingsResponseSchema,
  });
  settingsCache.set(userId, { value, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS });
  return value;
}

export async function updateCommunitySettings(
  userId: string,
  patch: {
    maintenance?: boolean;
    achievementNotifications?: boolean;
    wrappedSeasonMode?: "auto" | "open" | "closed";
    features?: Partial<Record<z.infer<typeof featureKeySchema>, boolean>>;
  },
) {
  const value = await eyedBotRequest("/api/community/admin/settings", {
    userId,
    method: "PATCH",
    body: patch,
    schema: z.object({ settings: communitySettingsSchema, ...requestMetadata }),
  });
  settingsCache.clear();
  getResponseCache.clear();
  return value;
}

export function getCommunityServer(userId: string) {
  return eyedBotRequest<CommunityServer>("/api/community/server", { userId, schema: serverSchema });
}

export async function getCommunityWrapped(userId: string, year: number) {
  const safeYear = Math.max(2020, Math.min(new Date().getUTCFullYear(), Math.trunc(year)));
  const cacheKey = `${userId}:${safeYear}`;
  const cached = wrappedCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const value = await eyedBotRequest<CommunityWrapped>(
    `/api/community/wrapped/${userPath(userId)}/${safeYear}`,
    { userId, schema: wrappedSchema },
  );
  wrappedCache.set(cacheKey, { value, expiresAt: Date.now() + WRAPPED_CACHE_TTL_MS });
  if (wrappedCache.size > 64) {
    const oldest = wrappedCache.keys().next().value;
    if (oldest) wrappedCache.delete(oldest);
  }
  return value;
}

const communityVoiceMemberSchema = z.object({
  userId: snowflake,
  displayName: z.string(),
  username: z.string(),
  avatarUrl: nullableHttpUrl,
  channelId: snowflake,
  channelName: z.string(),
  muted: z.boolean(),
  selfMuted: z.boolean().optional(),
  serverMuted: z.boolean().optional(),
  deafened: z.boolean(),
  streaming: z.boolean(),
  video: z.boolean(),
  micOn: z.boolean(),
});

const communityVoiceSchema = z.object({
  self: communityVoiceMemberSchema.nullable(),
  inVoice: z.boolean(),
  focusChannelId: snowflake.nullable(),
  channels: z.array(z.object({
    id: snowflake,
    name: z.string(),
    userCount: nonNegative,
    members: z.array(communityVoiceMemberSchema),
  })),
  peers: z.array(communityVoiceMemberSchema),
  focusPeers: z.array(communityVoiceMemberSchema),
  liveCount: nonNegative,
});

export function getCommunityVoice(viewerId: string) {
  return eyedBotRequest(
    "/api/community/voice",
    { userId: viewerId, schema: communityVoiceSchema, timeoutMs: 8_000 },
  );
}

export function setCommunityVoiceMute(viewerId: string, muted: boolean) {
  return eyedBotRequest(
    "/api/community/voice/mute",
    {
      userId: viewerId,
      method: "POST",
      body: { muted },
      schema: z.object({
        ok: z.boolean(),
        muted: z.boolean(),
        serverMuted: z.boolean().optional(),
        selfMuted: z.boolean().optional(),
        channelId: snowflake.nullable().optional(),
        requestId: z.string().optional(),
      }),
      timeoutMs: 10_000,
    },
  );
}

export function createCommunityRoomsTicket(userId: string, roomId = "garden-house") {
  return eyedBotRequest(
    "/api/community/rooms/ticket",
    {
      userId,
      method: "POST",
      body: { roomId },
      schema: z.object({
        ticket: z.string().min(20),
        expiresAt: iso,
        path: z.string().min(1),
        requestId: z.string().optional(),
      }),
      timeoutMs: 8_000,
    },
  );
}

export function getCommunityMembers(viewerId: string) {
  return eyedBotRequest(
    "/api/community/members",
    { userId: viewerId, schema: z.object({ members: z.array(memberSummarySchema) }), timeoutMs: 30_000 },
  ).then((result) => result.members);
}

export function getCommunityDirectory(viewerId: string) {
  return eyedBotRequest(
    "/api/community/members?directory=1",
    { userId: viewerId, schema: z.object({ members: z.array(memberSummarySchema) }), timeoutMs: 20_000 },
  ).then((result) => result.members);
}

export function getCommunityMember(viewerId: string, memberId: string) {
  return eyedBotRequest<CommunityMemberProfile>(`/api/community/member/${userPath(memberId)}`, {
    userId: viewerId,
    schema: z.object({
      user: memberSummarySchema.omit({ activity: true }),
      badges: z.array(z.string()),
    }),
  });
}

export function getCommunityActivity(userId: string, days = 168) {
  const safeDays = Math.max(1, Math.min(366, Math.trunc(days)));
  return eyedBotRequest<CommunityActivity>(`/api/community/activity/${userPath(userId)}?days=${safeDays}`, {
    userId, schema: activitySchema,
  });
}

export function getCommunityRanking(userId: string, filters: {
  metric?: RankingMetric; period?: RankingPeriod; limit?: number; cursor?: string;
} = {}) {
  const query = new URLSearchParams({
    metric: filters.metric ?? "xp",
    period: filters.period ?? "all",
    limit: String(Math.max(1, Math.min(50, filters.limit ?? 25))),
  });
  if (filters.cursor) query.set("cursor", filters.cursor);
  return eyedBotRequest<CommunityRanking>(`/api/community/ranking?${query}`, { userId, schema: rankingSchema });
}

export function getCommunityChallenges(userId: string) {
  return eyedBotRequest<CommunityChallenges>(`/api/community/challenges/${userPath(userId)}`, {
    userId, schema: challengesSchema,
  });
}

export function claimCommunityChallenge(userId: string, challengeId: string) {
  return eyedBotRequest<ChallengeClaim>(
    `/api/community/challenges/${encodeURIComponent(z.string().regex(/^[a-z0-9_-]{1,64}$/i).parse(challengeId))}/claim`,
    {
      userId, method: "POST", body: { userId },
      schema: z.object({
        claimed: z.literal(true),
        challengeId: z.string(),
        reward: rewardSchema,
        level: z.object({ xp: nonNegative, level: nonNegative }).nullable().optional(),
        balance: nonNegative.optional(),
        ...requestMetadata,
      }),
    },
  );
}

export function getCommunityAchievements(userId: string) {
  return eyedBotRequest<CommunityAchievements>(`/api/community/achievements/${userPath(userId)}`, {
    userId, schema: achievementsSchema,
  });
}

export function listCommunityPlans(userId: string, status?: PlanStatus[]) {
  const path = status?.length ? `/api/community/plans?status=${encodeURIComponent(status.join(","))}` : "/api/community/plans";
  return eyedBotRequest(path, {
    userId, schema: z.object({ plans: z.array(planSchema), ...requestMetadata }),
  });
}

export function createCommunityPlan(userId: string, input: unknown) {
  return eyedBotRequest(`/api/community/plans`, {
    userId, method: "POST", body: input, schema: z.object({ plan: planSchema, ...requestMetadata }),
  });
}

export function mutateCommunityPlan(userId: string, id: string, action: "join" | "leave" | "status", status?: PlanStatus) {
  const uuid = z.string().uuid().parse(id);
  const path = action === "status" ? `/api/community/plans/${uuid}/status` : `/api/community/plans/${uuid}/join`;
  if (action === "leave") {
    return eyedBotRequest(path, {
      userId, method: "DELETE",
      schema: z.object({ joined: z.literal(false), idempotent: z.boolean(), ...requestMetadata }),
    });
  }
  if (action === "status") {
    return eyedBotRequest(path, {
      userId, method: "PATCH", body: { status },
      schema: z.object({ plan: planSchema, ...requestMetadata }),
    });
  }
  return eyedBotRequest(path, {
    userId, method: "POST",
    schema: z.object({ joined: z.literal(true), idempotent: z.boolean(), plan: planSchema, ...requestMetadata }),
  });
}

export function inviteCommunityPlan(userId: string, id: string, inviteeId: string) {
  return eyedBotRequest(`/api/community/plans/${z.string().uuid().parse(id)}/invitations`, {
    userId,
    method: "POST",
    body: { userId: snowflake.parse(inviteeId) },
    schema: z.object({
      invitation: z.object({
        planId: z.string().uuid(), inviteeId: snowflake, status: z.literal("pending"), updatedAt: iso,
      }),
      ...requestMetadata,
    }),
  });
}

export function respondCommunityPlanInvitation(userId: string, id: string, decision: "accept" | "reject") {
  return eyedBotRequest(`/api/community/plans/${z.string().uuid().parse(id)}/invitations/${decision}`, {
    userId,
    method: "POST",
    schema: z.object({
      invitation: z.object({
        planId: z.string().uuid(),
        status: z.enum(["accepted", "rejected"]),
        idempotent: z.boolean(),
      }),
      ...requestMetadata,
    }),
  });
}

export function listCommunityParties(userId: string, status?: PartyStatus) {
  const path = status ? `/api/community/parties?status=${status}` : "/api/community/parties";
  return eyedBotRequest(path, { userId, schema: z.object({ parties: z.array(partySchema), ...requestMetadata }) });
}

export function createCommunityParty(userId: string, input: unknown) {
  return eyedBotRequest("/api/community/parties", {
    userId, method: "POST", body: input, schema: z.object({ party: partySchema, ...requestMetadata }),
  });
}

export function getCommunityParty(userId: string, id: string) {
  return eyedBotRequest(`/api/community/parties/${z.string().uuid().parse(id)}`, {
    userId, schema: z.object({ party: partySchema, ...requestMetadata }),
  });
}

export function joinCommunityParty(userId: string, id: string) {
  return eyedBotRequest(`/api/community/parties/${z.string().uuid().parse(id)}/join`, {
    userId, method: "POST", schema: z.object({ party: partySchema, ...requestMetadata }),
  });
}

export function inviteCommunityParty(userId: string, id: string, targetUserId: string) {
  return eyedBotRequest(`/api/community/parties/${z.string().uuid().parse(id)}/invite`, {
    userId,
    method: "POST",
    body: { userId: snowflake.parse(targetUserId) },
    schema: z.object({ party: partySchema, ...requestMetadata }),
  });
}

export function leaveCommunityParty(userId: string, id: string) {
  return eyedBotRequest(`/api/community/parties/${z.string().uuid().parse(id)}/join`, {
    userId,
    method: "DELETE",
    schema: z.object({
      party: partySchema, left: z.boolean(), idempotent: z.boolean(), ...requestMetadata,
    }),
  });
}

export function deleteCommunityParty(userId: string, id: string) {
  return eyedBotRequest(`/api/community/parties/${z.string().uuid().parse(id)}`, {
    userId,
    method: "DELETE",
    schema: z.object({
      deleted: z.literal(true),
      partyId: z.string().uuid(),
      party: partySchema,
      ...requestMetadata,
    }),
  });
}

export function actCommunityParty(userId: string, id: string, action: PartyAction) {
  return eyedBotRequest(`/api/community/parties/${z.string().uuid().parse(id)}/action`, {
    userId, method: "POST", body: action,
    schema: z.object({
      actionId: z.string(), result: z.record(z.string(), z.unknown()),
      rewards: z.array(z.object({ userId: snowflake, eyedCoins: nonNegative })),
      party: partySchema, idempotent: z.boolean(), ...requestMetadata,
    }),
  });
}

export function createCommunityPartyTicket(userId: string, id: string) {
  return eyedBotRequest(`/api/community/parties/${z.string().uuid().parse(id)}/ticket`, {
    userId, method: "POST",
    schema: z.object({ ticket: z.string().min(20), expiresAt: iso, path: z.string() }),
  });
}
