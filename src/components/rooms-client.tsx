"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Headphones,
  Mic,
  MicOff,
  Moon,
  PhoneCall,
  Sofa,
  Sun,
  ExternalLink,
  Maximize2,
  Map as MapIcon,
  Users,
  X,
  ChevronUp,
  Hand,
  Waves,
  Droplets,
  Flame,
  Bath,
  Monitor,
  Tv,
  ShowerHead,
  Flower2,
  Utensils,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from "lucide-react";
import {
  ROOM_ASSETS,
  ROOM_DESTINATIONS,
  ROOM_ID,
  interactionMode,
  listInteractions,
  listSeats,
  roomMap,
  voiceStandPosition,
  zoneAt,
} from "@/lib/rooms/map";
import {
  buildFxActions,
  drawDirectionalAvatar,
  drawFixtures,
  drawInteractionMarkers,
  drawModeFx,
  drawNightLighting,
  drawObjectEffects,
  drawSleepAvatar,
  drawToiletPrivacy,
  rebuildLightingMask,
  type FxAction,
} from "@/lib/rooms/v4-fx";
import type {
  CommunityVoiceMember,
  RoomFacing,
  RoomPresencePeer,
  RoomSeat,
} from "@/lib/rooms/types";

type PresenceResponse = {
  peers: RoomPresencePeer[];
  syncedMicOn?: boolean;
  voice?: {
    inVoice: boolean;
    self: CommunityVoiceMember | null;
    focusChannelId: string | null;
    focusChannelName: string | null;
    liveCount: number;
    channelCount: number;
  };
};

type Props = {
  viewer: {
    id: string;
    name: string;
    image: string | null;
  };
  discordVoiceUrl: string | null;
  wsUrl: string | null;
};

type LocalSeat = RoomSeat & { key: string; objectId: string };
type LivePeer = RoomPresencePeer & {
  rx: number;
  ry: number;
  tx: number;
  ty: number;
  actionKind?: string | null;
  /** Dirección visual inferida por el movimiento (N/S/E/W). */
  walkFacing?: RoomFacing;
  /** Timestamp del último desplazamiento significativo del objetivo. */
  lastMoveAt?: number;
  /** Hysteresis: evitar walk on/off entre ticks de sync. */
  walkVisual?: boolean;
};
type ActionMode = {
  id: string;
  kind: string;
  label: string;
  until: number | null;
  facing: RoomFacing;
};

const POS_SYNC_MS = 80;
const HTTP_BACKUP_MS = 3500;
const VOICE_SYNC_MS = 2200;
/** Grace para no sacar gente del mapa/conteo si Discord omite ticks. */
const VOICE_GRACE_MS = 20000;
const ROOM_SAVE_KEY = `eyed-rooms-last:${ROOM_ID}`;

type SavedRoomPose = {
  x: number;
  y: number;
  facing: 1 | -1;
  facingCardinal: RoomFacing;
  seatKey: string | null;
  modeId: string | null;
  modeKind: string | null;
  savedAt: number;
};

