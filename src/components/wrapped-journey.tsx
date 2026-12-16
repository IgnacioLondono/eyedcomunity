"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Crown,
  Download,
  Gamepad2,
  Maximize2,
  MessageCircle,
  Mic2,
  Pause,
  Play,
  Share2,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { CommunityWrapped } from "@/lib/types";

const SCENE_MS = 8000;
const SCENE_COUNT = 9;

type Props = {
  wrapped: CommunityWrapped;
};

function sceneAsset(index: number, mobile: boolean) {
  const ids = [
    "01_portada",
    "02_mensajes",
    "03_voz",
    "04_miembros",
    "05_juegos",
    "06_crecimiento",
    "07_logros",
    "08_cierre",
  ];
  const id = ids[index] || ids[0];
  return `/wrapped/animaciones/svg/${id}_${mobile ? "mobile" : "desktop"}.svg`;
}

function formatMonth(month: number | null | undefined) {
  if (!month) return "—";
  return new Date(2026, month - 1, 1).toLocaleDateString("es", { month: "long" });
}

function gameMetric(game: { members: number; sessions: number }) {
  if (game.sessions > 0 && game.members <= 0) {
    return `${game.sessions.toLocaleString("es")} partidas`;
  }
  if (game.sessions > 0) {
    return `${game.members.toLocaleString("es")} miembros · ${game.sessions.toLocaleString("es")} partidas`;
  }
  return `${game.members.toLocaleString("es")} en el servidor`;
}

