import type { RoomFacing, RoomInteraction, RoomLight, RoomObject, RoomSeat } from "./types";

type DrawCtx = CanvasRenderingContext2D;

export type FxAction = RoomInteraction & { object: RoomObject };

export function circle(
  ctx: DrawCtx,
  x: number,
  y: number,
  r: number,
  fill: string,
  stroke?: string,
  lineWidth = 2,
) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function box(ctx: DrawCtx, x: number, y: number, w: number, h: number, r: number, fill: string) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

function oval(ctx: DrawCtx, x: number, y: number, rx: number, ry: number, fill: string) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

export function clipLight(
  ctx: DrawCtx,
  light: RoomLight,
  mapWidth: number,
  mapHeight: number,
) {
  ctx.beginPath();
  if (light.type === "ceiling" && light.clip) {
    ctx.rect(...light.clip);
    ctx.clip();
    return;
  }
  // Faroles: iluminan el exterior (restan el interior de la casa).
  ctx.rect(0, 0, mapWidth, mapHeight);
  ctx.rect(160, 58, 1080, 510);
  ctx.rect(1240, 334, 260, 234);
  ctx.clip("evenodd");
}

export function rebuildLightingMask(
  maskCtx: DrawCtx,
  lights: RoomLight[],
  lightState: Record<string, boolean>,
  mapWidth: number,
  mapHeight: number,
) {
  maskCtx.globalCompositeOperation = "source-over";
  maskCtx.clearRect(0, 0, mapWidth, mapHeight);
  maskCtx.fillStyle = "rgba(10,17,42,.79)";
  maskCtx.fillRect(0, 0, mapWidth, mapHeight);
  maskCtx.globalCompositeOperation = "destination-out";
  for (const light of lights) {
    if (!lightState[light.id]) continue;
    maskCtx.save();
    clipLight(maskCtx, light, mapWidth, mapHeight);
    const gradient = maskCtx.createRadialGradient(light.x, light.y, 0, light.x, light.y, light.radius);
    gradient.addColorStop(0, "rgba(0,0,0,.98)");
    gradient.addColorStop(0.48, "rgba(0,0,0,.88)");
    gradient.addColorStop(1, "rgba(0,0,0,0)");
    maskCtx.fillStyle = gradient;
    maskCtx.fillRect(light.x - light.radius, light.y - light.radius, light.radius * 2, light.radius * 2);
    maskCtx.restore();
  }
  maskCtx.globalCompositeOperation = "source-over";
}

export function drawNightLighting(
  ctx: DrawCtx,
  mask: HTMLCanvasElement,
  lights: RoomLight[],
  lightState: Record<string, boolean>,
  mapWidth: number,
  mapHeight: number,
) {
  ctx.drawImage(mask, 0, 0);
  for (const light of lights) {
    if (!lightState[light.id]) continue;
    ctx.save();
    clipLight(ctx, light, mapWidth, mapHeight);
    ctx.globalCompositeOperation = "screen";
    const gradient = ctx.createRadialGradient(light.x, light.y, 0, light.x, light.y, light.radius);
    gradient.addColorStop(0, `${light.color}38`);
    gradient.addColorStop(0.5, `${light.color}18`);
    gradient.addColorStop(1, `${light.color}00`);
    ctx.fillStyle = gradient;
    ctx.fillRect(light.x - light.radius, light.y - light.radius, light.radius * 2, light.radius * 2);
    ctx.restore();
  }
  ctx.globalCompositeOperation = "source-over";
}

