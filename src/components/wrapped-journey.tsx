"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Maximize2,
  Pause,
  Play,
  Share2,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { CommunityWrapped } from "@/lib/types";

const SCENE_MS = 8000;
const LABELS = [
  "Portada",
  "Mensajes",
  "Voz",
  "Miembros",
  "Juegos",
  "Crecimiento",
  "Logros",
  "Cierre",
  "Resumen",
] as const;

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

export function WrappedJourney({ wrapped }: Props) {
  const story = wrapped.story;
  const voiceHours = Math.round((wrapped.stats.voiceMinutes / 60) * 10) / 10;
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [musicOn, setMusicOn] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [status, setStatus] = useState("");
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
    const gamesCopy = story?.favoriteGame
      ? `${story.favoriteGame} lidera lo que se juega en la comunidad.`
      : (story?.games?.[0]?.name
        ? `${story.games[0].name} se ve mucho en EyedComun.`
        : "Cuando haya actividad de juegos en Discord, saldrá aquí.");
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
        title: "Tus juegos favoritos",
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
      if (event.key === "ArrowRight") setIndex((current) => Math.min(LABELS.length - 1, current + 1));
      if (event.key === "ArrowLeft") setIndex((current) => Math.max(0, current - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function go(next: number) {
    setIndex(Math.max(0, Math.min(LABELS.length - 1, next)));
  }

  async function ensureMusic() {
    const audio = audioRef.current;
    if (!audio) return;
    try {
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
      canvas.height = 1350;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas no disponible");
      const base = await loadImage("/wrapped/compartir/resumen.png");
      ctx.drawImage(base, 0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 42px system-ui, sans-serif";
      ctx.fillText(wrapped.stats.messages.toLocaleString("es"), 250, 700);
      ctx.fillText(`${voiceHours}`, 730, 700);
      ctx.fillText(story?.favoriteGame || "—", 250, 880);
      ctx.fillText(wrapped.stats.rank ? `#${wrapped.stats.rank}` : "—", 740, 880);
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

  return (
    <div className="wrapped-journey" ref={stageRef as never}>
      <audio
        ref={audioRef}
        loop
        preload="metadata"
        src="/wrapped/audio/EyedComun_Wrapped_2026_Afterglow.ogg"
      >
        <source src="/wrapped/audio/EyedComun_Wrapped_2026_Afterglow.ogg" type="audio/ogg" />
        <source src="/wrapped/audio/EyedComun_Wrapped_2026_Afterglow.mp3" type="audio/mpeg" />
      </audio>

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
        {LABELS.map((label, i) => (
          <i key={label} className={i <= index ? "active" : ""} />
        ))}
      </div>

      {!onSummary ? (
        <section className={`wj-stage ${mobile ? "mobile" : ""}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={`${index}-${mobile ? "m" : "d"}`}
            className="wj-bg"
            src={sceneAsset(index, mobile)}
            alt=""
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
            {index === 4 && story?.games?.length ? (
              <ul className="wj-games">
                {story.games.slice(0, 4).map((game) => (
                  <li key={game.name}>
                    <strong>{game.name}</strong>
                    <span>{game.players} ahora</span>
                  </li>
                ))}
              </ul>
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
        <section className="wj-summary">
          <div className="wj-summary-card">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/wrapped/compartir/resumen.png" alt={`Resumen Wrapped ${wrapped.year}`} />
            <div className="wj-summary-overlay">
              <div>
                <span>Mensajes</span>
                <strong>{wrapped.stats.messages.toLocaleString("es")}</strong>
              </div>
              <div>
                <span>Horas en voz</span>
                <strong>{voiceHours}</strong>
              </div>
              <div>
                <span>Juego favorito</span>
                <strong>{story?.favoriteGame || "—"}</strong>
              </div>
              <div>
                <span>Puesto</span>
                <strong>{wrapped.stats.rank ? `#${wrapped.stats.rank}` : "—"}</strong>
              </div>
            </div>
          </div>
          <div className="wj-summary-copy">
            <h2>Wrapped {wrapped.year}</h2>
            <p>Mi año en la comunidad · {wrapped.user.displayName}</p>
            <p className="wj-thanks">{story?.closing}</p>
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

      <nav className="wj-tabs" aria-label="Escenas del Wrapped">
        {LABELS.map((label, i) => (
          <button
            key={label}
            type="button"
            aria-current={i === index}
            onClick={() => go(i)}
          >
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("No se pudo cargar la plantilla"));
    image.src = src;
  });
}
