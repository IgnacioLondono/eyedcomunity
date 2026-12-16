export type RoomFacing = "N" | "S" | "E" | "W";

export type RoomSeat = {
  x: number;
  y: number;
  ax: number;
  ay: number;
  label: string;
  facing?: RoomFacing;
  pose?: "sit" | "recline";
  objectId?: string;
};

export type RoomInteractionSlot = {
  id: string;
  label: string;
  x: number;
  y: number;
  ax: number;
  ay: number;
  facing?: RoomFacing;
};

export type RoomInteraction = {
  id: string;
  kind: string;
  label: string;
  ax: number;
  ay: number;
  x: number;
  y: number;
  capacity?: number;
  slots?: RoomInteractionSlot[];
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
  facing?: RoomFacing;
  interaction?: RoomInteraction;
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

export type RoomLight = {
  id: string;
  zone: string;
  label: string;
  x: number;
  y: number;
  radius: number;
  color: string;
  type: "ceiling" | "lantern" | string;
  defaultOn?: boolean;
  clip?: [number, number, number, number];
};

export type RoomMap = {
  width: number;
  height: number;
  spawn: { x: number; y: number };
  bounds: [number, number, number, number];
  walls: Array<{ x: number; y: number; w: number; h: number }>;
  objects: RoomObject[];
  zones: RoomZone[];
  lights?: RoomLight[];
  version?: number;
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
  modeKind?: string | null;
  /** Acción activa (water/cook/tv/…) visible para el resto. */
  actionKind?: string | null;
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
  selfMuted?: boolean;
  serverMuted?: boolean;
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