export function drawFixtures(
  ctx: DrawCtx,
  lights: RoomLight[],
  lightState: Record<string, boolean>,
  showMarkers: boolean,
) {
  for (const light of lights) {
    const on = lightState[light.id];
    if (light.type === "lantern") {
      ctx.save();
      ctx.translate(light.x, light.y);
      ctx.fillStyle = "#1e283b";
      ctx.beginPath();
      ctx.ellipse(0, 7, 10, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-2, -15, 4, 22);
      ctx.fillStyle = "#333849";
      ctx.fillRect(-7, -23, 14, 14);
      ctx.fillStyle = on ? "#ffe6aa" : "#727a83";
      ctx.fillRect(-4, -20, 8, 9);
      ctx.fillStyle = "#252b39";
      ctx.beginPath();
      ctx.moveTo(-10, -23);
      ctx.lineTo(0, -30);
      ctx.lineTo(10, -23);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else {
      ctx.save();
      ctx.globalAlpha = showMarkers ? 1 : 0.55;
      circle(ctx, light.x, light.y, 8, on ? "#fff0c2" : "#51556a", "#696173");
      ctx.restore();
    }
  }
}

export function drawObjectEffects(
  ctx: DrawCtx,
  actions: FxAction[],
  toggles: Record<string, boolean>,
  activeModeIds: string[],
  time: number,
) {
  const active = new Set(activeModeIds.filter(Boolean));
  for (const action of actions) {
    const object = action.object;
    const kind = action.kind;
    if (toggles[action.id]) {
      if (kind === "tv" || kind === "computer") {
        const x = object.x + 9;
        const y = object.y + 4;
        const w = object.w - 18;
        const h = Math.min(object.h * 0.55, 37);
        if (kind === "tv") {
          ctx.fillStyle = "#5986c9";
          ctx.fillRect(x, y, w, 10);
          ctx.fillStyle = "#d9d8ff";
          ctx.fillRect(x + 9, y + 3, w * 0.45, 3);
        } else {
          ctx.fillStyle = "#22466e";
          ctx.beginPath();
          ctx.roundRect(x, y, w, h, 4);
          ctx.fill();
          ctx.fillStyle = "#97e5ee";
          ctx.fillRect(x + 7, y + 8, w * 0.38, 4);
          ctx.fillStyle = "#bfa0ff";
          ctx.fillRect(x + 7, y + 17, w * 0.66, 4);
          ctx.fillStyle = "#83e5bb";
          ctx.fillRect(x + 7, y + 26, w * 0.25, 3);
        }
      } else if (kind === "fridge") {
        ctx.fillStyle = "#edf4ed";
        ctx.fillRect(object.x + 5, object.y + 5, object.w - 10, object.h - 10);
        for (let i = 0; i < 3; i += 1) {
          ctx.fillStyle = ["#dbab73", "#87a791", "#d29696"][i];
          ctx.fillRect(object.x + 13 + i * 18, object.y + 18, 12, 18);
        }
        ctx.strokeStyle = "#869390";
        ctx.lineWidth = 2;
        ctx.strokeRect(object.x + 5, object.y + 5, object.w - 10, object.h - 10);
      } else if (kind === "fountain") {
        for (let i = 0; i < 8; i += 1) {
          const f = (time * 0.001 + i / 8) % 1;
          circle(
            ctx,
            action.x + Math.cos(i) * f * 27,
            action.y - Math.sin(f * Math.PI) * 22,
            2.5,
            "#e4fcff",
          );
        }
      }
    }

    if (active.has(action.id) && ["cook", "grill", "water", "wash"].includes(kind)) {
      for (let i = 0; i < 5; i += 1) {
        const f = (time * 0.001 + i / 5) % 1;
        const x = action.x + Math.sin(i) * 12;
        const y = action.y - 15 - f * 37;
        if (kind === "water" || kind === "wash") circle(ctx, x, y, 3, "#baf1ff");
        else circle(ctx, x, y, 4 + f * 3, `rgba(255,240,218,${1 - f})`);
      }
    }
  }
}

export function drawSleepAvatar(
  ctx: DrawCtx,
  x: number,
  y: number,
  name: string,
  self: boolean,
  time: number,
  avatarImage?: CanvasImageSource | null,
) {
  const cover = self ? "#a893cc" : "#9b85bf";
  const pillow = "#e8dff6";
  ctx.save();
  ctx.translate(x, y);
  // Sombra suave bajo la cama
  oval(ctx, 0, 10, 28, 8, "#25313c33");
  // Almohada + manta horizontal (cabeza al norte), tamaño de media plaza.
  ctx.fillStyle = pillow;
  ctx.beginPath();
  ctx.roundRect(-18, -18, 36, 14, 5);
  ctx.fill();
  ctx.fillStyle = cover;
  ctx.beginPath();
  ctx.roundRect(-22, -6, 44, 34, 8);
  ctx.fill();
  ctx.strokeStyle = "#d9c8ec";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  // Cabeza / foto Discord
  const headY = -22;
  if (avatarImage) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, headY, 11, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(avatarImage, -11, headY - 11, 22, 22);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(0, headY, 11, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255,255,255,.55)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
  } else {
    circle(ctx, 0, headY, 11, "#d8ae98", "#eee5ee", 1.4);
  }
  // Zzz
  ctx.fillStyle = "#f7edff";
  ctx.font = "bold 13px system-ui";
  ctx.textAlign = "left";
  ctx.fillText("Z z", 14, headY - 8 + Math.sin(time * 0.003) * 2);
  // Nombre encima, no sobre la manta
  const label = self ? `${name} · tú` : name;
  ctx.font = "bold 11px system-ui";
  const width = ctx.measureText(label).width + 10;
  ctx.fillStyle = "#231c32e8";
  ctx.beginPath();
  ctx.roundRect(-width / 2, headY - 28, width, 15, 5);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.fillText(label, 0, headY - 17);
  ctx.restore();
}

