"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Gamepad2,
  Maximize2,
  Pause,
  Play,
  Share2,
  Trophy,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { CommunityWrapped } from "@/lib/types";
import { WrappedSummaryCard } from "@/components/wrapped-summary-card";

const SCENE_MS = 8000;
const SCENE_COUNT = 9;

type Props = {
  wrapped: CommunityWrapped;
  serverName?: string;
  serverIconUrl?: string | null;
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

export function WrappedJourney({
  wrapped,
  serverName = "EyedComun",
  serverIconUrl = null,
}: Props) {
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
  const summarySvgRef = useRef<SVGSVGElement | null>(null);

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
        title: "Tus logros",
        text: story?.achievementsCopy
          || (story?.achievements?.length
            ? `Desbloqueaste ${story.achievements.length} logros en tu perfil.`
            : "Los logros de tu perfil aparecerán aquí cuando los desbloquees."),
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

  async function exportSummaryPng() {
    const svg = summarySvgRef.current;
    if (!svg) throw new Error("Resumen no listo");
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("width", "1080");
    clone.setAttribute("height", "1920");
    const images = [...clone.querySelectorAll("image")];
    await Promise.all(images.map(async (node) => {
      const href = node.getAttribute("href") || node.getAttributeNS("http://www.w3.org/1999/xlink", "href");
      if (!href) return;
      const absolute = href.startsWith("/") ? `${window.location.origin}${href}` : href;
      try {
        const dataUrl = await toDataUrl(absolute);
        node.setAttribute("href", dataUrl);
        node.removeAttributeNS("http://www.w3.org/1999/xlink", "href");
      } catch {
        node.setAttribute("href", `${window.location.origin}/eyedcomun-logo.png`);
      }
    }));
    const xml = new XMLSerializer().serializeToString(clone);
    const svgBlob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
    const svgUrl = URL.createObjectURL(svgBlob);
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new window.Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("No se pudo rasterizar el SVG"));
      img.src = svgUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1920;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas no disponible");
    ctx.drawImage(image, 0, 0, 1080, 1920);
    URL.revokeObjectURL(svgUrl);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("No se pudo exportar");
    return new File([blob], `eyed-wrapped-${wrapped.year}.png`, { type: "image/png" });
  }

  async function downloadSummaryFile(file: File) {
    const url = URL.createObjectURL(file);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = file.name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  async function shareSummary() {
    setStatus("");
    try {
      const file = await exportSummaryPng();
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          title: `Eyed Wrapped ${wrapped.year}`,
          text: `Mi Wrapped ${wrapped.year} en EyedComun`,
          files: [file],
        });
        return;
      }
      if (navigator.share) {
        await navigator.share({
          title: `Eyed Wrapped ${wrapped.year}`,
          text: `Mi Wrapped ${wrapped.year} en EyedComun`,
          url: window.location.href,
        });
        return;
      }
      await downloadSummaryFile(file);
      setStatus("No hay compartir en este dispositivo; se descargó el resumen.");
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setStatus(error instanceof Error ? error.message : "No se pudo compartir");
    }
  }

  async function downloadSummary() {
    setStatus("");
    try {
      const file = await exportSummaryPng();
      await downloadSummaryFile(file);
      setStatus("Resumen descargado.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "No se pudo descargar");
    }
  }

  const onSummary = index === 8;
  const scene = scenes[Math.min(index, 7)];
  const bgSrc = sceneAsset(index, mobile);
  const closing = story?.closing || "Gracias por ser parte de EyedComun.";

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
          <div key={`copy-${index}`} className={`wj-copy reveal${index === 6 ? " wj-copy-wide" : ""}`}>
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
            {index === 6 ? (
              story?.achievements?.length ? (
                <ul className="wj-achievements">
                  {story.achievements.slice(0, 8).map((item, i) => (
                    <li key={item.id} className={`accent-${["violet", "cyan", "amber", "rose"][i % 4]}`}>
                      <span className="wj-ach-icon"><Trophy size={16} /></span>
                      <div>
                        <strong title={item.title}>{item.title}</strong>
                        {item.description ? <small title={item.description}>{item.description}</small> : null}
                        <em>
                          {item.rewardXp
                            ? `+${item.rewardXp.toLocaleString("es")} XP`
                            : "Desbloqueado"}
                        </em>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="wj-empty-note">Aún no hay logros desbloqueados en tu perfil.</p>
              )
            ) : null}
          </div>
        </section>
      ) : (
        <section className={`wj-stage wj-summary-stage ${mobile ? "mobile" : ""}`}>
          <div className="wj-summary-frame reveal">
            <WrappedSummaryCard
              ref={summarySvgRef}
              year={wrapped.year}
              displayName={wrapped.user.displayName || wrapped.user.username}
              avatarUrl={wrapped.user.avatarUrl}
              serverName={serverName}
              serverIconUrl={serverIconUrl}
              messages={wrapped.stats.messages.toLocaleString("es")}
              voiceHours={String(voiceHours)}
              favoriteGame={story?.favoriteGame || "—"}
              rank={wrapped.stats.rank ? `#${wrapped.stats.rank}` : "—"}
              closing={closing}
              className="wj-summary-card"
            />
            <div className="wj-summary-actions">
              <button type="button" className="primary" onClick={() => void shareSummary()}>
                <Share2 size={16} /> Compartir
              </button>
              <button type="button" onClick={() => void downloadSummary()}>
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

async function toDataUrl(src: string) {
  const response = await fetch(src, { mode: "cors", credentials: "omit" });
  if (!response.ok) throw new Error("fetch failed");
  const blob = await response.blob();
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("read failed"));
    reader.readAsDataURL(blob);
  });
}
