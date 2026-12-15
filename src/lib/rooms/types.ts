export type RoomSeat = {
  x: number;
  y: number;
  ax: number;
  ay: number;
  label: string;
};

export type RoomObject = {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  solid: boolean;
  seats?: RoomSeat[];
  image?: string;
  offset?: [number, number];
};

export type RoomZone = {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  image?: string;
};

export type RoomMap = {
  width: number;
  height: number;
  spawn: { x: number; y: number };
  bounds: [number, number, number, number];
  walls: Array<{ x: number; y: number; w: number; h: number }>;
  objects: RoomObject[];
  zones: RoomZone[];
};

export type RoomPresencePeer = {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  x: number;
  y: number;
  facing: 1 | -1;
  sitting: boolean;
  seatKey: string | null;
  speaking: boolean;
  micOn: boolean;
  zoneId: string | null;
  updatedAt: string;
  inVoice?: boolean;
  voiceOnly?: boolean;
  channelId?: string | null;
  channelName?: string | null;
  discordMuted?: boolean;
};

export type CommunityVoiceMember = {
  userId: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  channelId: string;
  channelName: string;
  muted: boolean;
  deafened: boolean;
  streaming: boolean;
  video: boolean;
  micOn: boolean;
};

export type CommunityVoiceState = {
  self: CommunityVoiceMember | null;
  inVoice: boolean;
  focusChannelId: string | null;
  channels: Array<{
    id: string;
    name: string;
    userCount: number;
    members: CommunityVoiceMember[];
  }>;
  peers: CommunityVoiceMember[];
  focusPeers: CommunityVoiceMember[];
  liveCount: number;
};

export type RoomPresencePayload = {
  roomId: string;
  x: number;
  y: number;
  facing: 1 | -1;
  sitting: boolean;
  seatKey: string | null;
  speaking: boolean;
  micOn: boolean;
  zoneId: string | null;
  displayName: string;
  avatarUrl: string | null;
};