export function drawDirectionalAvatar(
  ctx: DrawCtx,
  opts: {
    x: number;
    y: number;
    facing: RoomFacing;
    seated: boolean;
    walking: boolean;
    recline: boolean;
    self: boolean;
    color?: string;
    time: number;
  },
) {
  const f = opts.facing;
  const col = opts.color || (opts.self ? "#7254b1" : "#80b5d9");
  const skin = "#d8ae98";
  const hair = "#403049";
  ctx.save();
  ctx.translate(opts.x, opts.y);

  if (opts.recline) {
    oval(ctx, 0, 2, 26, 11, "#25313c44");
    box(ctx, -15, -9, 25, 18, 7, col);
    box(ctx, 8, -8, 17, 6, 3, "#40374f");
    box(ctx, 8, 2, 17, 6, 3, "#40374f");
    oval(ctx, -18, 0, 10, 10, skin);
    oval(ctx, -23, -2, 6, 9, hair);
    circle(ctx, -17, -3, 1.4, hair);
    circle(ctx, -17, 3, 1.4, hair);
    ctx.restore();
    return;
  }

  oval(ctx, 0, 5, 15, 6, "#25313c44");
  const stride = opts.walking ? Math.sin(opts.time * 0.015) * 4 : 0;
  if (opts.seated) {
    if (f === "N") {
      box(ctx, -9, -2, 7, 8, 3, "#40374f");
      box(ctx, 2, -2, 7, 8, 3, "#40374f");
    } else if (f === "E" || f === "W") {
      const sign = f === "E" ? 1 : -1;
      box(ctx, sign === 1 ? 4 : -15, -1, 11, 6, 3, "#40374f");
      box(ctx, sign === 1 ? 5 : -16, 5, 11, 5, 3, "#40374f");
    } else {
      box(ctx, -11, 2, 10, 7, 3, "#40374f");
      box(ctx, 1, 2, 10, 7, 3, "#40374f");
    }
  } else {
    box(ctx, -9, 1 + stride, 7, 10, 3, "#40374f");
    box(ctx, 2, 1 - stride, 7, 10, 3, "#40374f");
  }

  box(ctx, -10, -16, 20, 23, 7, col);
  box(ctx, -14, -14, 7, 15, 4, col);
  box(ctx, 7, -14, 7, 15, 4, col);
  oval(ctx, 0, -24, 12, 12, skin);

  if (f === "N") {
    oval(ctx, 0, -25, 12, 12, hair);
    box(ctx, -9, -17, 18, 4, 2, hair);
    box(ctx, -8, -11, 16, 3, 2, "#d4baf1");
  } else if (f === "E" || f === "W") {
    const sign = f === "E" ? 1 : -1;
    oval(ctx, -sign * 4, -28, 9, 10, hair);
    oval(ctx, -sign * 6, -21, 5, 7, hair);
    oval(ctx, sign * 10, -23, 3, 3, skin);
    circle(ctx, sign * 6, -25, 1.5, hair);
  } else {
    oval(ctx, 0, -30, 12, 7, hair);
    circle(ctx, -4, -23, 1.5, hair);
    circle(ctx, 4, -23, 1.5, hair);
  }
  ctx.restore();
}

