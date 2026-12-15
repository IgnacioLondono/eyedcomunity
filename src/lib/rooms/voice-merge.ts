import type {
  CommunityVoiceMember,
  CommunityVoiceState,
  RoomPresencePeer,
} from "@/lib/rooms/types";

export function mergeRoomPeersWithVoice(
  webPeers: RoomPresencePeer[],
  voice: CommunityVoiceState | null,
  _selfId: string,
): {
  peers: RoomPresencePeer[];
  selfVoice: CommunityVoiceMember | null;
  focusChannelName: string | null;
} {
  const focusId = voice?.self?.channelId || voice?.focusChannelId || null;
  // Solo el canal donde estás tú — no mezclar otras salas de voz.
  const focusPeers = (voice?.focusPeers?.length
    ? voice.focusPeers
    : (voice?.peers || []).filter((peer) => peer.channelId === focusId)
  )
    .filter((peer) => focusId && peer.channelId === focusId)
    .slice()
    .sort((left, right) => left.userId.localeCompare(right.userId));

  const focusById = new Map<string, CommunityVoiceMember>();
  for (const peer of focusPeers) focusById.set(peer.userId, peer);

  // Solo gente que ya está en el mapa Rooms (WS/presencia). Sin fantasmas de Discord.
  const merged = webPeers.map((peer) => {
    const discord = focusById.get(peer.userId);
    if (!discord) {
      return {
        ...peer,
        inVoice: false,
        voiceOnly: false,
        channelId: null,
        channelName: null,
        discordMuted: false,
      };
    }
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

  return {
    peers: merged,
    selfVoice: voice?.self || null,
    focusChannelName: voice?.self?.channelName || null,
  };
}