export function WrappedJourney({ wrapped }: Props) {
  const story = wrapped.story;
  const voiceHours = Math.round((wrapped.stats.voiceMinutes / 60) * 10) / 10;
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [musicOn, setMusicOn] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [status, setStatus] = useState("");
  const [audioReady, setAudioReady] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const timerRef = useRef<number>(0);
  const stageRef = useRef<HTMLElement | null>(null);

  const scenes = useMemo(() => {
    const membersCopy = story?.featuredMembers?.length
      ? story.featuredMembers
        .slice(0, 3)
        .map((member) => `#${member.rank} ${member.displayName}`)
        .join(" · ")
      : "Los miembros más activos del año aparecerán aquí.";
    const gamesCopy = story?.gamesCopy
      || (story?.favoriteGame
        ? `${story.favoriteGame} destaca entre los juegos de este año.`
        : "Los juegos del servidor se miden con roles y partidas EyedBot del año.");
    return [
      {
        title: "Tu año en EyedComun",
        text: "Un recorrido de conversaciones, voz, juegos y comunidad.",
      },
      {
        title: "Mensajes enviados",
        text: story?.messages.copy
          || `${wrapped.stats.messages.toLocaleString("es")} mensajes en ${wrapped.year}.`,
      },
      {
        title: "Horas en voz",
        text: story?.voice.copy || `${voiceHours} horas en canales de voz.`,
      },
      {
        title: "Miembros destacados",
        text: membersCopy,
      },
      {
        title: "Juegos del año",
        text: gamesCopy,
      },
      {
        title: "Seguimos creciendo",
        text: story?.growth.copy
          || `${wrapped.stats.activeDays} días activos y ranking #${wrapped.stats.rank || "—"}.`,
      },
      {
        title: "Nuestros logros",
        text: story?.achievementsCopy
          || (wrapped.highlights[0] || "La comunidad sigue sumando logros."),
      },
      {
        title: "Gracias por estar aquí",
        text: story?.closing || "Nos vemos en el próximo capítulo.",
      },
    ];
  }, [story, wrapped, voiceHours]);

  const games = story?.games || [];
  const yourGames = games.filter((game) => game.mine);
  const communityGames = games.filter((game) => !game.mine).slice(0, 4);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 720px)");
    const sync = () => setMobile(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => () => window.clearInterval(timerRef.current), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") setIndex((current) => Math.min(SCENE_COUNT - 1, current + 1));
      if (event.key === "ArrowLeft") setIndex((current) => Math.max(0, current - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Precarga solo la siguiente escena (no todas).
  useEffect(() => {
    if (typeof window === "undefined") return;
    const next = Math.min(index + 1, 7);
    if (next === index && index !== 8) return;
    const href = index === 7 || index === 8
      ? `/wrapped/animaciones/svg/08_cierre_${mobile ? "mobile" : "desktop"}.svg`
      : sceneAsset(next, mobile);
    const link = document.createElement("link");
    link.rel = "prefetch";
    link.as = "image";
    link.href = href;
    document.head.appendChild(link);
    return () => {
      link.remove();
    };
  }, [index, mobile]);

  function go(next: number) {
    setIndex(Math.max(0, Math.min(SCENE_COUNT - 1, next)));
  }

  async function ensureMusic() {
    const audio = audioRef.current;
    if (!audio) return;
    try {
      if (!audioReady) {
        audio.preload = "auto";
        audio.load();
        setAudioReady(true);
      }
      await audio.play();
      setMusicOn(true);
    } catch {
      setMusicOn(false);
    }
  }

  function stopAutoplay() {
    window.clearInterval(timerRef.current);
    timerRef.current = 0;
    setPlaying(false);
  }

  function startAutoplay() {
    stopAutoplay();
    void ensureMusic();
    setPlaying(true);
    if (index >= 8) go(0);
    timerRef.current = window.setInterval(() => {
      setIndex((current) => {
        if (current >= 8) {
          stopAutoplay();
          return 8;
        }
        return current + 1;
      });
    }, SCENE_MS);
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await stageRef.current?.requestFullscreen();
    } catch {
      setStatus("Pantalla completa no disponible.");
    }
  }

  async function shareSummary() {
    setStatus("");
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = 1920;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas no disponible");

      const gradient = ctx.createLinearGradient(0, 0, 1080, 1920);
      gradient.addColorStop(0, "#080615");
      gradient.addColorStop(0.55, "#160c31");
      gradient.addColorStop(1, "#080a22");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 1080, 1920);

      ctx.fillStyle = "#c8a5ff";
      ctx.font = "700 28px system-ui, sans-serif";
      ctx.fillText(`EYEDCOMUN · 09 / 09`, 72, 120);

      ctx.fillStyle = "#ffffff";
      ctx.font = "800 92px system-ui, sans-serif";
      ctx.fillText("Wrapped", 72, 240);
      const yearGrad = ctx.createLinearGradient(72, 250, 520, 360);
      yearGrad.addColorStop(0, "#a75aff");
      yearGrad.addColorStop(1, "#5966ff");
      ctx.fillStyle = yearGrad;
      ctx.font = "800 140px system-ui, sans-serif";
      ctx.fillText(String(wrapped.year), 72, 380);

      ctx.fillStyle = "#d6c9e9";
      ctx.font = "500 34px system-ui, sans-serif";
      ctx.fillText("Mi año en la comunidad.", 72, 450);

      ctx.fillStyle = "#c8a5ff";
      ctx.font = "700 26px system-ui, sans-serif";
      ctx.fillText("MIS ESTADÍSTICAS", 72, 560);

      const cards = [
        { label: "Mensajes enviados", value: wrapped.stats.messages.toLocaleString("es") },
        { label: "Horas en voz", value: String(voiceHours) },
        { label: "Juego favorito", value: story?.favoriteGame || "—" },
        { label: "Puesto en el servidor", value: wrapped.stats.rank ? `#${wrapped.stats.rank}` : "—" },
      ];
      cards.forEach((card, i) => {
        const x = i % 2 === 0 ? 72 : 560;
        const y = i < 2 ? 600 : 980;
        ctx.fillStyle = "rgba(16,11,38,0.88)";
        ctx.strokeStyle = "rgba(167,90,255,0.55)";
        ctx.lineWidth = 3;
        roundRect(ctx, x, y, 448, 320, 28);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#c8a5ff";
        ctx.font = "600 24px system-ui, sans-serif";
        ctx.fillText(card.label, x + 36, y + 70);
        ctx.fillStyle = "#ffffff";
        ctx.font = "800 54px system-ui, sans-serif";
        wrapText(ctx, card.value, x + 36, y + 170, 376, 58);
      });

      ctx.fillStyle = "#ffffff";
      ctx.font = "700 36px system-ui, sans-serif";
      ctx.fillText("Gracias por ser parte de EyedComun.", 72, 1680);
      ctx.fillStyle = "#d6c9e9";
      ctx.font = "500 28px system-ui, sans-serif";
      ctx.fillText("Nos vemos en el próximo capítulo.", 72, 1735);
      ctx.fillStyle = "#9b86c9";
      ctx.font = "600 22px system-ui, sans-serif";
      ctx.fillText("EYEDCOMUN WRAPPED", 72, 1840);
      ctx.fillText(String(wrapped.year), 920, 1840);

      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("No se pudo exportar");
      const file = new File([blob], `eyed-wrapped-${wrapped.year}.png`, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          title: `Eyed Wrapped ${wrapped.year}`,
          text: `Mi Wrapped ${wrapped.year} en EyedComun`,
          files: [file],
        });
        return;
      }
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = file.name;
      anchor.click();
      URL.revokeObjectURL(url);
      setStatus("Resumen descargado.");
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setStatus(error instanceof Error ? error.message : "No se pudo compartir");
    }
  }

  const onSummary = index === 8;
  const scene = scenes[Math.min(index, 7)];
  const bgSrc = onSummary
    ? `/wrapped/animaciones/svg/08_cierre_${mobile ? "mobile" : "desktop"}.svg`
    : sceneAsset(index, mobile);

  return (
    <div className="wrapped-journey" ref={stageRef as never}>
      <audio
        ref={audioRef}
        loop
        preload="none"
        src="/wrapped/audio/EyedComun_Wrapped_2026_Afterglow.ogg"
      />

      <header className="wj-top">
        <div>
          <strong>◉ EyedComun</strong>
          <small> / WRAPPED {wrapped.year}</small>
        </div>
        <div className="wj-top-actions">
          <button type="button" onClick={() => (musicOn ? (audioRef.current?.pause(), setMusicOn(false)) : void ensureMusic())}>
            {musicOn ? <Volume2 size={16} /> : <VolumeX size={16} />}
            Música
          </button>
          <button type="button" onClick={() => void toggleFullscreen()}>
            <Maximize2 size={16} /> Pantalla completa
          </button>
        </div>
      </header>

      <div className="wj-track" aria-hidden>
        {Array.from({ length: SCENE_COUNT }, (_, i) => (
          <i key={i} className={i <= index ? "active" : ""} />
        ))}
      </div>

      {!onSummary ? (
        <section className={`wj-stage ${mobile ? "mobile" : ""}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={`${index}-${mobile ? "m" : "d"}`}
            className="wj-bg"
            src={bgSrc}
            alt=""
            decoding="async"
            fetchPriority="high"
          />
          <div key={`copy-${index}`} className="wj-copy reveal">
            <span className="wj-kicker">
              EYEDCOMUN · {String(index + 1).padStart(2, "0")} / 09
            </span>
            <h1>{scene.title}</h1>
            <p>{scene.text}</p>
            {index === 1 && (
              <div className="wj-stat">{wrapped.stats.messages.toLocaleString("es")}</div>
            )}
            {index === 2 && <div className="wj-stat">{voiceHours} h</div>}
            {index === 3 && story?.featuredMembers?.length ? (
              <ul className="wj-members">
                {story.featuredMembers.slice(0, 4).map((member) => (
                  <li key={member.userId}>
                    {member.avatarUrl ? (
                      <Image src={member.avatarUrl} alt="" width={36} height={36} />
                    ) : <span />}
                    <div>
                      <strong>#{member.rank} {member.displayName}</strong>
                      <small>{member.xpEarned.toLocaleString("es")} XP</small>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}
            {index === 4 ? (
              games.length ? (
                <div className="wj-games-stack">
                  {yourGames.length ? (
                    <div className="wj-games-block">
                      <span className="wj-games-label">Tú</span>
                      <ul className="wj-game-grid">
                        {yourGames.slice(0, 3).map((game) => (
                          <li key={game.key || game.name} className="mine">
                            <div className="wj-game-icon">
                              {game.icon ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={game.icon} alt="" loading="lazy" decoding="async" />
                              ) : (
                                <Gamepad2 size={22} />
                              )}
                            </div>
                            <div className="wj-game-meta">
                              <strong>{game.name}</strong>
                              <small>{gameMetric(game)}</small>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {communityGames.length ? (
                    <div className="wj-games-block">
                      <span className="wj-games-label">Servidor</span>
                      <ul className="wj-game-grid">
                        {communityGames.map((game) => (
                          <li key={game.key || game.name}>
                            <div className="wj-game-icon">
                              {game.icon ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={game.icon} alt="" loading="lazy" decoding="async" />
                              ) : (
                                <Gamepad2 size={22} />
                              )}
                            </div>
                            <div className="wj-game-meta">
                              <strong>{game.name}</strong>
                              <small>{gameMetric(game)}</small>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="wj-empty-note">Aún no hay roles de juegos o partidas EyedBot registradas este año.</p>
              )
            ) : null}
            {index === 5 && (
              <div className="wj-growth">
                <div><strong>{story?.growth.activeMembers?.toLocaleString("es") || wrapped.stats.activeDays}</strong><span>activos</span></div>
                <div><strong>{story?.growth.memberCount?.toLocaleString("es") || "—"}</strong><span>miembros</span></div>
                <div><strong>{formatMonth(story?.growth.peakMonth)}</strong><span>mes pico</span></div>
              </div>
            )}
            {index === 6 && story?.achievements?.length ? (
              <ul className="wj-achievements">
                {story.achievements.slice(0, 4).map((item) => (
                  <li key={item.id}>{item.title}</li>
                ))}
              </ul>
            ) : null}
          </div>
        </section>
      ) : (
        <section className={`wj-stage wj-summary-stage ${mobile ? "mobile" : ""}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="wj-bg"
            src={bgSrc}
            alt=""
            decoding="async"
            fetchPriority="high"
          />
          <div className="wj-summary-svg reveal">
            <span className="wj-kicker">EYEDCOMUN · 09 / 09</span>
            <h1>
              Wrapped
              <em>{wrapped.year}</em>
            </h1>
            <p className="wj-summary-sub">Mi año en la comunidad.</p>
            <div className="wj-summary-label">Mis estadísticas</div>
            <div className="wj-summary-grid">
              <article>
                <MessageCircle size={22} />
                <span>Mensajes enviados</span>
                <strong>{wrapped.stats.messages.toLocaleString("es")}</strong>
              </article>
              <article>
                <Mic2 size={22} />
                <span>Horas en voz</span>
                <strong>{voiceHours}</strong>
              </article>
              <article>
                <Gamepad2 size={22} />
                <span>Juego favorito</span>
                <strong>{story?.favoriteGame || "—"}</strong>
              </article>
              <article>
                <Crown size={22} />
                <span>Puesto en el servidor</span>
                <strong>{wrapped.stats.rank ? `#${wrapped.stats.rank}` : "—"}</strong>
              </article>
            </div>
            <p className="wj-thanks">{story?.closing || "Gracias por ser parte de EyedComun."}</p>
            <div className="wj-summary-actions">
              <button type="button" className="primary" onClick={() => void shareSummary()}>
                <Share2 size={16} /> Compartir
              </button>
              <button type="button" onClick={() => void shareSummary()}>
                <Download size={16} /> Descargar
              </button>
            </div>
            {status ? <small className="wj-status">{status}</small> : null}
          </div>
        </section>
      )}

      <div className="wj-controls">
        <button type="button" disabled={index === 0} onClick={() => go(index - 1)} aria-label="Anterior">
          <ChevronLeft size={18} />
        </button>
        <button
          type="button"
          className="primary"
          onClick={() => (playing ? stopAutoplay() : startAutoplay())}
        >
          {playing ? <Pause size={16} /> : <Play size={16} />}
          {playing ? "Pausar" : "Descubre tu año"}
        </button>
        <button type="button" disabled={index >= 8} onClick={() => go(index + 1)} aria-label="Siguiente">
          <ChevronRight size={18} />
        </button>
      </div>
    </div>
  );
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
) {
  const words = String(text).split(/\s+/);
  let line = "";
  let cursorY = y;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, cursorY);
      line = word;
      cursorY += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, cursorY);
}
