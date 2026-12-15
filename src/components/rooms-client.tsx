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
} from "lucide-react";
import {
  ROOM_ASSETS,
  ROOM_DESTINATIONS,
  ROOM_ID,
  interactionMode,
  listInteractions,
  listSeats,
  roomMap,
  zoneAt,
} from "@/lib/rooms/map";
import type {
  CommunityVoiceMember,
  RoomFacing,
  RoomInteraction,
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
type LivePeer = RoomPresencePeer & { rx: number; ry: number; tx: number; ty: number };
type ActionMode = {
  id: string;
  kind: string;
  label: string;
  until: number | null;
  facing: RoomFacing;
};

const POS_SYNC_MS = 160;
const HTTP_BACKUP_MS = 2500;
const VOICE_SYNC_MS = 2800;
const PEER_LERP = 16;
const TIMED_MS = 4200;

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

function upsertLivePeer(list: LivePeer[], peer: RoomPresencePeer): LivePeer[] {
  const existing = list.find((item) => item.userId === peer.userId);
  if (existing) {
    existing.displayName = peer.displayName;
    existing.avatarUrl = peer.avatarUrl;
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
    existing.tx = peer.x;
    existing.ty = peer.y;
    existing.x = peer.x;
    existing.y = peer.y;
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
    },
  ];
}

