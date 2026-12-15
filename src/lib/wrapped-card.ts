export type WrappedCardInput = {
  year: number;
  displayName: string;
  avatarUrl?: string | null;
  messages: number;
  voiceHours: number;
  activeDays: number;
  rank: number | null;
  xpEarned: number;
  level: number;
  lifetimeXp: number;
  personaName: string;
};

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function format(value: number) {
  return value.toLocaleString("es");
}

function drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, alpha: number) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = "#e8d9ff";
  ctx.beginPath();
  ctx.arc(x, y, size, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

async function loadAvatar(url: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!url) return null;
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

function drawAvatar(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  cx: number,
  cy: number,
  radius: number,
  level: number,
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 8, 0, Math.PI * 2);
  const ring = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  ring.addColorStop(0, "#b28bff");
  ring.addColorStop(1, "#55d8e8");
  ctx.fillStyle = ring;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  if (image) {
    ctx.drawImage(image, cx - radius, cy - radius, radius * 2, radius * 2);
  } else {
    const fallback = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
    fallback.addColorStop(0, "#5f438f");
    fallback.addColorStop(1, "#242030");
    ctx.fillStyle = fallback;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  }
  ctx.restore();

  ctx.fillStyle = "#120e1b";
  roundRect(ctx, cx - 54, cy + radius - 18, 108, 36, 18);
  ctx.fill();
  ctx.strokeStyle = "rgba(178,139,255,0.55)";
  ctx.lineWidth = 1.5;
  roundRect(ctx, cx - 54, cy + radius - 18, 108, 36, 18);
  ctx.stroke();
  ctx.fillStyle = "#f2eaff";
  ctx.font = "700 18px Inter, Segoe UI, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(`Nivel ${level}`, cx, cy + radius + 6);
  ctx.textAlign = "left";
}