function readSavedRoomPose(): SavedRoomPose | null {
  try {
    const raw = window.localStorage.getItem(ROOM_SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedRoomPose;
    if (!Number.isFinite(parsed.x) || !Number.isFinite(parsed.y)) return null;
    // Evitar rehidratar poses de agua dentro del sólido (Dan/bañera).
    if (parsed.modeKind && ["bath", "swim"].includes(parsed.modeKind)) {
      return { ...parsed, seatKey: null, modeId: null, modeKind: null };
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeSavedRoomPose(pose: Omit<SavedRoomPose, "savedAt">) {
  try {
    window.localStorage.setItem(ROOM_SAVE_KEY, JSON.stringify({ ...pose, savedAt: Date.now() }));
  } catch {
    /* ignore */
  }
}

type VoiceStickyEntry = {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  channelId: string;
  channelName: string | null;
  discordMuted: boolean;
  micOn: boolean;
  lastSeenAt: number;
};

const ACTION_ICONS: Record<string, LucideIcon> = {
  swim: Waves,
  bath: Bath,
  sleep: Moon,
  toilet: Droplets,
  shower: ShowerHead,
  water: Droplets,
  cook: Flame,
  fridge: Utensils,
  tv: Tv,
  pc: Monitor,
  plant: Flower2,
  sit: Sofa,
};

function actionIconFor(kind: string): LucideIcon {
  return ACTION_ICONS[kind] || Hand;
}

function visibleLivePeers(peers: LivePeer[], inVoice: boolean, focusChannelId?: string | null): LivePeer[] {
  // Quien está EN Rooms (WS/presencia) siempre se ve.
  // Los fantasmas Discord (voiceOnly) solo si compartes canal.
  // Antes, en llamada se ocultaban peers reales sin flag inVoice → parpadeo / “no se ve”.
  if (inVoice) {
    return peers.filter((peer) => {
      if (!peer.voiceOnly) return true;
      return peer.inVoice
        || (Boolean(focusChannelId) && peer.channelId === focusChannelId);
    });
  }
  return peers.filter((peer) => !peer.voiceOnly);
}
/** Suavizado de peers: menor = más fluido (aprox. 1 - exp(-k*dt)). */
const PEER_SMOOTH = 10;
const PEER_WALK_HOLD_MS = 220;
const PEER_WALK_START_DIST = 2.2;
const PEER_WALK_STOP_DIST = 0.55;
const TIMED_MS = 4200;

function depthSortY(
  x: number,
  y: number,
  seated: boolean,
  seatKey: string | null,
  modeKind: string | null,
) {
  if (!seated && !modeKind) return y;
  const object = roomMap.objects.find((item) => (
    (seatKey && (seatKey === item.id || seatKey.startsWith(`${item.id}:`)))
    || (item.interaction && (
      item.interaction.id === seatKey
      || item.interaction.slots?.some((slot) => slot.id === seatKey)
    ))
    || (x >= item.x - 4 && x <= item.x + item.w + 4 && y >= item.y - 8 && y <= item.y + item.h + 24)
  ));
  if (!object) return y + (modeKind === "sleep" ? 36 : 12);
  // Ordenar por el borde inferior del mueble para quedar “sentado” delante del sprite.
  return Math.max(y, object.y + object.h - 6);
}

function loadImage(src: string, fallback?: string) {
  const image = new Image();
  image.decoding = "async";
  if (fallback) {
    image.onerror = () => {
      image.onerror = null;
      image.src = fallback;
    };
  }
  image.src = src;
  return image;
}

function facingToMirror(facing: RoomFacing | 1 | -1 | undefined): 1 | -1 {
  if (facing === -1 || facing === "W") return -1;
  return 1;
}

function upsertLivePeer(list: LivePeer[], peer: RoomPresencePeer, previousById?: Map<string, LivePeer>): LivePeer[] {
  const existing = list.find((item) => item.userId === peer.userId)
    || previousById?.get(peer.userId);
  if (existing) {
    const dx = peer.x - existing.tx;
    const dy = peer.y - existing.ty;
    const moved = Math.hypot(dx, dy);
    existing.displayName = peer.displayName;
    // Evita recargar la textura si la URL es la misma (parpadeo del avatar).
    if (peer.avatarUrl && peer.avatarUrl !== existing.avatarUrl) {
      existing.avatarUrl = peer.avatarUrl;
    } else if (!peer.avatarUrl) {
      existing.avatarUrl = peer.avatarUrl;
    }
    existing.facing = peer.facing;
    existing.sitting = peer.sitting;
    existing.seatKey = peer.seatKey;
    existing.speaking = peer.speaking;
    existing.micOn = peer.micOn;
    existing.zoneId = peer.zoneId;
    existing.inVoice = peer.inVoice;
    existing.voiceOnly = peer.voiceOnly;
    existing.channelId = peer.channelId;
    existing.channelName = peer.channelName;
    existing.discordMuted = peer.discordMuted;
    existing.updatedAt = peer.updatedAt;
    // Importante: `??` no sirve aquí — `null` debe borrar el pose (sábanas al salir de la cama).
    if ("actionKind" in peer) {
      existing.actionKind = (peer as LivePeer).actionKind ?? null;
    } else if (!peer.sitting && !peer.seatKey) {
      existing.actionKind = null;
    }
    if (moved > 0.75) {
      existing.lastMoveAt = performance.now();
      if (Math.abs(dx) >= Math.abs(dy)) {
        existing.walkFacing = dx >= 0 ? "E" : "W";
      } else {
        existing.walkFacing = dy >= 0 ? "S" : "N";
      }
    }
    // Solo actualiza el objetivo; rx/ry se interpolan en el frame loop.
    existing.tx = peer.x;
    existing.ty = peer.y;
    existing.x = peer.x;
    existing.y = peer.y;
    // Teletransporte si saltó demasiado (spawn / sentarse).
    if (Math.hypot(peer.x - existing.rx, peer.y - existing.ry) > 140) {
      existing.rx = peer.x;
      existing.ry = peer.y;
      existing.walkVisual = false;
    }
    if (!list.includes(existing)) list.push(existing);
    return list;
  }
  return [
    ...list,
    {
      ...peer,
      rx: peer.x,
      ry: peer.y,
      tx: peer.x,
      ty: peer.y,
      lastMoveAt: 0,
      walkVisual: false,
      walkFacing: peer.facing < 0 ? "W" : "S",
    },
  ];
}

export function RoomsClient({ viewer, discordVoiceUrl, wsUrl }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layoutRef = useRef<HTMLDivElement>(null);
  const [openMenu, setOpenMenu] = useState<null | "zones" | "people">(null);
  const savedPoseRef = useRef<SavedRoomPose | null>(null);
  if (savedPoseRef.current === null && typeof window !== "undefined") {
    savedPoseRef.current = readSavedRoomPose();
  }
  const boot = savedPoseRef.current;
  const stateRef = useRef({
    x: boot?.x ?? roomMap.spawn.x,
    y: boot?.y ?? roomMap.spawn.y,
    facing: (boot?.facing === -1 ? -1 : 1) as 1 | -1,
    facingCardinal: (boot?.facingCardinal || "S") as RoomFacing,
    sitting: null as LocalSeat | null,
    mode: null as ActionMode | null,
    route: [] as Array<{ x: number; y: number }>,
    onArrive: null as null | (() => void),
    keys: {} as Record<string, boolean>,
    night: false,
    showSeats: false,
    cameraClose: false,
    micOn: true,
    speaking: false,
    peers: [] as LivePeer[],
    wsReady: false,
    inVoice: false,
    focusChannelId: null as string | null,
    toggles: { fountain: true } as Record<string, boolean>,
    lights: Object.fromEntries((roomMap.lights || []).map((light) => [light.id, light.defaultOn !== false])),
    status: "Haz clic en el mapa para caminar.",
    zoneName: "Recibidor",
    nearby: [] as FxAction[],
    walking: false,
  });
  const [hud, setHud] = useState({
    zoneName: "Recibidor",
    status: "Clic para caminar · toca el icono de mano para interactuar.",
    night: false,
    showSeats: false,
    cameraClose: false,
    micOn: true,
    speaking: false,
    peerCount: 1,
    inVoice: false,
    channelName: null as string | null,
    liveCount: 0,
    muteBusy: false,
    nearby: [] as Array<{ id: string; label: string; kind: string }>,
  });
  const [peersUi, setPeersUi] = useState<RoomPresencePeer[]>([]);
  const selfMuteLock = useRef(false);
  const roomsServerMute = useRef(false);
  const muteBusy = useRef(false);
  const voiceRosterRef = useRef(new Map<string, VoiceStickyEntry>());
  const selfVoiceStickyRef = useRef({
    inVoice: false,
    channelId: null as string | null,
    channelName: null as string | null,
    lastSeenAt: 0,
  });
  const cameraRef = useRef({
    close: false,
    zoom: 1,
    x: 0,
    y: 0,
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    cssW: roomMap.width,
    cssH: roomMap.height,
  });

  const seats = useMemo(() => listSeats(roomMap), []);
  const actions = useMemo(() => buildFxActions(roomMap.objects), []);
  const obstacles = useMemo(
    () => [...roomMap.walls, ...roomMap.objects.filter((object) => object.solid)],
    [],
  );

  // Restaura asiento/pose guardados (tumbona, silla…) tras recargar.
  useEffect(() => {
    const saved = savedPoseRef.current;
    if (!saved?.seatKey) return;
    const seat = seats.find((item) => item.key === saved.seatKey);
    if (!seat) return;
    stateRef.current.sitting = seat;
    stateRef.current.x = seat.x;
    stateRef.current.y = seat.y;
    if (seat.facing) {
      stateRef.current.facingCardinal = seat.facing;
      stateRef.current.facing = facingToMirror(seat.facing);
    }
    const zone = zoneAt(seat.x, seat.y);
    if (zone) {
      stateRef.current.zoneName = zone.name;
      setHud((current) => ({ ...current, zoneName: zone.name, status: `Seguiste en: ${seat.label}` }));
    }
  }, [seats]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const house = loadImage(ROOM_ASSETS.house, ROOM_ASSETS.houseFallback);
    const avatarCache = new Map<string, HTMLImageElement>();
    const lightMask = document.createElement("canvas");
    lightMask.width = roomMap.width;
    lightMask.height = roomMap.height;
    const lightCtx = lightMask.getContext("2d");
    let lightDirty = true;

    const step = 10;
    const ox = roomMap.bounds[0];
    const oy = roomMap.bounds[1];
    const nx = Math.floor((roomMap.bounds[2] - ox) / step) + 1;
    const ny = Math.floor((roomMap.bounds[3] - oy) / step) + 1;
    const pt = (i: number) => ({ x: ox + (i % nx) * step, y: oy + Math.floor(i / nx) * step });
    const free = (x: number, y: number) => (
      x >= roomMap.bounds[0]
      && y >= roomMap.bounds[1]
      && x <= roomMap.bounds[2]
      && y <= roomMap.bounds[3]
      && !obstacles.some((o) => x > o.x - 8 && x < o.x + o.w + 8 && y > o.y - 8 && y < o.y + o.h + 8)
    );
    const allowed = Array.from({ length: nx * ny }, (_, i) => {
      const q = pt(i);
      return free(q.x, q.y);
    });
    const nearest = (x: number, y: number) => {
      let best = -1;
      let d = Infinity;
      for (let i = 0; i < allowed.length; i += 1) {
        if (!allowed[i]) continue;
        const q = pt(i);
        const dd = (q.x - x) ** 2 + (q.y - y) ** 2;
        if (dd < d) {
          d = dd;
          best = i;
        }
      }
      return best;
    };

    const takenSeat = (seat: LocalSeat) => {
      const s = stateRef.current;
      if (s.sitting?.key === seat.key) return true;
      return s.peers.some((peer) => peer.seatKey === seat.key || (peer.sitting && Math.hypot(peer.x - seat.x, peer.y - seat.y) < 12));
    };

    const takenAction = (action: FxAction) => {
      const s = stateRef.current;
      if (s.mode?.id === action.id || s.sitting?.key === action.id) return true;
      return s.peers.some((peer) => peer.seatKey === action.id);
    };

    const freeSlotFor = (parentId: string) => {
      const slots = actions.filter((action) => (
        action.id === parentId
        || action.id.startsWith(`${parentId}_`)
        || action.object.id === parentId
      ));
      return slots.find((slot) => !takenAction(slot)) || null;
    };

    const say = (text: string) => {
      stateRef.current.status = text;
      setHud((current) => ({ ...current, status: text }));
    };

    const publishNearby = () => {
      // Una acción por objeto (evita Nadar·1 / Nadar·2 / Nadar·3).
      const seen = new Set<string>();
      const list: Array<{ id: string; label: string; kind: string }> = [];
      for (const item of stateRef.current.nearby) {
        const objectKey = item.object.id;
        if (seen.has(objectKey)) continue;
        seen.add(objectKey);
        const baseLabel = (item.object.interaction?.label || item.label).replace(/\s*·\s*\d+\s*$/, "").trim();
        list.push({ id: objectKey, label: baseLabel || item.label, kind: item.kind });
        if (list.length >= 2) break;
      }
      setHud((current) => {
        const same = current.nearby.length === list.length
          && current.nearby.every((item, index) => (
            item.id === list[index]?.id
            && item.label === list[index]?.label
            && item.kind === list[index]?.kind
          ));
        return same ? current : { ...current, nearby: list };
      });
    };

    const insideSolid = (x: number, y: number, object: { x: number; y: number; w: number; h: number }) => (
      x > object.x - 8 && x < object.x + object.w + 8 && y > object.y - 8 && y < object.y + object.h + 8
    );

    /** Si quedas dentro de un sólido (piscina/bañera) sin pose activa, te saca al punto de aproximación. */
    const ejectIfStuck = () => {
      const s = stateRef.current;
      if (s.sitting) return;
      if (s.mode && (s.mode.kind === "swim" || interactionMode(s.mode.kind) === "pose")) return;
      if (free(s.x, s.y)) return;
      const trapped = roomMap.objects.find((object) => object.solid && insideSolid(s.x, s.y, object));
      if (!trapped) {
        const q = pt(nearest(s.x, s.y));
        s.x = q.x;
        s.y = q.y;
        return;
      }
      const exit = trapped.interaction
        ? pt(nearest(trapped.interaction.ax, trapped.interaction.ay))
        : pt(nearest(trapped.x + trapped.w / 2, trapped.y + trapped.h + 24));
      s.x = exit.x;
      s.y = exit.y;
      s.mode = null;
      s.sitting = null;
    };

    const stand = () => {
      const s = stateRef.current;
      if (!s.sitting && !s.mode) {
        ejectIfStuck();
        return;
      }
      const anchor = s.sitting || (s.mode
        ? actions.find((item) => item.id === s.mode?.id)
        : null);
      if (anchor) {
        const q = pt(nearest(anchor.ax, anchor.ay));
        s.x = q.x;
        s.y = q.y;
      }
      s.sitting = null;
      s.mode = null;
      ejectIfStuck();
      say("Te has levantado.");
      (window as unknown as { __eyedRoomsFlush?: () => void }).__eyedRoomsFlush?.();
    };

    const go = (x: number, y: number, cb: null | (() => void) = null) => {
      // Siempre salir de poses/swim al caminar con click; no dejar el cuerpo dentro del sólido.
      stand();
      const a = nearest(stateRef.current.x, stateRef.current.y);
      const b = nearest(x, y);
      if (a < 0 || b < 0) return;
      const prev = new Int32Array(nx * ny).fill(-2);
      const queue = [a];
      prev[a] = -1;
      for (let h = 0; h < queue.length; h += 1) {
        const i = queue[h];
        if (i === b) break;
        const xx = i % nx;
        const yy = Math.floor(i / nx);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const X = xx + dx;
          const Y = yy + dy;
          const k = Y * nx + X;
          if (X < 0 || X >= nx || Y < 0 || Y >= ny || prev[k] !== -2 || !allowed[k]) continue;
          prev[k] = i;
          queue.push(k);
        }
      }
      if (prev[b] === -2) {
        say("No hay un camino libre.");
        return;
      }
      const route: Array<{ x: number; y: number }> = [];
      for (let i = b; i !== -1; i = prev[i]) route.push(pt(i));
      route.reverse();
      stateRef.current.route = route;
      stateRef.current.onArrive = cb;
      say(cb ? "Acercándote…" : "Caminando…");
    };

    const sit = (seat: LocalSeat) => {
      if (takenSeat(seat) && stateRef.current.sitting?.key !== seat.key) {
        say("Ese asiento está ocupado.");
        return;
      }
      go(seat.ax, seat.ay, () => {
        stateRef.current.x = seat.x;
        stateRef.current.y = seat.y;
        stateRef.current.sitting = seat;
        stateRef.current.mode = null;
        if (seat.facing) {
          stateRef.current.facingCardinal = seat.facing;
          stateRef.current.facing = facingToMirror(seat.facing);
        }
        say(`Sentado: ${seat.label} · E para levantarte.`);
      });
    };

    const startPose = (action: FxAction) => {
      if (takenAction(action) && stateRef.current.mode?.id !== action.id) {
        say("Ese sitio está ocupado.");
        return;
      }
      go(action.ax, action.ay, () => {
        const modeType = interactionMode(action.kind);
        const slotFacing = roomMap.objects
          .flatMap((object) => object.interaction?.slots || [])
          .find((slot) => slot.id === action.id)?.facing
          || "S";
        // Solo poses (dormir/baño/etc.) se colocan EN el mueble.
        // Acciones temporizadas (regar, cocinar…) se quedan junto al objeto.
        if (modeType === "pose") {
          stateRef.current.x = action.x;
          stateRef.current.y = action.y;
          stateRef.current.facingCardinal = slotFacing;
          stateRef.current.facing = facingToMirror(slotFacing);
        } else {
          // Orientarse hacia el objeto sin subirse encima.
          const dx = action.x - stateRef.current.x;
          const dy = action.y - stateRef.current.y;
          if (Math.abs(dx) > Math.abs(dy)) {
            stateRef.current.facingCardinal = dx > 0 ? "E" : "W";
            stateRef.current.facing = dx > 0 ? 1 : -1;
          } else if (dy) {
            stateRef.current.facingCardinal = dy > 0 ? "S" : "N";
          }
        }
        stateRef.current.sitting = null;
        stateRef.current.mode = {
          id: action.id,
          kind: action.kind,
          label: action.label,
          until: modeType === "timed" ? performance.now() + TIMED_MS : null,
          facing: stateRef.current.facingCardinal,
        };
        say(modeType === "timed"
          ? `${action.label}…`
          : `${action.label} · E para terminar.`);
      });
    };

    const useAction = (action: FxAction) => {
      const mode = interactionMode(action.kind);
      if (mode === "toggle") {
        go(action.ax, action.ay, () => {
          const on = !stateRef.current.toggles[action.id];
          stateRef.current.toggles[action.id] = on;
          // Orientarse hacia el objeto, sin montarse encima.
          const dx = action.x - stateRef.current.x;
          const dy = action.y - stateRef.current.y;
          if (Math.abs(dx) > Math.abs(dy)) {
            stateRef.current.facingCardinal = dx > 0 ? "E" : "W";
            stateRef.current.facing = dx > 0 ? 1 : -1;
          } else if (dy) {
            stateRef.current.facingCardinal = dy > 0 ? "S" : "N";
          }
          say(on ? `${action.label} · activado` : `${action.label} · apagado`);
        });
        return;
      }
      if (stateRef.current.mode?.id === action.id) {
        stand();
        return;
      }
      startPose(action);
    };

    const localActions = () => actions
      .filter((action) => !takenAction(action) || stateRef.current.mode?.id === action.id)
      .filter((action) => Math.hypot(action.ax - stateRef.current.x, action.ay - stateRef.current.y) < 155)
      .sort((a, b) => Math.hypot(a.ax - stateRef.current.x, a.ay - stateRef.current.y) - Math.hypot(b.ax - stateRef.current.x, b.ay - stateRef.current.y));

    const interact = (forcedId?: string) => {
      if (stateRef.current.sitting || (stateRef.current.mode && !forcedId)) {
        stand();
        return;
      }
      const nearby = localActions();
      let target = forcedId ? actions.find((item) => item.id === forcedId) : nearby[0];
      // Si piden el objeto padre (cama/piscina/bañera), tomar plaza libre.
      if (forcedId && (!target || takenAction(target))) {
        const parent = roomMap.objects.find((object) => object.id === forcedId || object.interaction?.id === forcedId);
        if (parent?.interaction?.slots?.length) {
          target = freeSlotFor(parent.id) || undefined;
          if (!target) {
            say(parent.interaction.kind === "swim"
              ? "La piscina está llena."
              : parent.interaction.kind === "bath"
                ? "La bañera está llena."
                : "No hay sitio libre.");
            return;
          }
        }
      }
      if (target && Math.hypot(target.ax - stateRef.current.x, target.ay - stateRef.current.y) < 160) {
        if (takenAction(target) && stateRef.current.mode?.id !== target.id) {
          const alt = freeSlotFor(target.object.id);
          if (alt) {
            useAction(alt);
            return;
          }
          say("Ese sitio está ocupado.");
          return;
        }
        useAction(target);
        return;
      }
      const nearSeat = seats
        .filter((seat) => !takenSeat(seat))
        .sort((a, b) => Math.hypot(a.ax - stateRef.current.x, a.ay - stateRef.current.y) - Math.hypot(b.ax - stateRef.current.x, b.ay - stateRef.current.y))[0];
      if (nearSeat && Math.hypot(nearSeat.ax - stateRef.current.x, nearSeat.ay - stateRef.current.y) < 120) {
        sit(nearSeat);
      } else {
        say("Acércate a un asiento o a un objeto con ◆.");
      }
    };

    const faceMove = (dx: number, dy: number) => {
      if (Math.abs(dx) > Math.abs(dy)) {
        stateRef.current.facingCardinal = dx > 0 ? "E" : "W";
        stateRef.current.facing = dx > 0 ? 1 : -1;
      } else if (dy) {
        stateRef.current.facingCardinal = dy > 0 ? "S" : "N";
      }
    };

    const move = (dx: number, dy: number, dt: number) => {
      const s = stateRef.current;
      if (s.mode && s.mode.kind !== "swim") {
        stand();
      }
      if (s.sitting) stand();
      s.route = [];
      s.onArrive = null;
      faceMove(dx, dy);
      const inSwim = s.mode?.kind === "swim";
      const speed = (inSwim ? 100 : 185) * dt / (Math.hypot(dx, dy) || 1);
      const X = s.x + dx * speed;
      const Y = s.y + dy * speed;
      if (inSwim) {
        const pool = roomMap.objects.find((object) => object.id === "pool");
        if (pool) {
          const nxPos = Math.min(Math.max(X, pool.x + 18), pool.x + pool.w - 18);
          const nyPos = Math.min(Math.max(Y, pool.y + 18), pool.y + pool.h - 18);
          s.x = nxPos;
          s.y = nyPos;
          return;
        }
      }
      if (free(X, s.y)) s.x = X;
      if (free(s.x, Y)) s.y = Y;
      // Si el modo swim se perdió estando dentro, salir del sólido.
      ejectIfStuck();
    };

    const screenToWorld = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const cam = cameraRef.current;
      if (cam.close) {
        return { x: cam.x + sx / cam.zoom, y: cam.y + sy / cam.zoom };
      }
      return {
        x: (sx - cam.offsetX) / cam.scale,
        y: (sy - cam.offsetY) / cam.scale,
      };
    };

    const pointerDown = (event: PointerEvent) => {
      canvas.focus();
      const { x, y } = screenToWorld(event.clientX, event.clientY);
      if (x < 0 || y < 0 || x > roomMap.width || y > roomMap.height) return;

      // Luces: clic en faroles/plafones cercanos
      const light = (roomMap.lights || []).find((item) => Math.hypot(item.x - x, item.y - y) < 22);
      if (light && stateRef.current.night) {
        stateRef.current.lights[light.id] = !stateRef.current.lights[light.id];
        lightDirty = true;
        say(`${light.label}: ${stateRef.current.lights[light.id] ? "encendida" : "apagada"}`);
        return;
      }

      const object = roomMap.objects.find((item) => (
        x >= item.x
        && x <= item.x + item.w
        && y >= item.y
        && y <= item.y + item.h
      ));
      if (object?.seats?.length) {
        const ranked = [...object.seats]
          .map((seat, index) => ({ ...seat, objectId: object.id, key: `${object.id}:${index}` }))
          .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
        const seat = ranked[0];
        if (stateRef.current.sitting?.key === seat.key) stand();
        else sit(seat);
        return;
      }
      if (object?.interaction) {
        const interaction = object.interaction;
        if (interaction.slots?.length) {
          const ranked = [...interaction.slots]
            .map((slot) => ({
              ...interaction,
              id: slot.id,
              label: slot.label,
              x: slot.x,
              y: slot.y,
              ax: slot.ax,
              ay: slot.ay,
              capacity: 1,
              slots: undefined,
              object,
              facing: slot.facing,
            }))
            .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
          const free = ranked.find((slot) => !takenAction(slot));
          if (!free) {
            say(interaction.kind === "swim"
              ? "La piscina está llena."
              : interaction.kind === "bath"
                ? "La bañera está llena."
                : interaction.kind === "sleep"
                  ? "La cama está ocupada."
                  : "No hay sitio libre.");
            return;
          }
          useAction(free);
        } else {
          useAction({ ...interaction, object });
        }
        return;
      }
      go(x, y);
    };

    const setSpeaking = (value: boolean) => {
      stateRef.current.speaking = value;
      setHud((current) => (current.speaking === value ? current : { ...current, speaking: value }));
    };

    const keyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "e", " ", "n", "f", "c"].includes(key)) {
        event.preventDefault();
        if (key === "e" && !event.repeat) interact();
        else if (key === " " ) setSpeaking(stateRef.current.micOn);
        else if (key === "n" && !event.repeat) {
          stateRef.current.night = !stateRef.current.night;
          lightDirty = true;
          setHud((current) => ({ ...current, night: stateRef.current.night }));
          say(stateRef.current.night ? "Noche · clic en faroles para apagar/encender." : "Día.");
        } else if (key === "f" && !event.repeat) {
          void (window as unknown as { __eyedRoomsFullscreen?: () => void }).__eyedRoomsFullscreen?.();
        } else if (key === "c" && !event.repeat) {
          (window as unknown as { __eyedRoomsCamera?: () => void }).__eyedRoomsCamera?.();
        } else stateRef.current.keys[key] = true;
      }
    };
    const keyUp = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (key === " ") setSpeaking(false);
      else stateRef.current.keys[key] = false;
    };

    canvas.addEventListener("pointerdown", pointerDown);
    canvas.addEventListener("keydown", keyDown);
    canvas.addEventListener("keyup", keyUp);
    canvas.addEventListener("blur", () => {
      stateRef.current.keys = {};
      setSpeaking(false);
    });

    const getAvatar = (url: string | null) => {
      if (!url) return null;
      let image = avatarCache.get(url);
      if (!image) {
        image = loadImage(url);
        avatarCache.set(url, image);
      }
      return image;
    };

    const facingOf = (peer: {
      self?: boolean;
      facing: 1 | -1;
      seatFacing?: RoomFacing | null;
      modeFacing?: RoomFacing | null;
      walkFacing?: RoomFacing | null;
      walking?: boolean;
    }): RoomFacing => {
      if (peer.self) return stateRef.current.facingCardinal;
      if (peer.seatFacing) return peer.seatFacing;
      if (peer.modeFacing) return peer.modeFacing;
      if (peer.walking && peer.walkFacing) return peer.walkFacing;
      return peer.walkFacing || (peer.facing < 0 ? "W" : "S");
    };

    const drawAvatar = (
      peer: {
        x: number;
        y: number;
        facing: 1 | -1;
        sitting: boolean;
        speaking: boolean;
        micOn: boolean;
        name: string;
        image: string | null;
        self?: boolean;
        modeKind?: string | null;
        pose?: string | null;
        seatFacing?: RoomFacing | null;
        walkFacing?: RoomFacing | null;
        walking?: boolean;
      },
      time: number,
    ) => {
      if (peer.modeKind === "sleep" || peer.pose === "sleep") {
        const sleepAvatar = getAvatar(peer.image);
        drawSleepAvatar(
          ctx,
          peer.x,
          peer.y,
          peer.name,
          Boolean(peer.self),
          time,
          sleepAvatar?.complete && sleepAvatar.naturalWidth ? sleepAvatar : null,
        );
        return;
      }
      if (peer.self && peer.modeKind === "toilet") {
        drawToiletPrivacy(ctx, peer.x, peer.y);
        const label = `${peer.name} · tú`;
        ctx.font = "bold 13px system-ui";
        const width = ctx.measureText(label).width + 14;
        ctx.fillStyle = "#231c32e8";
        ctx.beginPath();
        ctx.roundRect(peer.x - width / 2, peer.y - 63, width, 19, 6);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        ctx.fillText(label, peer.x, peer.y - 49);
        return;
      }

      const seated = peer.sitting || ["bath", "swim", "toilet", "shower", "sleep"].includes(peer.modeKind || "");
      const recline = peer.pose === "recline";
      const inWater = peer.modeKind === "swim" || peer.modeKind === "bath";
      // En agua el cuerpo base se ve diminuto frente a la piscina/bañera: dibujar más grande.
      const bodyScale = inWater ? 1.45 : 1;
      if (bodyScale !== 1) {
        ctx.save();
        ctx.translate(peer.x, peer.y);
        ctx.scale(bodyScale, bodyScale);
        ctx.translate(-peer.x, -peer.y);
      }
      drawDirectionalAvatar(ctx, {
        x: peer.x,
        y: peer.y,
        facing: facingOf(peer),
        seated,
        walking: Boolean(peer.walking),
        recline,
        self: Boolean(peer.self),
        color: peer.self ? "#7254b1" : "#80b5d9",
        time,
      });
      if (bodyScale !== 1) ctx.restore();

      // Cabeza: de pie arriba; acostado (tumbona) a la izquierda del torso (ver drawDirectionalAvatar).
      const headCx = recline ? peer.x - 18 : peer.x;
      const headCy = recline ? peer.y : peer.y - 24 * bodyScale;
      const headR = recline ? 10 : 12 * bodyScale;
      const avatar = getAvatar(peer.image);
      if (avatar?.complete && avatar.naturalWidth) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(headCx, headCy, headR, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(avatar, headCx - headR, headCy - headR, headR * 2, headR * 2);
        ctx.restore();
        ctx.beginPath();
        ctx.arc(headCx, headCy, headR, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(255,255,255,.55)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      drawModeFx(ctx, peer.x, peer.y, peer.modeKind, time);

      const label = peer.self ? `${peer.name} · tú` : peer.name;
      ctx.font = "bold 12px system-ui";
      const width = ctx.measureText(label).width + 12;
      const labelY = headCy - headR - 22;
      ctx.fillStyle = "#231c32e8";
      ctx.beginPath();
      ctx.roundRect(headCx - width / 2, labelY, width, 17, 6);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.fillText(label, headCx, labelY + 12);

      // Anillo de mic solo para ti (no en peers de otras personas).
      if (peer.self) {
        if (peer.speaking && peer.micOn) {
          const pulse = headR + 5 + Math.sin(time / 120) * 2.2;
          ctx.beginPath();
          ctx.arc(headCx, headCy, pulse, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(126, 215, 165, 0.95)";
          ctx.lineWidth = 3;
          ctx.shadowColor = "rgba(126, 215, 165, 0.8)";
          ctx.shadowBlur = 12;
          ctx.stroke();
          ctx.shadowBlur = 0;
        } else if (peer.micOn) {
          ctx.beginPath();
          ctx.arc(headCx, headCy, headR + 5, 0, Math.PI * 2);
          ctx.strokeStyle = "#b49af3";
          ctx.lineWidth = 2;
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(headCx, headCy, headR + 5, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(255, 108, 158, 0.45)";
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
    };

    let last = 0;
    let raf = 0;
    const syncCanvasSize = () => {
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(1, rect.width);
      const cssH = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const nextW = Math.round(cssW * dpr);
      const nextH = Math.round(cssH * dpr);
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
      cameraRef.current.cssW = cssW;
      cameraRef.current.cssH = cssH;
      return { cssW, cssH, dpr };
    };

    const applyCamera = (s: typeof stateRef.current, dt: number, cssW: number, cssH: number, dpr: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      ctx.fillStyle = "#15121d";
      ctx.fillRect(0, 0, cssW, cssH);
      ctx.imageSmoothingEnabled = true;

      const close = Boolean(s.cameraClose);
      if (close) {
        // ~720px de mapa visibles en horizontal → personaje más cerca.
        const zoom = Math.max(1.55, Math.min(3.2, cssW / 720));
        const viewW = cssW / zoom;
        const viewH = cssH / zoom;
        const targetX = Math.min(Math.max(s.x - viewW / 2, 0), Math.max(0, roomMap.width - viewW));
        const targetY = Math.min(Math.max(s.y - viewH / 2, 0), Math.max(0, roomMap.height - viewH));
        const cam = cameraRef.current;
        if (!cam.close) {
          cam.x = targetX;
          cam.y = targetY;
        } else {
          const follow = 1 - Math.exp(-7 * dt);
          cam.x += (targetX - cam.x) * follow;
          cam.y += (targetY - cam.y) * follow;
        }
        cam.close = true;
        cam.zoom = zoom;
        cam.scale = zoom;
        cam.offsetX = 0;
        cam.offsetY = 0;
        ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, -cam.x * dpr * zoom, -cam.y * dpr * zoom);
        return;
      }

      const scale = Math.min(cssW / roomMap.width, cssH / roomMap.height);
      const offsetX = (cssW - roomMap.width * scale) / 2;
      const offsetY = (cssH - roomMap.height * scale) / 2;
      cameraRef.current = {
        ...cameraRef.current,
        close: false,
        zoom: scale,
        scale,
        x: 0,
        y: 0,
        offsetX,
        offsetY,
      };
      ctx.setTransform(dpr * scale, 0, 0, dpr * scale, offsetX * dpr, offsetY * dpr);
    };

    const loop = (time: number) => {
      const dt = Math.min((time - last) / 1000, 0.04) || 0;
      last = time;
      const s = stateRef.current;
      if (s.mode?.until && time >= s.mode.until) {
        const label = s.mode.label;
        stand();
        say(`${label} · listo.`);
      }
      const dx = Number(!!(s.keys.d || s.keys.arrowright)) - Number(!!(s.keys.a || s.keys.arrowleft));
      const dy = Number(!!(s.keys.s || s.keys.arrowdown)) - Number(!!(s.keys.w || s.keys.arrowup));
      if (dx || dy) {
        s.walking = true;
        move(dx, dy, dt);
      } else if (s.route.length) {
        s.walking = true;
        const q = s.route[0];
        const dist = Math.hypot(q.x - s.x, q.y - s.y);
        const speed = 235 * dt;
        if (q.x !== s.x) {
          s.facing = q.x > s.x ? 1 : -1;
          s.facingCardinal = q.x > s.x ? "E" : "W";
        }
        if (dist <= speed || dist < 0.1) {
          s.x = q.x;
          s.y = q.y;
          s.route.shift();
          if (!s.route.length) {
            s.walking = false;
            const cb = s.onArrive;
            s.onArrive = null;
            if (cb) cb();
            else say("Has llegado.");
          }
        } else {
          s.x += (q.x - s.x) * speed / dist;
          s.y += (q.y - s.y) * speed / dist;
        }
      } else {
        s.walking = false;
      }

      // Auto-rescate si un peer local quedó atrapado en sólido sin pose (p. ej. piscina).
      if (!s.walking && !s.route.length) ejectIfStuck();

      s.nearby = localActions().slice(0, 4);
      publishNearby();

      const { cssW, cssH, dpr } = syncCanvasSize();
      applyCamera(s, dt, cssW, cssH, dpr);

      if (house.complete && house.naturalWidth) {
        ctx.drawImage(house, 0, 0, roomMap.width, roomMap.height);
      } else {
        ctx.fillStyle = "#678862";
        ctx.fillRect(0, 0, roomMap.width, roomMap.height);
      }

      // Efectos del pack: TV/PC/nevera/fuente + acciones activas (tuyas y de peers).
      const activeModeIds = [
        s.mode?.id || null,
        ...s.peers.map((peer) => peer.seatKey),
      ].filter((id): id is string => Boolean(id));
      drawObjectEffects(ctx, actions, s.toggles, activeModeIds, time);

      if (s.night) {
        if (lightDirty && lightCtx) {
          rebuildLightingMask(lightCtx, roomMap.lights || [], s.lights, roomMap.width, roomMap.height);
          lightDirty = false;
        }
        drawNightLighting(ctx, lightMask, roomMap.lights || [], s.lights, roomMap.width, roomMap.height);
      }
      drawFixtures(ctx, roomMap.lights || [], s.lights, s.showSeats);

      if (s.showSeats) {
        drawInteractionMarkers(
          ctx,
          actions,
          seats,
          takenAction,
          (seat) => takenSeat(seat as LocalSeat),
          s.mode?.id || null,
          s.sitting?.key || null,
        );
      }
      if (s.route.length) {
        const q = s.route[s.route.length - 1];
        ctx.beginPath();
        ctx.arc(q.x, q.y, 9, 0, Math.PI * 2);
        ctx.fillStyle = "#f5ebff90";
        ctx.fill();
        ctx.strokeStyle = "#8258bf";
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      const nowMs = performance.now();
      const alpha = 1 - Math.exp(-PEER_SMOOTH * dt);
      for (const peer of s.peers) {
        peer.rx += (peer.tx - peer.rx) * alpha;
        peer.ry += (peer.ty - peer.ry) * alpha;
        const dist = Math.hypot(peer.tx - peer.rx, peer.ty - peer.ry);
        if (dist < 0.25) {
          peer.rx = peer.tx;
          peer.ry = peer.ty;
        }
        // Hysteresis de caminata: no apagar el stride entre ticks de sync.
        const held = nowMs - (peer.lastMoveAt || 0) < PEER_WALK_HOLD_MS;
        if (!peer.walkVisual && (dist > PEER_WALK_START_DIST || held)) peer.walkVisual = true;
        if (peer.walkVisual && dist < PEER_WALK_STOP_DIST && !held) peer.walkVisual = false;
      }

      const modeKindFromSeat = (seatKey: string | null, actionKind?: string | null) => {
        const poseKinds = new Set(["sleep", "bath", "swim", "toilet", "shower"]);
        // Poses requieren seatKey; si solo queda actionKind huérfano, no dibujar sábanas.
        if (actionKind && poseKinds.has(actionKind) && !seatKey) return null;
        if (actionKind) return actionKind;
        if (!seatKey) return null;
        const action = actions.find((item) => item.id === seatKey);
        return action?.kind || null;
      };
      const isPoseKind = (kind: string | null | undefined) => (
        Boolean(kind && interactionMode(kind) === "pose")
      );

      const mapPeers = visibleLivePeers(s.peers, s.inVoice, s.focusChannelId);
      const actors = [
        ...mapPeers.map((peer) => {
          const seat = seats.find((item) => item.key === peer.seatKey);
          const modeKind = modeKindFromSeat(peer.seatKey, peer.actionKind);
          const poseLike = peer.sitting || isPoseKind(modeKind);
          const walking = !poseLike && Boolean(peer.walkVisual);
          return {
            x: peer.rx,
            y: peer.ry,
            sortY: depthSortY(peer.rx, peer.ry, poseLike, peer.seatKey, modeKind),
            facing: peer.facing,
            sitting: poseLike && modeKind !== "swim",
            speaking: false,
            micOn: false,
            name: peer.displayName,
            image: peer.avatarUrl,
            self: false,
            modeKind,
            pose: seat?.pose || (modeKind === "sleep" ? "sleep" : null),
            seatFacing: seat?.facing || null,
            walkFacing: peer.walkFacing || null,
            walking,
          };
        }),
        {
          x: s.x,
          y: s.y,
          sortY: depthSortY(
            s.x,
            s.y,
            Boolean(s.sitting) || isPoseKind(s.mode?.kind),
            s.sitting?.key || s.mode?.id || null,
            s.mode?.kind || null,
          ),
          facing: s.facing,
          sitting: Boolean(s.sitting) || (isPoseKind(s.mode?.kind) && s.mode?.kind !== "swim"),
          speaking: s.speaking,
          micOn: s.micOn,
          name: viewer.name,
          image: viewer.image,
          self: true,
          modeKind: s.mode?.kind || null,
          pose: s.sitting?.pose || (s.mode?.kind === "sleep" ? "sleep" : null),
          seatFacing: s.sitting?.facing || s.mode?.facing || null,
          walking: s.walking && !s.sitting && !s.mode,
        },
      ].sort((a, b) => a.sortY - b.sortY || a.y - b.y || a.name.localeCompare(b.name));

      for (const actor of actors) drawAvatar(actor, time);

      const zone = zoneAt(s.x, s.y);
      if (zone && zone.name !== s.zoneName) {
        s.zoneName = zone.name;
        setHud((current) => ({ ...current, zoneName: zone.name }));
      }

      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    (window as unknown as { __eyedRoomsGo?: (x: number, y: number) => void }).__eyedRoomsGo = (x, y) => go(x, y);
    (window as unknown as { __eyedRoomsInteract?: (id?: string) => void }).__eyedRoomsInteract = interact;
    (window as unknown as { __eyedRoomsNight?: () => void }).__eyedRoomsNight = () => {
      stateRef.current.night = !stateRef.current.night;
      lightDirty = true;
      setHud((current) => ({ ...current, night: stateRef.current.night }));
    };
    (window as unknown as { __eyedRoomsCamera?: () => void }).__eyedRoomsCamera = () => {
      const next = !stateRef.current.cameraClose;
      stateRef.current.cameraClose = next;
      try {
        window.localStorage.setItem("eyed-rooms-camera-close", next ? "1" : "0");
      } catch {
        /* ignore */
      }
      setHud((current) => ({
        ...current,
        cameraClose: next,
        status: next ? "Cámara cercana · te sigue por la casa." : "Cámara mapa · vista completa.",
      }));
    };

    try {
      const saved = window.localStorage.getItem("eyed-rooms-camera-close");
      if (saved === "1") {
        stateRef.current.cameraClose = true;
        setHud((current) => ({ ...current, cameraClose: true }));
      }
    } catch {
      /* ignore */
    }

    const onResize = () => syncCanvasSize();
    window.addEventListener("resize", onResize);
    const resizeObserver = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => syncCanvasSize())
      : null;
    resizeObserver?.observe(canvas.parentElement || canvas);
    syncCanvasSize();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      resizeObserver?.disconnect();
      canvas.removeEventListener("pointerdown", pointerDown);
      canvas.removeEventListener("keydown", keyDown);
      canvas.removeEventListener("keyup", keyUp);
      delete (window as unknown as { __eyedRoomsGo?: unknown }).__eyedRoomsGo;
      delete (window as unknown as { __eyedRoomsInteract?: unknown }).__eyedRoomsInteract;
      delete (window as unknown as { __eyedRoomsNight?: unknown }).__eyedRoomsNight;
      delete (window as unknown as { __eyedRoomsCamera?: unknown }).__eyedRoomsCamera;
    };
  }, [obstacles, seats, actions, viewer.image, viewer.name]);

  useEffect(() => {
    let cancelled = false;
    let moveTimer = 0;
    let httpTimer = 0;
    let voiceTimer = 0;
    let retryTimer = 0;
    let socket: WebSocket | null = null;
    let httpInFlight = false;
    let voiceInFlight = false;

    const movePayload = () => {
      const s = stateRef.current;
      const zone = zoneAt(s.x, s.y);
      const poseLike = Boolean(s.sitting) || (s.mode ? interactionMode(s.mode.kind) === "pose" : false);
      const seatKey = s.sitting?.key || s.mode?.id || null;
      return {
        roomId: ROOM_ID,
        x: Math.round(s.x * 10) / 10,
        y: Math.round(s.y * 10) / 10,
        facing: s.facing,
        sitting: poseLike && s.mode?.kind !== "swim",
        seatKey,
        actionKind: s.mode?.kind || null,
        speaking: s.speaking && s.micOn,
        micOn: s.micOn,
        zoneId: zone?.id || null,
        displayName: viewer.name,
        avatarUrl: viewer.image,
        toggles: s.toggles,
      };
    };

    const publishUiPeers = () => {
      const s = stateRef.current;
      const peers = visibleLivePeers(s.peers, s.inVoice, s.focusChannelId);
      setPeersUi(peers);
      setHud((current) => ({ ...current, peerCount: peers.length + 1 }));
    };

    const applyVoice = (data: PresenceResponse) => {
      const now = performance.now();
      const selfVoice = data.voice?.self || null;
      const stickySelf = selfVoiceStickyRef.current;
      const roster = voiceRosterRef.current;

      if (selfVoice?.channelId) {
        stickySelf.inVoice = true;
        stickySelf.channelId = selfVoice.channelId;
        stickySelf.channelName = selfVoice.channelName || stickySelf.channelName;
        stickySelf.lastSeenAt = now;
        const discordMuted = !selfVoice.micOn || selfVoice.muted || selfVoice.deafened;
        const onlySelfMute = Boolean(selfVoice.selfMuted) && !selfVoice.serverMuted && !roomsServerMute.current;
        selfMuteLock.current = onlySelfMute;
        if (selfVoice.serverMuted) roomsServerMute.current = true;
        if (!selfVoice.serverMuted && !selfVoice.selfMuted) roomsServerMute.current = false;
        if (discordMuted) {
          stateRef.current.micOn = false;
          stateRef.current.speaking = false;
        } else if (!muteBusy.current) {
          stateRef.current.micOn = true;
        }
        roster.set(viewer.id, {
          userId: viewer.id,
          displayName: viewer.name,
          avatarUrl: viewer.image,
          channelId: selfVoice.channelId,
          channelName: selfVoice.channelName || null,
          discordMuted,
          micOn: !discordMuted,
          lastSeenAt: now,
        });
      } else if (stickySelf.inVoice && now - stickySelf.lastSeenAt > VOICE_GRACE_MS) {
        stickySelf.inVoice = false;
        stickySelf.channelId = null;
        stickySelf.channelName = null;
        selfMuteLock.current = false;
        roomsServerMute.current = false;
      }

      const inVoice = stickySelf.inVoice;
      const focusId = stickySelf.channelId
        || selfVoice?.channelId
        || data.voice?.focusChannelId
        || null;
      const incoming = data.peers || [];

      // Actualiza roster sticky solo con gente de TU canal.
      for (const peer of incoming) {
        if (!(peer.inVoice || peer.voiceOnly)) continue;
        if (!focusId || peer.channelId !== focusId) continue;
        roster.set(peer.userId, {
          userId: peer.userId,
          displayName: peer.displayName,
          avatarUrl: peer.avatarUrl,
          channelId: peer.channelId || focusId,
          channelName: peer.channelName || stickySelf.channelName,
          discordMuted: Boolean(peer.discordMuted),
          micOn: peer.discordMuted ? false : peer.micOn,
          lastSeenAt: now,
        });
      }

      for (const [userId, entry] of roster) {
        if (focusId && entry.channelId !== focusId) {
          roster.delete(userId);
          continue;
        }
        if (now - entry.lastSeenAt > VOICE_GRACE_MS) roster.delete(userId);
      }

      const previousById = new Map(stateRef.current.peers.map((peer) => [peer.userId, peer]));
      // Mapa Rooms (WS): marca inVoice con roster sticky (no con un poll flaky).
      let next: LivePeer[] = stateRef.current.peers
        .filter((peer) => !peer.voiceOnly)
        .map((peer) => {
          const sticky = roster.get(peer.userId);
          if (sticky && focusId && sticky.channelId === focusId) {
            return {
              ...peer,
              inVoice: true,
              voiceOnly: false,
              channelId: sticky.channelId,
              channelName: sticky.channelName,
              discordMuted: sticky.discordMuted,
              micOn: sticky.discordMuted ? false : peer.micOn,
              speaking: sticky.discordMuted ? false : peer.speaking,
            };
          }
          return {
            ...peer,
            inVoice: false,
            voiceOnly: false,
            channelId: null,
            channelName: null,
            discordMuted: false,
          };
        });

      if (inVoice && focusId) {
        const seen = new Set(next.map((peer) => peer.userId));
        for (const sticky of roster.values()) {
          if (sticky.userId === viewer.id) continue;
          if (sticky.channelId !== focusId) continue;
          if (seen.has(sticky.userId)) continue;
          const prev = previousById.get(sticky.userId);
          if (prev) {
            prev.displayName = sticky.displayName;
            if (sticky.avatarUrl && sticky.avatarUrl !== prev.avatarUrl) prev.avatarUrl = sticky.avatarUrl;
            prev.inVoice = true;
            prev.voiceOnly = true;
            prev.channelId = sticky.channelId;
            prev.channelName = sticky.channelName;
            prev.discordMuted = sticky.discordMuted;
            prev.micOn = sticky.micOn;
            next.push(prev);
          } else {
            const spot = voiceStandPosition(sticky.userId);
            next = upsertLivePeer(next, {
              userId: sticky.userId,
              displayName: sticky.displayName,
              avatarUrl: sticky.avatarUrl,
              x: spot.x,
              y: spot.y,
              facing: 1,
              sitting: false,
              seatKey: null,
              speaking: false,
              micOn: sticky.micOn,
              zoneId: "hall",
              updatedAt: new Date().toISOString(),
              inVoice: true,
              voiceOnly: true,
              channelId: sticky.channelId,
              channelName: sticky.channelName,
              discordMuted: sticky.discordMuted,
            });
          }
          seen.add(sticky.userId);
        }
      }

      stateRef.current.inVoice = inVoice;
      stateRef.current.focusChannelId = focusId;
      stateRef.current.peers = next;
      publishUiPeers();

      const rawName = (
        stickySelf.channelName
        || data.voice?.focusChannelName
        || selfVoice?.channelName
        || ""
      ).replace(/^#/, "");
      const channelLabel = rawName.replace(/[^\p{L}\p{N}\s\-_.]/gu, "").trim() || (rawName ? "voz" : "");
      // Conteo sticky: no bajar si Discord omite gente un par de polls.
      const liveCount = inVoice ? Math.max(1, roster.size) : 0;
      setHud((current) => ({
        ...current,
        micOn: stateRef.current.micOn,
        speaking: stateRef.current.speaking && stateRef.current.micOn,
        inVoice,
        channelName: channelLabel || null,
        liveCount,
        status: inVoice
          ? `En llamada Discord · #${channelLabel || "voz"} · ${liveCount} en el canal`
          : current.status.startsWith("En llamada Discord")
            ? "Saliste del canal de voz · puedes seguir moviéndote en la casa."
            : current.status,
      }));
    };

    const syncHttp = async () => {
      if (httpInFlight || cancelled) return;
      httpInFlight = true;
      try {
        const response = await fetch("/api/rooms/presence", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(movePayload()),
        });
        if (!response.ok || cancelled) return;
        const data = await response.json() as PresenceResponse;
        if (stateRef.current.wsReady) return;
        let next: LivePeer[] = [];
        for (const peer of data.peers) next = upsertLivePeer(next, peer);
        stateRef.current.peers = next;
        publishUiPeers();
      } catch {
        /* ignore */
      } finally {
        httpInFlight = false;
      }
    };

    const syncVoice = async () => {
      if (voiceInFlight || cancelled) return;
      voiceInFlight = true;
      try {
        const response = await fetch("/api/rooms/voice", { cache: "no-store" });
        if (!response.ok || cancelled) return;
        const data = await response.json() as PresenceResponse;
        applyVoice(data);
      } catch {
        /* ignore */
      } finally {
        voiceInFlight = false;
      }
    };

    const sendMove = () => {
      if (cancelled) return;
      const payload = movePayload();
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "rooms.move", ...payload }));
        stateRef.current.wsReady = true;
      }
    };

    const connectWs = async () => {
      if (!wsUrl || cancelled) return;
      try {
        const response = await fetch("/api/rooms/ticket", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roomId: ROOM_ID }),
        });
        const ticket = await response.json() as { ticket?: string; path?: string; error?: string };
        if (!response.ok || !ticket.ticket || !ticket.path) throw new Error(ticket.error || "ticket");
        const target = new URL(ticket.path, wsUrl);
        target.searchParams.set("ticket", ticket.ticket);
        socket = new WebSocket(target);
        socket.addEventListener("open", () => {
          stateRef.current.wsReady = true;
          // Tras un corte de WS, poses de agua/baño suelen quedar “pegadas” en el sólido.
          const s = stateRef.current;
          const modeKind = s.mode?.kind;
          if (modeKind && ["bath", "swim", "toilet", "shower"].includes(modeKind)) {
            const exit = s.mode
              ? listInteractions().find((item) => item.id === s.mode?.id)
              : null;
            if (exit) {
              s.x = exit.ax;
              s.y = exit.ay;
            } else {
              s.x = roomMap.spawn.x;
              s.y = roomMap.spawn.y;
            }
            s.mode = null;
            s.sitting = null;
            s.route = [];
          }
          sendMove();
        });
        socket.addEventListener("message", (event) => {
          try {
            const message = JSON.parse(String(event.data)) as {
              type?: string;
              peers?: Array<RoomPresencePeer & { actionKind?: string | null }>;
              peer?: RoomPresencePeer & { actionKind?: string | null };
              toggles?: Record<string, boolean>;
              userId?: string;
            };
            if (message.toggles && typeof message.toggles === "object") {
              stateRef.current.toggles = { ...stateRef.current.toggles, ...message.toggles };
            }
            if ((message.type === "rooms.snapshot" || message.type === "peers") && Array.isArray(message.peers)) {
              // Conserva rx/ry/walk* del estado actual (un snapshot no debe reiniciar el lerp).
              const previousById = new Map(stateRef.current.peers.map((peer) => [peer.userId, peer]));
              let next: LivePeer[] = [];
              for (const peer of message.peers) {
                if (peer.voiceOnly) continue;
                next = upsertLivePeer(
                  next,
                  { ...peer, actionKind: peer.actionKind ?? null, voiceOnly: false },
                  previousById,
                );
              }
              // Conserva fantasmas de tu llamada (vienen de /api/rooms/voice, no del WS).
              for (const peer of stateRef.current.peers) {
                if (!peer.voiceOnly) continue;
                if (next.some((item) => item.userId === peer.userId)) continue;
                next = upsertLivePeer(next, peer, previousById);
              }
              stateRef.current.peers = next;
              publishUiPeers();
            } else if ((message.type === "rooms.peer" || message.type === "move") && message.peer) {
              if (message.peer.voiceOnly) return;
              stateRef.current.peers = upsertLivePeer(stateRef.current.peers, {
                ...message.peer,
                actionKind: message.peer.actionKind ?? null,
                voiceOnly: false,
              });
              publishUiPeers();
            } else if (message.type === "rooms.toggles" && message.toggles) {
              stateRef.current.toggles = { ...stateRef.current.toggles, ...message.toggles };
            } else if ((message.type === "rooms.leave" || message.type === "leave") && message.userId) {
              const sticky = voiceRosterRef.current.get(message.userId);
              const keepAsGhost = Boolean(
                sticky
                && stateRef.current.inVoice
                && sticky.channelId
                && sticky.channelId === stateRef.current.focusChannelId,
              );
              if (keepAsGhost) {
                stateRef.current.peers = stateRef.current.peers.map((peer) => (
                  peer.userId === message.userId
                    ? { ...peer, voiceOnly: true, inVoice: true }
                    : peer
                ));
              } else {
                stateRef.current.peers = stateRef.current.peers.filter((peer) => (
                  peer.userId !== message.userId || peer.voiceOnly
                ));
              }
              publishUiPeers();
            }
          } catch {
            /* ignore */
          }
        });
        socket.addEventListener("close", () => {
          stateRef.current.wsReady = false;
          if (!cancelled) retryTimer = window.setTimeout(() => void connectWs(), 2000);
        });
      } catch {
        stateRef.current.wsReady = false;
        if (!cancelled) retryTimer = window.setTimeout(() => void connectWs(), 3000);
      }
    };

    (window as unknown as { __eyedRoomsFlush?: () => void }).__eyedRoomsFlush = sendMove;

    void connectWs();
    void syncHttp();
    void syncVoice();
    moveTimer = window.setInterval(sendMove, POS_SYNC_MS);
    httpTimer = window.setInterval(() => void syncHttp(), HTTP_BACKUP_MS);
    voiceTimer = window.setInterval(() => void syncVoice(), VOICE_SYNC_MS);

    const persistSelf = () => {
      const s = stateRef.current;
      writeSavedRoomPose({
        x: Math.round(s.x * 10) / 10,
        y: Math.round(s.y * 10) / 10,
        facing: s.facing,
        facingCardinal: s.facingCardinal,
        seatKey: s.sitting?.key || null,
        modeId: s.mode?.id || null,
        modeKind: s.mode?.kind || null,
      });
    };

    const leave = () => {
      persistSelf();
      try { socket?.close(); } catch { /* ignore */ }
      void fetch("/api/rooms/presence", {
        method: "DELETE",
        keepalive: true,
      });
    };
    window.addEventListener("pagehide", leave);
    const saveTimer = window.setInterval(persistSelf, 4000);

    return () => {
      cancelled = true;
      window.clearInterval(moveTimer);
      window.clearInterval(httpTimer);
      window.clearInterval(voiceTimer);
      window.clearInterval(saveTimer);
      window.clearTimeout(retryTimer);
      window.removeEventListener("pagehide", leave);
      delete (window as unknown as { __eyedRoomsFlush?: unknown }).__eyedRoomsFlush;
      leave();
    };
  }, [viewer.image, viewer.name, wsUrl]);

  async function toggleMic() {
    const s = stateRef.current;
    if (muteBusy.current) return;

    if (selfMuteLock.current && !s.micOn) {
      setHud((current) => ({
        ...current,
        status: "Estás muteado a mano en Discord · desactiva el mute allí para hablar.",
      }));
      return;
    }

    const next = !s.micOn;
    // Optimista en anillo
    s.micOn = next;
    if (!next) s.speaking = false;
    setHud((current) => ({
      ...current,
      micOn: next,
      speaking: false,
      muteBusy: true,
      status: next
        ? "Activando micrófono en Discord…"
        : "Silenciando en Discord…",
    }));

    muteBusy.current = true;
    try {
      const response = await fetch("/api/rooms/mute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ muted: !next }),
      });
      const data = await response.json().catch(() => ({})) as {
        error?: string;
        muted?: boolean;
        serverMuted?: boolean;
      };
      if (!response.ok) {
        // Revertir anillo si Discord falló
        s.micOn = !next;
        setHud((current) => ({
          ...current,
          micOn: s.micOn,
          muteBusy: false,
          status: data.error || "No se pudo aplicar el mute en Discord.",
        }));
        return;
      }
      roomsServerMute.current = Boolean(data.serverMuted ?? !next);
      setHud((current) => ({
        ...current,
        micOn: next,
        muteBusy: false,
        status: next
          ? "Micrófono activado en Discord · Espacio = anillo hablando."
          : "Silenciado en Discord · nadie te oye en el canal.",
      }));
    } catch {
      s.micOn = !next;
      setHud((current) => ({
        ...current,
        micOn: s.micOn,
        muteBusy: false,
        status: "No se pudo contactar Discord para silenciar.",
      }));
    } finally {
      muteBusy.current = false;
      setHud((current) => ({ ...current, muteBusy: false }));
    }
  }

  function toggle(key: "night" | "showSeats" | "cameraClose") {
    const s = stateRef.current;
    if (key === "night") {
      (window as unknown as { __eyedRoomsNight?: () => void }).__eyedRoomsNight?.();
      return;
    }
    if (key === "cameraClose") {
      (window as unknown as { __eyedRoomsCamera?: () => void }).__eyedRoomsCamera?.();
      return;
    }
    s[key] = !s[key];
    setHud((current) => ({
      ...current,
      showSeats: s.showSeats,
    }));
  }

  useEffect(() => {
    (window as unknown as { __eyedRoomsFullscreen?: () => Promise<void> }).__eyedRoomsFullscreen = async () => {
      const root = layoutRef.current;
      if (!root) return;
      if (document.fullscreenElement === root) {
        await document.exitFullscreen().catch(() => undefined);
        return;
      }
      await root.requestFullscreen?.().catch(() => undefined);
    };
    return () => {
      delete (window as unknown as { __eyedRoomsFullscreen?: unknown }).__eyedRoomsFullscreen;
    };
  }, []);

  function goZone(zoneId: string) {
    const target = ROOM_DESTINATIONS[zoneId];
    if (!target) return;
    (window as unknown as { __eyedRoomsGo?: (x: number, y: number) => void }).__eyedRoomsGo?.(...target);
    canvasRef.current?.focus();
  }

  return (
    <div className="rooms-layout" ref={layoutRef}>
      <section className="rooms-stage">
        <div className="rooms-canvas-wrap">
          <canvas
            ref={canvasRef}
            id="eyed-rooms-world"
            className="rooms-canvas"
            tabIndex={0}
            aria-label="Casa virtual Eyed Rooms V4"
          />
        </div>

        <div className="rooms-hud" aria-label="Controles de Eyed Rooms">
          <aside className="rooms-hud-rail" aria-label="Módulos de Rooms">
            <div className="rooms-hud-actions">
              <button
                type="button"
                onClick={() => (window as unknown as { __eyedRoomsInteract?: () => void }).__eyedRoomsInteract?.()}
                title="Interactuar"
                aria-label="Interactuar"
              >
                <Hand size={16} />
              </button>
              <button type="button" onClick={() => toggle("night")} title={hud.night ? "Día" : "Noche"} aria-label={hud.night ? "Día" : "Noche"}>
                {hud.night ? <Sun size={16} /> : <Moon size={16} />}
              </button>
              <button
                type="button"
                className={hud.showSeats ? "active" : ""}
                onClick={() => toggle("showSeats")}
                title="Pistas"
                aria-label="Pistas"
              >
                <Sofa size={16} />
              </button>
              <button
                type="button"
                className={hud.cameraClose ? "active" : ""}
                onClick={() => toggle("cameraClose")}
                title={hud.cameraClose ? "Cámara mapa (C)" : "Cámara cercana (C)"}
                aria-label={hud.cameraClose ? "Cámara mapa" : "Cámara cercana"}
              >
                {hud.cameraClose ? <ZoomOut size={16} /> : <ZoomIn size={16} />}
              </button>
              <button
                type="button"
                onClick={() => void (window as unknown as { __eyedRoomsFullscreen?: () => void }).__eyedRoomsFullscreen?.()}
                title="Pantalla completa"
                aria-label="Pantalla completa"
              >
                <Maximize2 size={16} />
              </button>
            </div>

            <div className="rooms-hud-dock">
              <button
                type="button"
                className={openMenu === "zones" ? "active" : ""}
                onClick={() => setOpenMenu((current) => (current === "zones" ? null : "zones"))}
                title="Zonas"
                aria-label="Zonas"
              >
                <MapIcon size={16} />
                <span>Zonas</span>
                {openMenu === "zones" ? <ChevronUp size={14} className="rooms-hud-dock-chevron" /> : null}
              </button>
              <button
                type="button"
                className={openMenu === "people" ? "active" : ""}
                onClick={() => setOpenMenu((current) => (current === "people" ? null : "people"))}
                title={`Personas · ${hud.peerCount}`}
                aria-label={`Personas · ${hud.peerCount}`}
              >
                <Users size={16} />
                <span>Personas</span>
                <em className="rooms-hud-dock-count">{hud.peerCount}</em>
                {openMenu === "people" ? <ChevronUp size={14} className="rooms-hud-dock-chevron" /> : null}
              </button>
            </div>
          </aside>

          <div className="rooms-hud-top">
            <div className={`rooms-hud-pill ${hud.inVoice ? "" : "idle"}`}>
              {hud.inVoice ? <PhoneCall size={14} /> : <Headphones size={14} />}
              <span>
                {hud.inVoice
                  ? `#${hud.channelName || "voz"} · ${hud.liveCount}`
                  : "Sin llamada"}
              </span>
              <button
                type="button"
                className={hud.micOn ? "" : "is-muted"}
                onClick={() => void toggleMic()}
                disabled={hud.muteBusy}
                title={hud.micOn ? "Silenciar" : "Activar mic"}
              >
                {hud.micOn ? <Mic size={14} /> : <MicOff size={14} />}
              </button>
              {discordVoiceUrl ? (
                <a href={discordVoiceUrl} target="_blank" rel="noreferrer" title="Abrir Discord">
                  <ExternalLink size={14} />
                </a>
              ) : null}
            </div>

            <div className="rooms-hud-pill rooms-hud-zone">
              <strong>{hud.zoneName}</strong>
            </div>
          </div>

          {hud.nearby.length ? (
            <div className="rooms-hud-nearby" aria-label="Acciones cercanas">
              {hud.nearby.map((action) => {
                const Icon = actionIconFor(action.kind);
                return (
                  <button
                    key={action.id}
                    type="button"
                    title={action.label}
                    aria-label={action.label}
                    onClick={() => (window as unknown as { __eyedRoomsInteract?: (id?: string) => void }).__eyedRoomsInteract?.(action.id)}
                  >
                    <Icon size={16} />
                    <span>{action.label}</span>
                  </button>
                );
              })}
            </div>
          ) : null}

          {openMenu ? (
            <div className="rooms-hud-sheet" role="dialog" aria-label={openMenu === "zones" ? "Zonas" : "Personas"}>
              <div className="rooms-hud-sheet-head">
                <strong>{openMenu === "zones" ? "Zonas" : `Personas · ${hud.peerCount}`}</strong>
                <button type="button" onClick={() => setOpenMenu(null)} aria-label="Cerrar">
                  <X size={16} />
                </button>
              </div>
              {openMenu === "zones" ? (
                <div className="rooms-hud-scroll">
                  <div className="rooms-zones">
                    {roomMap.zones.map((zone) => (
                      <button
                        type="button"
                        key={zone.id}
                        className={hud.zoneName === zone.name ? "active" : ""}
                        onClick={() => {
                          goZone(zone.id);
                          setOpenMenu(null);
                        }}
                      >
                        <span>{zone.name}</span>
                        <small>Ir</small>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rooms-hud-scroll rooms-people">
                  <div className={`rooms-person ${hud.speaking ? "speaking" : ""} ${hud.micOn ? "" : "is-muted"}`}>
                    <div className="rooms-dot">
                      {viewer.image ? <img src={viewer.image} alt="" /> : viewer.name[0]?.toUpperCase()}
                    </div>
                    <div className="rooms-person-meta">
                      <strong>{viewer.name}</strong>
                      <small>
                        Tú · {hud.zoneName}
                        {hud.inVoice ? ` · #${hud.channelName}` : ""}
                      </small>
                    </div>
                    <button
                      type="button"
                      className={`rooms-peer-mute ${hud.micOn ? "" : "active"}`}
                      onClick={() => void toggleMic()}
                      disabled={hud.muteBusy}
                    >
                      {hud.micOn ? <Mic size={14} /> : <MicOff size={14} />}
                    </button>
                  </div>
                  {peersUi.map((peer) => (
                    <div className="rooms-person rooms-person-peer" key={peer.userId}>
                      <div className="rooms-dot">
                        {peer.avatarUrl ? <img src={peer.avatarUrl} alt="" /> : peer.displayName[0]?.toUpperCase()}
                      </div>
                      <div className="rooms-person-meta">
                        <strong>{peer.displayName}</strong>
                        <small>
                          {peer.voiceOnly
                            ? `Llamada · #${peer.channelName || "voz"}`
                            : peer.inVoice
                              ? `#${peer.channelName || "voz"}`
                              : (peer.zoneId || "casa")}
                        </small>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