export function RoomsClient({ viewer, discordVoiceUrl, wsUrl }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLElement>(null);
  const stateRef = useRef({
    x: roomMap.spawn.x,
    y: roomMap.spawn.y,
    facing: 1 as 1 | -1,
    facingCardinal: "S" as RoomFacing,
    sitting: null as LocalSeat | null,
    mode: null as ActionMode | null,
    route: [] as Array<{ x: number; y: number }>,
    onArrive: null as null | (() => void),
    keys: {} as Record<string, boolean>,
    night: false,
    showSeats: true,
    micOn: true,
    speaking: false,
    peers: [] as LivePeer[],
    wsReady: false,
    toggles: {} as Record<string, boolean>,
    lights: Object.fromEntries((roomMap.lights || []).map((light) => [light.id, light.defaultOn !== false])),
    status: "Haz clic en el mapa para caminar.",
    zoneName: "Recibidor",
    nearby: [] as RoomInteraction[],
  });
  const [hud, setHud] = useState({
    zoneName: "Recibidor",
    status: "Haz clic en el mapa para caminar · E interactúa · N noche · F pantalla completa.",
    night: false,
    showSeats: true,
    micOn: true,
    speaking: false,
    peerCount: 1,
    inVoice: false,
    channelName: null as string | null,
    liveCount: 0,
    muteBusy: false,
    nearby: [] as Array<{ id: string; label: string }>,
  });
  const [peersUi, setPeersUi] = useState<RoomPresencePeer[]>([]);
  const [mutedPeers, setMutedPeers] = useState<Record<string, boolean>>({});
  const selfMuteLock = useRef(false);
  const roomsServerMute = useRef(false);
  const muteBusy = useRef(false);

  const seats = useMemo(() => listSeats(roomMap), []);
  const actions = useMemo(() => listInteractions(roomMap), []);
  const obstacles = useMemo(
    () => [...roomMap.walls, ...roomMap.objects.filter((object) => object.solid)],
    [],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const house = loadImage(ROOM_ASSETS.house, ROOM_ASSETS.houseFallback);
    const standing = loadImage(ROOM_ASSETS.standing);
    const sittingImg = loadImage(ROOM_ASSETS.sitting);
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

    const takenAction = (action: RoomInteraction) => {
      const s = stateRef.current;
      if (s.mode?.id === action.id || s.sitting?.key === action.id) return true;
      return s.peers.some((peer) => peer.seatKey === action.id);
    };

    const say = (text: string) => {
      stateRef.current.status = text;
      setHud((current) => ({ ...current, status: text }));
    };

    const publishNearby = () => {
      const list = stateRef.current.nearby.map((item) => ({ id: item.id, label: item.label }));
      setHud((current) => {
        const same = current.nearby.length === list.length
          && current.nearby.every((item, index) => item.id === list[index]?.id);
        return same ? current : { ...current, nearby: list };
      });
    };

    const stand = () => {
      const s = stateRef.current;
      if (!s.sitting && !s.mode) return;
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
      say("Te has levantado.");
    };

    const go = (x: number, y: number, cb: null | (() => void) = null) => {
      if (stateRef.current.mode?.kind !== "swim") stand();
      else {
        stateRef.current.mode = null;
      }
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

    const startPose = (action: RoomInteraction) => {
      if (takenAction(action) && stateRef.current.mode?.id !== action.id) {
        say("Ese sitio está ocupado.");
        return;
      }
      go(action.ax, action.ay, () => {
        stateRef.current.x = action.x;
        stateRef.current.y = action.y;
        stateRef.current.sitting = null;
        const slotFacing = roomMap.objects
          .flatMap((object) => object.interaction?.slots || [])
          .find((slot) => slot.id === action.id)?.facing
          || "S";
        stateRef.current.facingCardinal = slotFacing;
        stateRef.current.facing = facingToMirror(slotFacing);
        const modeType = interactionMode(action.kind);
        stateRef.current.mode = {
          id: action.id,
          kind: action.kind,
          label: action.label,
          until: modeType === "timed" ? performance.now() + TIMED_MS : null,
          facing: slotFacing,
        };
        say(`${action.label} · E para terminar.`);
      });
    };

    const useAction = (action: RoomInteraction) => {
      const mode = interactionMode(action.kind);
      if (mode === "toggle") {
        go(action.ax, action.ay, () => {
          const on = !stateRef.current.toggles[action.id];
          stateRef.current.toggles[action.id] = on;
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
      const target = forcedId ? actions.find((item) => item.id === forcedId) : nearby[0];
      if (target && Math.hypot(target.ax - stateRef.current.x, target.ay - stateRef.current.y) < 160) {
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
    };

    const pointerDown = (event: PointerEvent) => {
      canvas.focus();
      const rect = canvas.getBoundingClientRect();
      const scale = Math.min(rect.width / roomMap.width, rect.height / roomMap.height);
      const drawW = roomMap.width * scale;
      const drawH = roomMap.height * scale;
      const offsetX = (rect.width - drawW) / 2;
      const offsetY = (rect.height - drawH) / 2;
      const x = (event.clientX - rect.left - offsetX) / scale;
      const y = (event.clientY - rect.top - offsetY) / scale;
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
          const slot = [...interaction.slots].sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
          useAction({
            ...interaction,
            id: slot.id,
            label: slot.label,
            x: slot.x,
            y: slot.y,
            ax: slot.ax,
            ay: slot.ay,
            capacity: 1,
            slots: undefined,
          });
        } else {
          useAction(interaction);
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
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "e", " ", "n", "f"].includes(key)) {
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

    const circle = (x: number, y: number, r: number, fill: string, stroke?: string, lineWidth = 2) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      }
    };

    const drawSleep = (x: number, y: number, self: boolean, time: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = self ? "#6d8fde" : "#8b73c7";
      ctx.beginPath();
      ctx.roundRect(-18, -8, 36, 22, 8);
      ctx.fill();
      circle(0, -18, 11, "#d8ae98");
      ctx.fillStyle = "#624739";
      ctx.beginPath();
      ctx.ellipse(0, -23, 11, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      const breath = 1 + Math.sin(time / 400) * 0.04;
      ctx.fillStyle = "#efe6ff";
      ctx.beginPath();
      ctx.roundRect(-28, -2, 56, 34 * breath, 6);
      ctx.fill();
      ctx.restore();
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
      },
      time: number,
    ) => {
      if (peer.modeKind === "sleep" || peer.pose === "sleep") {
        drawSleep(peer.x, peer.y, Boolean(peer.self), time);
      } else {
        const body = peer.sitting || ["bath", "toilet", "shower", "swim"].includes(peer.modeKind || "")
          ? sittingImg
          : standing;
        ctx.save();
        ctx.translate(peer.x, peer.y);
        ctx.scale(peer.facing, 1);
        if (peer.pose === "recline") {
          ctx.rotate(-0.35);
        }
        if (body.complete && body.naturalWidth) {
          ctx.drawImage(body, -22, -43, 44, 51);
        } else {
          circle(0, -15, 13, "#b49edc");
        }
        ctx.restore();
      }

      const headY = peer.sitting || peer.modeKind === "sleep" ? -28 : -34;
      const avatar = getAvatar(peer.image);
      if (avatar?.complete && avatar.naturalWidth && peer.modeKind !== "sleep") {
        ctx.save();
        ctx.beginPath();
        ctx.arc(peer.x, peer.y + headY, 14, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(avatar, peer.x - 14, peer.y + headY - 14, 28, 28);
        ctx.restore();
        circle(peer.x, peer.y + headY, 14, "transparent", "rgba(255,255,255,.55)", 1.5);
      } else if (peer.modeKind !== "sleep") {
        circle(peer.x, peer.y + headY, 14, "#7958b3", "#eee5ee");
        ctx.fillStyle = "#fff";
        ctx.font = "bold 13px system-ui";
        ctx.textAlign = "center";
        ctx.fillText((peer.name[0] || "?").toUpperCase(), peer.x, peer.y + headY + 4);
      }

      if (peer.speaking && peer.micOn) {
        const pulse = 17 + Math.sin(time / 120) * 2.5;
        ctx.beginPath();
        ctx.arc(peer.x, peer.y + headY, pulse, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(126, 215, 165, 0.95)";
        ctx.lineWidth = 3;
        ctx.shadowColor = "rgba(126, 215, 165, 0.8)";
        ctx.shadowBlur = 12;
        ctx.stroke();
        ctx.shadowBlur = 0;
      } else if (peer.micOn) {
        ctx.beginPath();
        ctx.arc(peer.x, peer.y + headY, 17, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(180, 154, 243, 0.55)";
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(peer.x, peer.y + headY, 17, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(255, 108, 158, 0.45)";
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      const label = peer.self ? `${peer.name} · tú` : peer.name;
      ctx.font = "bold 12px system-ui";
      const width = ctx.measureText(label).width + 14;
      ctx.fillStyle = "#231c32e8";
      ctx.beginPath();
      ctx.roundRect(peer.x - width / 2, peer.y + headY - 34, width, 18, 6);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.fillText(label, peer.x, peer.y + headY - 21);
    };

    const rebuildLights = () => {
      if (!lightCtx) return;
      lightCtx.globalCompositeOperation = "source-over";
      lightCtx.fillStyle = "#0b1224d0";
      lightCtx.fillRect(0, 0, roomMap.width, roomMap.height);
      lightCtx.globalCompositeOperation = "destination-out";
      for (const light of roomMap.lights || []) {
        if (!stateRef.current.lights[light.id]) continue;
        lightCtx.save();
        if (light.clip) {
          lightCtx.beginPath();
          lightCtx.rect(...light.clip);
          lightCtx.clip();
        }
        const gradient = lightCtx.createRadialGradient(light.x, light.y, 8, light.x, light.y, light.radius);
        gradient.addColorStop(0, "rgba(0,0,0,0.92)");
        gradient.addColorStop(1, "rgba(0,0,0,0)");
        lightCtx.fillStyle = gradient;
        lightCtx.beginPath();
        lightCtx.arc(light.x, light.y, light.radius, 0, Math.PI * 2);
        lightCtx.fill();
        lightCtx.restore();
      }
      lightDirty = false;
    };

    const drawFixtures = () => {
      for (const light of roomMap.lights || []) {
        const on = stateRef.current.lights[light.id];
        if (light.type === "lantern") {
          ctx.save();
          ctx.translate(light.x, light.y);
          ctx.fillStyle = "#3a2c1c";
          ctx.fillRect(-3, -18, 6, 22);
          ctx.fillStyle = on ? light.color : "#6b5a45";
          ctx.beginPath();
          ctx.arc(0, -22, 7, 0, Math.PI * 2);
          ctx.fill();
          if (on) {
            ctx.globalAlpha = 0.25;
            ctx.beginPath();
            ctx.arc(0, -22, 18, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1;
          }
          ctx.restore();
        }
      }
    };

    const drawEffects = (time: number) => {
      for (const action of actions) {
        if (!stateRef.current.toggles[action.id]) continue;
        if (action.kind === "tv" || action.kind === "computer") {
          ctx.fillStyle = `rgba(140, 210, 255, ${0.35 + Math.sin(time / 180) * 0.1})`;
          ctx.fillRect(action.x - 18, action.y - 14, 36, 18);
        } else if (action.kind === "fridge" || action.kind === "grill") {
          ctx.fillStyle = "rgba(255, 180, 90, 0.35)";
          ctx.beginPath();
          ctx.arc(action.x, action.y, 16, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    let last = 0;
    let raf = 0;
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
      if (dx || dy) move(dx, dy, dt);
      else if (s.route.length) {
        const q = s.route[0];
        const dist = Math.hypot(q.x - s.x, q.y - s.y);
        const speed = 235 * dt;
        if (q.x !== s.x) s.facing = q.x > s.x ? 1 : -1;
        if (dist <= speed || dist < 0.1) {
          s.x = q.x;
          s.y = q.y;
          s.route.shift();
          if (!s.route.length) {
            const cb = s.onArrive;
            s.onArrive = null;
            if (cb) cb();
            else say("Has llegado.");
          }
        } else {
          s.x += (q.x - s.x) * speed / dist;
          s.y += (q.y - s.y) * speed / dist;
        }
      }

      s.nearby = localActions().slice(0, 4);
      publishNearby();

      ctx.clearRect(0, 0, roomMap.width, roomMap.height);
      if (house.complete && house.naturalWidth) {
        ctx.drawImage(house, 0, 0, roomMap.width, roomMap.height);
      } else {
        ctx.fillStyle = "#678862";
        ctx.fillRect(0, 0, roomMap.width, roomMap.height);
      }

      drawEffects(time);
      drawFixtures();

      if (s.night) {
        if (lightDirty) rebuildLights();
        ctx.drawImage(lightMask, 0, 0);
        for (const light of roomMap.lights || []) {
          if (!s.lights[light.id]) continue;
          const glow = ctx.createRadialGradient(light.x, light.y, 4, light.x, light.y, light.radius * 0.45);
          glow.addColorStop(0, `${light.color}55`);
          glow.addColorStop(1, `${light.color}00`);
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(light.x, light.y, light.radius * 0.45, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (s.showSeats) {
        for (const seat of seats) {
          if (!takenSeat(seat) && s.sitting?.key !== seat.key) {
            circle(seat.x, seat.y, 8, "#f7f0ffb0", "#69578c");
            ctx.fillStyle = "#69578c";
            ctx.font = "bold 13px system-ui";
            ctx.textAlign = "center";
            ctx.fillText("+", seat.x, seat.y + 4);
          }
        }
        for (const action of actions) {
          if (takenAction(action) && s.mode?.id !== action.id) continue;
          ctx.fillStyle = "#5f4b8b";
          ctx.font = "bold 14px system-ui";
          ctx.textAlign = "center";
          ctx.fillText("◆", action.x, action.y);
        }
      }
      if (s.route.length) {
        const q = s.route[s.route.length - 1];
        circle(q.x, q.y, 9, "#f5ebff90", "#8258bf");
      }

      const muted = (window as unknown as { __eyedRoomsMuted?: Record<string, boolean> }).__eyedRoomsMuted || {};
      for (const peer of s.peers) {
        const alpha = Math.min(1, PEER_LERP * dt);
        peer.rx += (peer.tx - peer.rx) * alpha;
        peer.ry += (peer.ty - peer.ry) * alpha;
        if (Math.hypot(peer.tx - peer.rx, peer.ty - peer.ry) < 0.4) {
          peer.rx = peer.tx;
          peer.ry = peer.ty;
        }
      }

      const modeKindFromSeat = (seatKey: string | null) => {
        if (!seatKey) return null;
        const action = actions.find((item) => item.id === seatKey);
        return action?.kind || null;
      };

      const actors = [
        ...s.peers.map((peer) => ({
          x: peer.rx,
          y: peer.ry,
          facing: peer.facing,
          sitting: peer.sitting,
          speaking: peer.speaking && !muted[peer.userId],
          micOn: peer.micOn && !muted[peer.userId],
          name: peer.displayName,
          image: peer.avatarUrl,
          self: false,
          modeKind: modeKindFromSeat(peer.seatKey),
          pose: seats.find((seat) => seat.key === peer.seatKey)?.pose || null,
        })),
        {
          x: s.x,
          y: s.y,
          facing: s.facing,
          sitting: Boolean(s.sitting) || Boolean(s.mode && s.mode.kind !== "swim"),
          speaking: s.speaking,
          micOn: s.micOn,
          name: viewer.name,
          image: viewer.image,
          self: true,
          modeKind: s.mode?.kind || null,
          pose: s.sitting?.pose || (s.mode?.kind === "sleep" ? "sleep" : null),
        },
      ].sort((a, b) => a.y - b.y);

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

    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", pointerDown);
      canvas.removeEventListener("keydown", keyDown);
      canvas.removeEventListener("keyup", keyUp);
      delete (window as unknown as { __eyedRoomsGo?: unknown }).__eyedRoomsGo;
      delete (window as unknown as { __eyedRoomsInteract?: unknown }).__eyedRoomsInteract;
      delete (window as unknown as { __eyedRoomsNight?: unknown }).__eyedRoomsNight;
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
      const seatKey = s.sitting?.key || s.mode?.id || null;
      return {
        roomId: ROOM_ID,
        x: Math.round(s.x * 10) / 10,
        y: Math.round(s.y * 10) / 10,
        facing: s.facing,
        sitting: Boolean(s.sitting || (s.mode && s.mode.kind !== "swim")),
        seatKey,
        speaking: s.speaking && s.micOn,
        micOn: s.micOn,
        zoneId: zone?.id || null,
        displayName: viewer.name,
        avatarUrl: viewer.image,
      };
    };

    const publishUiPeers = () => {
      const peers = stateRef.current.peers;
      setPeersUi(peers);
      setHud((current) => ({ ...current, peerCount: peers.length + 1 }));
    };

    const applyVoice = (data: PresenceResponse) => {
      const selfVoice = data.voice?.self || null;
      const inVoice = Boolean(data.voice?.inVoice && selfVoice);
      if (selfVoice) {
        const discordMuted = !selfVoice.micOn || selfVoice.muted || selfVoice.deafened;
        const onlySelfMute = Boolean(selfVoice.selfMuted) && !selfVoice.serverMuted && !roomsServerMute.current;
        selfMuteLock.current = onlySelfMute;
        if (selfVoice.serverMuted) roomsServerMute.current = true;
        if (!selfVoice.serverMuted && !selfVoice.selfMuted) roomsServerMute.current = false;
        if (discordMuted) {
          stateRef.current.micOn = false;
          stateRef.current.speaking = false;
        } else if (!muteBusy.current) {
          // Si Discord ya no está muteado, alinea el anillo.
          stateRef.current.micOn = true;
        }
      } else {
        selfMuteLock.current = false;
        roomsServerMute.current = false;
      }

      let next = stateRef.current.peers.filter((peer) => !peer.voiceOnly || data.peers.some((item) => item.userId === peer.userId));
      for (const peer of data.peers) {
        if (!peer.voiceOnly) {
          next = upsertLivePeer(next, peer);
          continue;
        }
        if (next.some((item) => item.userId === peer.userId)) continue;
        next = upsertLivePeer(next, peer);
      }
      stateRef.current.peers = next;
      publishUiPeers();

      setHud((current) => ({
        ...current,
        micOn: stateRef.current.micOn,
        speaking: stateRef.current.speaking && stateRef.current.micOn,
        inVoice,
        channelName: data.voice?.focusChannelName || selfVoice?.channelName || null,
        liveCount: data.voice?.liveCount || 0,
        status: inVoice
          ? `En llamada Discord · #${data.voice?.focusChannelName || selfVoice?.channelName || "voz"} · ${Math.max(1, data.voice?.liveCount || 1)} en el canal`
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
        socket.send(JSON.stringify({ type: "move", ...payload }));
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
          sendMove();
        });
        socket.addEventListener("message", (event) => {
          try {
            const message = JSON.parse(String(event.data)) as {
              type?: string;
              peers?: RoomPresencePeer[];
              peer?: RoomPresencePeer;
              userId?: string;
            };
            if (message.type === "peers" && Array.isArray(message.peers)) {
              let next: LivePeer[] = [];
              for (const peer of message.peers) next = upsertLivePeer(next, peer);
              // Conserva fantasmas voice-only
              for (const peer of stateRef.current.peers) {
                if (peer.voiceOnly && !next.some((item) => item.userId === peer.userId)) {
                  next = upsertLivePeer(next, peer);
                }
              }
              stateRef.current.peers = next;
              publishUiPeers();
            } else if (message.type === "move" && message.peer) {
              stateRef.current.peers = upsertLivePeer(stateRef.current.peers, message.peer);
              publishUiPeers();
            } else if (message.type === "leave" && message.userId) {
              stateRef.current.peers = stateRef.current.peers.filter((peer) => peer.userId !== message.userId);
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

    void connectWs();
    void syncHttp();
    void syncVoice();
    moveTimer = window.setInterval(sendMove, POS_SYNC_MS);
    httpTimer = window.setInterval(() => void syncHttp(), HTTP_BACKUP_MS);
    voiceTimer = window.setInterval(() => void syncVoice(), VOICE_SYNC_MS);

    const leave = () => {
      try { socket?.close(); } catch { /* ignore */ }
      void fetch("/api/rooms/presence", {
        method: "DELETE",
        keepalive: true,
      });
    };
    window.addEventListener("pagehide", leave);

    return () => {
      cancelled = true;
      window.clearInterval(moveTimer);
      window.clearInterval(httpTimer);
      window.clearInterval(voiceTimer);
      window.clearTimeout(retryTimer);
      window.removeEventListener("pagehide", leave);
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

  function toggle(key: "night" | "showSeats") {
    const s = stateRef.current;
    if (key === "night") {
      (window as unknown as { __eyedRoomsNight?: () => void }).__eyedRoomsNight?.();
      return;
    }
    s[key] = !s[key];
    setHud((current) => ({
      ...current,
      showSeats: s.showSeats,
    }));
  }

  function togglePeerMute(userId: string) {
    setMutedPeers((current) => {
      const next = { ...current, [userId]: !current[userId] };
      (window as unknown as { __eyedRoomsMuted?: Record<string, boolean> }).__eyedRoomsMuted = next;
      return next;
    });
  }

  useEffect(() => {
    (window as unknown as { __eyedRoomsMuted?: Record<string, boolean> }).__eyedRoomsMuted = mutedPeers;
  }, [mutedPeers]);

  useEffect(() => {
    (window as unknown as { __eyedRoomsFullscreen?: () => Promise<void> }).__eyedRoomsFullscreen = async () => {
      const stage = stageRef.current;
      if (!stage) return;
      if (document.fullscreenElement === stage) {
        await document.exitFullscreen().catch(() => undefined);
        return;
      }
      await stage.requestFullscreen?.().catch(() => undefined);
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
    <div className="rooms-layout">
      <section className="rooms-stage panel" ref={stageRef}>
        {hud.inVoice ? (
          <div className="rooms-voice-banner">
            <PhoneCall size={16} />
            <div>
              <strong>Estás en #{hud.channelName || "voz"}</strong>
              <span>
                {hud.liveCount} en el canal de Discord · se muestran en la casa aunque no abran Rooms
              </span>
            </div>
          </div>
        ) : (
          <div className="rooms-voice-banner idle">
            <Headphones size={16} />
            <div>
              <strong>No estás en una llamada de Discord</strong>
              <span>Entra a un canal de voz para silenciarte de verdad desde Rooms y ver al resto</span>
            </div>
          </div>
        )}
        <canvas
          ref={canvasRef}
          id="eyed-rooms-world"
          className="rooms-canvas"
          width={roomMap.width}
          height={roomMap.height}
          tabIndex={0}
          aria-label="Casa virtual Eyed Rooms V4"
        />
        <div className="rooms-bar">
          <div>
            <div className="rooms-location">{hud.zoneName}</div>
            <div className="rooms-status" aria-live="polite">{hud.status}</div>
          </div>
          <div className="rooms-settings">
            <button type="button" onClick={() => (window as unknown as { __eyedRoomsInteract?: () => void }).__eyedRoomsInteract?.()}>
              E · Interactuar
            </button>
            <button
              type="button"
              className={hud.micOn ? "active rooms-mic-btn" : "rooms-mic-btn muted"}
              onClick={() => void toggleMic()}
              disabled={hud.muteBusy}
              aria-pressed={!hud.micOn}
              title={hud.micOn ? "Silenciar en Discord" : "Activar micrófono en Discord"}
            >
              {hud.micOn ? <Mic size={15} /> : <MicOff size={15} />}
              {hud.micOn ? "Silenciar" : "Activar mic"}
            </button>
            <button type="button" onClick={() => toggle("night")}>
              {hud.night ? <Sun size={15} /> : <Moon size={15} />}
              {hud.night ? "Día" : "Noche"}
            </button>
            <button type="button" className={hud.showSeats ? "active" : ""} onClick={() => toggle("showSeats")}>
              <Sofa size={15} />
              Asientos
            </button>
            <button type="button" onClick={() => void (window as unknown as { __eyedRoomsFullscreen?: () => void }).__eyedRoomsFullscreen?.()}>
              <Maximize2 size={15} />
              Pantalla
            </button>
          </div>
        </div>
      </section>

      <aside className="rooms-sidebar">
        <div className="panel rooms-side-card rooms-call-card">
          <div className="heading">Llamada Discord</div>
          <p className="rooms-hint">
            {hud.inVoice
              ? `Detectado: estás en #${hud.channelName}. Silenciar aquí mutea de verdad en Discord.`
              : "Entra a un canal de voz: el botón Silenciar aplicará mute de servidor en Discord."}
          </p>
          <div className="rooms-call-controls">
            <button
              type="button"
              className={hud.micOn ? "rooms-call-mic" : "rooms-call-mic is-muted"}
              onClick={() => void toggleMic()}
              disabled={hud.muteBusy}
            >
              {hud.micOn ? <Mic size={18} /> : <MicOff size={18} />}
              <span>{hud.micOn ? "Silenciar en Discord" : "Activar mic Discord"}</span>
              <small>
                {selfMuteLock.current
                  ? "Muteado a mano en Discord"
                  : hud.micOn
                    ? "Afecta el canal de voz"
                    : "Mute de servidor activo"}
              </small>
            </button>
            {discordVoiceUrl ? (
              <a className="discord-button rooms-voice-link" href={discordVoiceUrl} target="_blank" rel="noreferrer">
                <Headphones size={16} />
                {hud.inVoice ? "Abrir Discord" : "Unirme al canal"}
                <ExternalLink size={14} />
              </a>
            ) : null}
          </div>
        </div>

        <div className="panel rooms-side-card">
          <div className="heading">Explorar la casa</div>
          <div className="rooms-zones">
            {roomMap.zones.map((zone) => (
              <button
                type="button"
                key={zone.id}
                className={hud.zoneName === zone.name ? "active" : ""}
                onClick={() => goZone(zone.id)}
              >
                <span>{zone.name}</span>
                <small>↗</small>
              </button>
            ))}
          </div>
          {hud.nearby.length ? (
            <div className="rooms-nearby">
              <div className="rooms-nearby-title">Cerca de ti</div>
              {hud.nearby.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => (window as unknown as { __eyedRoomsInteract?: (id?: string) => void }).__eyedRoomsInteract?.(action.id)}
                >
                  {action.label}
                </button>
              ))}
            </div>
          ) : null}
          <p className="rooms-hint">
            WASD · clic · E interactuar · N noche · F pantalla completa · ◆ objetos · + asientos · cama doble con dos plazas.
          </p>
        </div>

        <div className="panel rooms-side-card">
          <div className="heading">En la casa · {hud.peerCount}</div>
          <div className="rooms-people">
            <div className={`rooms-person ${hud.speaking ? "speaking" : ""} ${hud.micOn ? "" : "is-muted"}`}>
              <div className="rooms-dot" style={{ backgroundImage: viewer.image ? `url(${viewer.image})` : undefined }}>
                {!viewer.image ? viewer.name[0]?.toUpperCase() : null}
              </div>
              <div className="rooms-person-meta">
                <strong>{viewer.name}</strong>
                <small>
                  Tú · {hud.zoneName}
                  {hud.inVoice ? ` · #${hud.channelName}` : ""}
                  {hud.speaking ? " · hablando" : ""}
                  {!hud.micOn ? " · silenciado" : ""}
                </small>
              </div>
              <button
                type="button"
                className={`rooms-peer-mute ${hud.micOn ? "" : "active"}`}
                onClick={() => void toggleMic()}
                aria-label={hud.micOn ? "Silenciarte en Discord" : "Activar mic en Discord"}
              >
                {hud.micOn ? <Mic size={14} /> : <MicOff size={14} />}
              </button>
            </div>
            {peersUi.map((peer) => {
              const locallyMuted = Boolean(mutedPeers[peer.userId]);
              const showSpeaking = peer.speaking && !locallyMuted;
              return (
                <div
                  className={`rooms-person ${showSpeaking ? "speaking" : ""} ${locallyMuted || !peer.micOn ? "is-muted" : ""}`}
                  key={peer.userId}
                >
                  <div className="rooms-dot" style={{ backgroundImage: peer.avatarUrl ? `url(${peer.avatarUrl})` : undefined }}>
                    {!peer.avatarUrl ? peer.displayName[0]?.toUpperCase() : null}
                  </div>
                  <div className="rooms-person-meta">
                    <strong>{peer.displayName}</strong>
                    <small>
                      {peer.inVoice ? `#${peer.channelName || "voz"}` : (peer.zoneId || "casa")}
                      {peer.voiceOnly ? " · solo Discord" : ""}
                      {showSpeaking ? " · hablando" : ""}
                      {!peer.micOn || peer.discordMuted ? " · mute" : ""}
                      {locallyMuted ? " · oculto" : ""}
                    </small>
                  </div>
                  <button
                    type="button"
                    className={`rooms-peer-mute ${locallyMuted ? "active" : ""}`}
                    onClick={() => togglePeerMute(peer.userId)}
                    aria-label={locallyMuted ? `Mostrar anillo de ${peer.displayName}` : `Ocultar anillo de ${peer.displayName}`}
                    title="Ocultar/mostrar su anillo en tu vista"
                  >
                    {locallyMuted ? <MicOff size={14} /> : <Mic size={14} />}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </aside>
    </div>
  );
}