export async function renderWrappedCard(input: WrappedCardInput): Promise<HTMLCanvasElement> {
  const width = 1080;
  const height = 1440;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No se pudo crear la captura");

  const background = ctx.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, "#140c22");
  background.addColorStop(0.4, "#09070f");
  background.addColorStop(1, "#15101f");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  const bloomA = ctx.createRadialGradient(220, 180, 20, 220, 180, 420);
  bloomA.addColorStop(0, "rgba(157,108,255,0.42)");
  bloomA.addColorStop(1, "rgba(157,108,255,0)");
  ctx.fillStyle = bloomA;
  ctx.fillRect(0, 0, width, height);

  const bloomB = ctx.createRadialGradient(860, 1180, 30, 860, 1180, 480);
  bloomB.addColorStop(0, "rgba(85,216,232,0.2)");
  bloomB.addColorStop(1, "rgba(85,216,232,0)");
  ctx.fillStyle = bloomB;
  ctx.fillRect(0, 0, width, height);

  for (let i = 0; i < 34; i += 1) {
    drawStar(
      ctx,
      70 + ((i * 149) % (width - 140)),
      80 + ((i * 113) % (height - 160)),
      i % 5 === 0 ? 2.6 : 1.3,
      i % 3 === 0 ? 0.42 : 0.18,
    );
  }

  ctx.fillStyle = "rgba(10,8,16,0.62)";
  roundRect(ctx, 48, 48, width - 96, height - 96, 52);
  ctx.fill();
  ctx.strokeStyle = "rgba(192,168,238,0.24)";
  ctx.lineWidth = 2;
  roundRect(ctx, 48, 48, width - 96, height - 96, 52);
  ctx.stroke();

  ctx.fillStyle = "rgba(157,108,255,0.16)";
  roundRect(ctx, 96, 96, 300, 52, 999);
  ctx.fill();
  ctx.fillStyle = "#e4d7ff";
  ctx.font = "700 24px Georgia, 'Times New Roman', serif";
  ctx.fillText("EYED WRAPPED", 124, 130);
  ctx.fillStyle = "#8d839b";
  ctx.font = "600 22px Inter, Segoe UI, sans-serif";
  ctx.fillText(String(input.year), 340, 130);

  const avatar = await loadAvatar(input.avatarUrl);
  drawAvatar(ctx, avatar, width / 2, 290, 92, input.level);

  ctx.fillStyle = "#ffffff";
  ctx.font = "700 64px Georgia, 'Times New Roman', serif";
  ctx.textAlign = "center";
  const titleLines = wrapText(ctx, `El año de ${input.displayName}`, width - 200);
  titleLines.slice(0, 2).forEach((line, index) => {
    ctx.fillText(line, width / 2, 460 + index * 74);
  });
  ctx.fillStyle = "#c4b0ef";
  ctx.font = "600 28px Inter, Segoe UI, sans-serif";
  ctx.fillText(input.personaName, width / 2, 460 + titleLines.slice(0, 2).length * 74 + 18);
  ctx.textAlign = "left";

  const cards = [
    { label: "Mensajes", value: format(input.messages), accent: "#9d6cff" },
    { label: "Horas en voz", value: String(input.voiceHours), accent: "#55d8e8" },
    { label: "Días activo", value: format(input.activeDays), accent: "#ffbd59" },
    { label: "Ranking", value: input.rank ? `#${input.rank}` : "—", accent: "#ff6c9e" },
  ];

  cards.forEach((card, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const x = 110 + col * 430;
    const y = 640 + row * 200;
    const cardGlow = ctx.createLinearGradient(x, y, x + 390, y + 170);
    cardGlow.addColorStop(0, "rgba(255,255,255,0.07)");
    cardGlow.addColorStop(1, "rgba(255,255,255,0.02)");
    ctx.fillStyle = cardGlow;
    roundRect(ctx, x, y, 390, 170, 28);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 1.5;
    roundRect(ctx, x, y, 390, 170, 28);
    ctx.stroke();

    ctx.fillStyle = card.accent;
    ctx.beginPath();
    ctx.arc(x + 42, y + 42, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#a59bb0";
    ctx.font = "700 18px Inter, Segoe UI, sans-serif";
    ctx.fillText(card.label.toUpperCase(), x + 68, y + 48);
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 62px Georgia, 'Times New Roman', serif";
    ctx.fillText(card.value, x + 36, y + 120);
  });

  const xpGradient = ctx.createLinearGradient(110, 1060, width - 110, 1280);
  xpGradient.addColorStop(0, "rgba(157,108,255,0.3)");
  xpGradient.addColorStop(1, "rgba(85,216,232,0.14)");
  ctx.fillStyle = xpGradient;
  roundRect(ctx, 110, 1060, width - 220, 220, 32);
  ctx.fill();
  ctx.strokeStyle = "rgba(192,168,238,0.3)";
  ctx.lineWidth = 2;
  roundRect(ctx, 110, 1060, width - 220, 220, 32);
  ctx.stroke();

  ctx.fillStyle = "#e4d7ff";
  ctx.font = "600 22px Inter, Segoe UI, sans-serif";
  ctx.fillText("Nivel del servidor (EyedBot / Discord)", 148, 1115);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 64px Georgia, 'Times New Roman', serif";
  ctx.fillText(`Nv. ${input.level}`, 148, 1190);
  ctx.fillStyle = "#d7c4ff";
  ctx.font = "600 28px Inter, Segoe UI, sans-serif";
  ctx.fillText(`${format(input.lifetimeXp)} XP total · +${format(input.xpEarned)} este año`, 148, 1240);

  ctx.fillStyle = "#7a7188";
  ctx.font = "500 20px Inter, Segoe UI, sans-serif";
  ctx.fillText("EyedComun · Niveles sincronizados con EyedBot", 110, 1340);

  return canvas;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function canvasToPngBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) reject(new Error("No se pudo generar la imagen"));
      else resolve(blob);
    }, "image/png");
  });
}
