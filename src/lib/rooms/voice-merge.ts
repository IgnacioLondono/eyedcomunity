import { voiceStandPosition } from "@/lib/rooms/map";
import type {
  CommunityVoiceMember,
  CommunityVoiceState,
  RoomPresencePeer,
} from "@/lib/rooms/types";

export function mergeRoomPeersWithVoice(
  webPeers: RoomPresencePeer[],
  voice: CommunityVoiceState | null,
  selfId: string,
): {
  peers: RoomPresencePeer[];
  selfVoice: CommunityVoiceMember | null;
  focusChannelName: string | null;
} {
  const voiceById = new Map<string, CommunityVoiceMember>();
  for (const peer of voice?.peers || []) voiceById.set(peer.userId, peer);

  const focusId = voice?.self?.channelId || voice?.focusChannelId || null;
  const focusPeers = (voice?.focusPeers?.length
    ? voice.focusPeers
    : (voice?.peers || []).filter((peer) => peer.channelId === focusId)
  )
    .filter((peer) => peer.userId !== selfId)
    .slice()
    .sort((left, right) => left.userId.localeCompare(right.userId));

  const merged = webPeers.map((peer) => {
    const discord = voiceById.get(peer.userId);
    if (!discord) return { ...peer, inVoice: false, voiceOnly: false };
    const discordMuted = discord.muted || discord.deafened;
    return {
      ...peer,
      inVoice: true,
      voiceOnly: false,
      channelId: discord.channelId,
      channelName: discord.channelName,
      discordMuted,
      // Mute de Discord manda sobre el anillo web.
      micOn: discordMuted ? false : peer.micOn,
      speaking: discordMuted ? false : peer.speaking,
    };
  });

  const seen = new Set(merged.map((peer) => peer.userId));
  const ghostPeers: RoomPresencePeer[] = [];
  for (const discord of focusPeers) {
    if (seen.has(discord.userId)) continue;
    const spot = voiceStandPosition(discord.userId);
    const discordMuted = discord.muted || discord.deafened;
    ghostPeers.push({
      userId: discord.userId,
      displayName: discord.displayName,
      avatarUrl: discord.avatarUrl,
      x: spot.x,
      y: spot.y,
      facing: 1,
      sitting: false,
      seatKey: null,
      speaking: false,
      micOn: !discordMuted,
      zoneId: "hall",
      updatedAt: new Date().toISOString(),
      inVoice: true,
      voiceOnly: true,
      channelId: discord.channelId,
      channelName: discord.channelName,
      discordMuted,
    });
  }

  return {
    peers: [...merged, ...ghostPeers],
    selfVoice: voice?.self || null,
    focusChannelName: voice?.self?.channelName
      || focusPeers[0]?.channelName
      || voice?.channels?.[0]?.name
      || null,
  };
}
