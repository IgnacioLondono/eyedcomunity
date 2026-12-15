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
} from "lucide-react";
import {
  ROOM_ASSETS,
  ROOM_DESTINATIONS,
  ROOM_ID,
  listSeats,
  roomMap,
  zoneAt,
} from "@/lib/rooms/map";
import type { CommunityVoiceMember, RoomPresencePeer, RoomSeat } from "@/lib/rooms/types";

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

const POS_SYNC_MS = 160;
const HTTP_BACKUP_MS = 2500;
const VOICE_SYNC_MS = 2800;
const PEER_LERP = 16;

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
  const stateRef = useRef({
    x: roomMap.spawn.x,
    y: roomMap.spawn.y,
    facing: 1 as 1 | -1,
    sitting: null as LocalSeat | null,
    route: [] as Array<{ x: number; y: number }>,
    onArrive: null as null | (() => void),
    keys: {} as Record<string, boolean>,
    night: false,
    showSeats: true,
    micOn: true,
    speaking: false,
    peers: [] as LivePeer[],
    wsReady: false,
    status: "Haz clic en el mapa para caminar.",
    zoneName: "Recibidor",
  });
  const [hud, setHud] = useState({
    zoneName: "Recibidor",
    status: "Haz clic en el mapa para caminar.",
    night: false,
    showSeats: true,
    micOn: true,
    speaking: false,
    peerCount: 1,
    inVoice: false,
    channelName: null as string | null,
    liveCount: 0,
  });
  const [peersUi, setPeersUi] = useState<RoomPresencePeer[]>([]);
  const [mutedPeers, setMutedPeers] = useState<Record<string, boolean>>({});
  const discordMuteLock = useRef(false);

  const seats = useMemo(() => listSeats(roomMap), []);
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

    const step = 10;
    const nx = 134;
    const ny = 90;
    const ox = 35;
    const oy = 35;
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

    const taken = (seat: LocalSeat) => {
      const s = stateRef.current;
      if (s.sitting?.key === seat.key) return true;
      return s.peers.some((peer) => peer.seatKey === seat.key || (peer.sitting && Math.hypot(peer.x - seat.x, peer.y - seat.y) < 12));
    };

    const say = (text: string) => {
      stateRef.current.status = text;
      setHud((current) => ({ ...current, status: text }));
    };

    const stand = () => {
      const s = stateRef.current;
      if (!s.sitting) return;
      const q = pt(nearest(s.sitting.ax, s.sitting.ay));
      s.x = q.x;
      s.y = q.y;
      s.sitting = null;
      say("Te has levantado.");
    };

    const go = (x: number, y: number, cb: null | (() => void) = null) => {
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
      say(cb ? "Acercándote al asiento…" : "Caminando…");
    };

    const sit = (seat: LocalSeat) => {
      if (taken(seat) && stateRef.current.sitting?.key !== seat.key) {
        say("Ese asiento está ocupado.");
        return;
      }
      go(seat.ax, seat.ay, () => {
        stateRef.current.x = seat.x;
        stateRef.current.y = seat.y;
        stateRef.current.sitting = seat;
        say(`Sentado: ${seat.label} · E para levantarte.`);
      });
    };

    const interact = () => {
      if (stateRef.current.sitting) {
        stand();
        return;
      }
      const nearby = seats
        .filter((seat) => !taken(seat))
        .sort((a, b) => Math.hypot(a.ax - stateRef.current.x, a.ay - stateRef.current.y) - Math.hypot(b.ax - stateRef.current.x, b.ay - stateRef.current.y));
      if (nearby.length && Math.hypot(nearby[0].ax - stateRef.current.x, nearby[0].ay - stateRef.current.y) < 120) {
        sit(nearby[0]);
      } else {
        say("Acércate a un asiento libre.");
      }
    };

    const move = (dx: number, dy: number, dt: number) => {
      stand();
      stateRef.current.route = [];
      stateRef.current.onArrive = null;
      if (dx !== 0) stateRef.current.facing = dx > 0 ? 1 : -1;
      const speed = 185 * dt / (Math.hypot(dx, dy) || 1);
      const X = stateRef.current.x + dx * speed;
      const Y = stateRef.current.y + dy * speed;
      if (free(X, stateRef.current.y)) stateRef.current.x = X;
      if (free(stateRef.current.x, Y)) stateRef.current.y = Y;
    };

    const pointerDown = (event: PointerEvent) => {
      canvas.focus();
      const rect = canvas.getBoundingClientRect();
      const x = (event.clientX - rect.left) * roomMap.width / rect.width;
      const y = (event.clientY - rect.top) * roomMap.height / rect.height;
      const object = roomMap.objects.find((item) => (
        item.seats?.length
        && x >= item.x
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
      } else {
        go(x, y);
      }
    };

    const setSpeaking = (value: boolean) => {
      stateRef.current.speaking = value;
      setHud((current) => (current.speaking === value ? current : { ...current, speaking: value }));
    };
    const keyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "e", " "].includes(key)) {
        event.preventDefault();
        if (key === "e" && !event.repeat) interact();
        else if (key === " ") setSpeaking(stateRef.current.micOn);
        else stateRef.current.keys[key] = true;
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
      },
      time: number,
    ) => {
      const body = peer.sitting ? sittingImg : standing;
      ctx.save();
      ctx.translate(peer.x, peer.y);
      ctx.scale(peer.facing, 1);
      if (body.complete && body.naturalWidth) {
        ctx.drawImage(body, -22, -43, 44, 51);
      } else {
        circle(0, -15, 13, "#b49edc");
      }
      ctx.restore();

      const headY = peer.sitting ? -28 : -34;
      const avatar = getAvatar(peer.image);
      if (avatar?.complete && avatar.naturalWidth) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(peer.x, peer.y + headY, 14, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(avatar, peer.x - 14, peer.y + headY - 14, 28, 28);
        ctx.restore();
        circle(peer.x, peer.y + headY, 14, "transparent", "rgba(255,255,255,.55)", 1.5);
      } else {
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

    let last = 0;
    let raf = 0;
    const loop = (time: number) => {
      const dt = Math.min((time - last) / 1000, 0.04) || 0;
      last = time;
      const s = stateRef.current;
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

      ctx.clearRect(0, 0, roomMap.width, roomMap.height);
      if (house.complete && house.naturalWidth) {
        ctx.drawImage(house, 0, 0, roomMap.width, roomMap.height);
      } else {
        ctx.fillStyle = "#678862";
        ctx.fillRect(0, 0, roomMap.width, roomMap.height);
      }
      if (s.night) {
        ctx.fillStyle = "#17223e65";
        ctx.fillRect(0, 0, roomMap.width, roomMap.height);
      }
      if (s.showSeats) {
        for (const seat of seats) {
          if (!taken(seat) && s.sitting?.key !== seat.key) {
            circle(seat.x, seat.y, 8, "#f7f0ffb0", "#69578c");
            ctx.fillStyle = "#69578c";
            ctx.font = "bold 13px system-ui";
            ctx.textAlign = "center";
            ctx.fillText("+", seat.x, seat.y + 4);
          }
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
        })),
        {
          x: s.x,
          y: s.y,
          facing: s.facing,
          sitting: Boolean(s.sitting),
          speaking: s.speaking,
          micOn: s.micOn,
          name: viewer.name,
          image: viewer.image,
          self: true,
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
    (window as unknown as { __eyedRoomsInteract?: () => void }).__eyedRoomsInteract = interact;

    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", pointerDown);
      canvas.removeEventListener("keydown", keyDown);
      canvas.removeEventListener("keyup", keyUp);
      delete (window as unknown as { __eyedRoomsGo?: unknown }).__eyedRoomsGo;
      delete (window as unknown as { __eyedRoomsInteract?: unknown }).__eyedRoomsInteract;
    };
  }, [obstacles, seats, viewer.image, viewer.name]);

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
      return {
        roomId: ROOM_ID,
        x: Math.round(s.x * 10) / 10,
        y: Math.round(s.y * 10) / 10,
        facing: s.facing,
        sitting: Boolean(s.sitting),
        seatKey: s.sitting?.key || null,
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
        discordMuteLock.current = discordMuted;
        if (discordMuted) {
          stateRef.current.micOn = false;
          stateRef.current.speaking = false;
        }
      } else {
        discordMuteLock.current = false;
      }

      // Integra fantasmas de Discord sin pisar peers web/WS.
      let next = stateRef.current.peers.filter((peer) => !peer.voiceOnly || data.peers.some((item) => item.userId === peer.userId));
      for (const peer of data.peers) {
        if (!peer.voiceOnly) {
          // Actualiza mute/voz de quien ya está en la casa.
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
        if (stateRef.current.wsReady) {
          // Con WS, HTTP solo persiste; no pisa posiciones fluidas.
          return;
        }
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
        applyVoice(await response.json() as PresenceResponse);
      } catch {
        /* ignore */
      } finally {
        voiceInFlight = false;
      }
    };

    const sendMove = () => {
      if (cancelled) return;
      const payload = { type: "rooms.move", ...movePayload() };
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(payload));
        return;
      }
      // Sin WS: el backup HTTP se encarga.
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
        socket.onopen = () => {
          stateRef.current.wsReady = true;
          sendMove();
        };
        socket.onmessage = (event) => {
          let message: {
            type?: string;
            peers?: RoomPresencePeer[];
            peer?: RoomPresencePeer;
            userId?: string;
          };
          try {
            message = JSON.parse(String(event.data));
          } catch {
            return;
          }
          if (message.type === "rooms.snapshot" && Array.isArray(message.peers)) {
            let next: LivePeer[] = [];
            for (const peer of message.peers) next = upsertLivePeer(next, peer);
            // Conserva fantasmas Discord.
            for (const peer of stateRef.current.peers) {
              if (peer.voiceOnly && !next.some((item) => item.userId === peer.userId)) {
                next = upsertLivePeer(next, peer);
              }
            }
            stateRef.current.peers = next;
            publishUiPeers();
          }
          if (message.type === "rooms.peer" && message.peer) {
            stateRef.current.peers = upsertLivePeer(stateRef.current.peers, message.peer);
            publishUiPeers();
          }
          if (message.type === "rooms.leave" && message.userId) {
            stateRef.current.peers = stateRef.current.peers.filter((peer) => peer.userId !== message.userId || peer.voiceOnly);
            publishUiPeers();
          }
        };
        socket.onclose = () => {
          stateRef.current.wsReady = false;
          if (!cancelled) retryTimer = window.setTimeout(() => void connectWs(), 2000);
        };
        socket.onerror = () => socket?.close();
      } catch {
        stateRef.current.wsReady = false;
        if (!cancelled) retryTimer = window.setTimeout(() => void connectWs(), 4000);
      }
    };

    void syncHttp();
    void syncVoice();
    void connectWs();
    moveTimer = window.setInterval(sendMove, POS_SYNC_MS);
    httpTimer = window.setInterval(() => void syncHttp(), HTTP_BACKUP_MS);
    voiceTimer = window.setInterval(() => void syncVoice(), VOICE_SYNC_MS);

    const leave = () => {
      try { socket?.close(); } catch { /* ignore */ }
      void fetch(`/api/rooms/presence?roomId=${encodeURIComponent(ROOM_ID)}`, {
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

  function toggle(key: "night" | "showSeats" | "micOn") {
    const s = stateRef.current;
    if (key === "micOn" && discordMuteLock.current && !s.micOn) {
      setHud((current) => ({
        ...current,
        status: "Sigues muteado en Discord · desactiva el mute allí para encender el anillo.",
      }));
      return;
    }
    s[key] = !s[key];
    if (key === "micOn" && !s.micOn) s.speaking = false;
    setHud((current) => ({
      ...current,
      night: s.night,
      showSeats: s.showSeats,
      micOn: s.micOn,
      speaking: s.speaking && s.micOn,
      status: key === "micOn"
        ? (s.micOn ? "Micrófono activado · el anillo se enciende al hablar (Espacio)." : "Te silenciaste · anillo apagado para los demás.")
        : current.status,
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

  function goZone(zoneId: string) {
    const target = ROOM_DESTINATIONS[zoneId];
    if (!target) return;
    (window as unknown as { __eyedRoomsGo?: (x: number, y: number) => void }).__eyedRoomsGo?.(...target);
    canvasRef.current?.focus();
  }

  return (
    <div className="rooms-layout">
      <section className="rooms-stage panel">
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
              <span>Entra a un canal de voz y aquí aparecerás con el resto del canal</span>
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
          aria-label="Casa virtual Eyed Rooms"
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
              onClick={() => toggle("micOn")}
              aria-pressed={!hud.micOn}
              title={hud.micOn ? "Silenciar (anillo apagado)" : "Activar micrófono visual"}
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
          </div>
        </div>
      </section>

      <aside className="rooms-sidebar">
        <div className="panel rooms-side-card rooms-call-card">
          <div className="heading">Llamada Discord</div>
          <p className="rooms-hint">
            {hud.inVoice
              ? `Detectado: estás en #${hud.channelName}. Quienes compartan ese canal salen en el mapa.`
              : "El audio real va por Discord. Entra a un canal de voz para que Rooms te detecte a ti y a los demás."}
          </p>
          <div className="rooms-call-controls">
            <button
              type="button"
              className={hud.micOn ? "rooms-call-mic" : "rooms-call-mic is-muted"}
              onClick={() => toggle("micOn")}
            >
              {hud.micOn ? <Mic size={18} /> : <MicOff size={18} />}
              <span>{hud.micOn ? "Silenciar anillo" : "Activar anillo"}</span>
              <small>
                {discordMuteLock.current
                  ? "Muteado en Discord"
                  : hud.micOn
                    ? "Espacio = hablando"
                    : "Anillo apagado para todos"}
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
          <p className="rooms-hint">
            WASD / flechas · clic en el suelo · clic en un asiento · E para sentarte o levantarte · mantén Espacio para encender el anillo.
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
                onClick={() => toggle("micOn")}
                aria-label={hud.micOn ? "Silenciarte" : "Activar mic"}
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