export function drawModeFx(
  ctx: DrawCtx,
  x: number,
  y: number,
  kind: string | null | undefined,
  time: number,
) {
  if (!kind || !["bath", "shower", "swim"].includes(kind)) return;
  for (let i = 0; i < 5; i += 1) {
    const xx = x - 18 + i * 9;
    const yy = y + Math.sin(time * 0.007 + i) * 5;
    circle(ctx, xx, yy, 3, "#e1fbfaac");
  }
  if (kind === "shower") {
    ctx.strokeStyle = "#bdf4ff";
    ctx.lineWidth = 2;
    for (let i = 0; i < 5; i += 1) {
      const yy = y - 30 + ((time * 0.1 + i * 14) % 40);
      ctx.beginPath();
      ctx.moveTo(x - 17 + i * 8, yy);
      ctx.lineTo(x - 19 + i * 8, yy + 8);
      ctx.stroke();
    }
  }
}

export function drawToiletPrivacy(ctx: DrawCtx, x: number, y: number) {
  ctx.fillStyle = "#dfd8ea";
  ctx.beginPath();
  ctx.roundRect(x - 22, y - 27, 44, 47, 8);
  ctx.fill();
  ctx.fillStyle = "#706080";
  ctx.font = "bold 17px system-ui";
  ctx.textAlign = "center";
  ctx.fillText("•••", x, y - 1);
}

export function drawInteractionMarkers(
  ctx: DrawCtx,
  actions: FxAction[],
  seats: Array<RoomSeat & { key: string }>,
  takenAction: (action: FxAction) => boolean,
  takenSeat: (seat: RoomSeat & { key: string }) => boolean,
  activeActionId: string | null,
  activeSeatKey: string | null,
) {
  for (const action of actions) {
    if (takenAction(action) && activeActionId !== action.id) continue;
    if (action.kind === "sleep") {
      circle(ctx, action.x, action.y + 24, 9, "#41355cdd", "#eee0fc");
      ctx.fillStyle = "#fff";
      ctx.font = "bold 12px system-ui";
      ctx.textAlign = "center";
      ctx.fillText("Z", action.x, action.y + 28);
      continue;
    }
    const object = action.object;
    circle(ctx, object.x + object.w - 4, object.y + 5, 10, "#41355cdd", "#eee0fc");
    ctx.fillStyle = "#fff";
    ctx.font = "bold 13px system-ui";
    ctx.textAlign = "center";
    ctx.fillText("◆", object.x + object.w - 4, object.y + 9);
  }
  for (const seat of seats) {
    if (takenSeat(seat) || seat.key === activeSeatKey) continue;
    circle(ctx, seat.x, seat.y, 8, "#f7f0ffb0", "#69578c");
    ctx.fillStyle = "#69578c";
    ctx.font = "bold 13px system-ui";
    ctx.textAlign = "center";
    ctx.fillText("+", seat.x, seat.y + 4);
  }
}

export function buildFxActions(objects: RoomObject[]): FxAction[] {
  const actions: FxAction[] = [];
  for (const object of objects) {
    if (!object.interaction) continue;
    const base = object.interaction;
    if (base.slots?.length) {
      for (const slot of base.slots) {
        actions.push({
          ...base,
          id: slot.id,
          label: slot.label,
          x: slot.x,
          y: slot.y,
          ax: slot.ax,
          ay: slot.ay,
          capacity: 1,
          slots: undefined,
          object,
        });
      }
    } else {
      actions.push({ ...base, object });
    }
  }
  return actions;
}
