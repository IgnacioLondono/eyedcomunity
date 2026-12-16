"use client";

import { forwardRef } from "react";

type Props = {
  year: number;
  displayName: string;
  avatarUrl: string | null;
  serverName: string;
  serverIconUrl: string | null;
  messages: string;
  voiceHours: string;
  favoriteGame: string;
  rank: string;
  closing: string;
  className?: string;
};

const FALLBACK_AVATAR = "/eyedcomun-logo.png";
const FALLBACK_SERVER = "/eyedcomun-logo.png";

export const WrappedSummaryCard = forwardRef<SVGSVGElement, Props>(function WrappedSummaryCard(
  {
    year,
    displayName,
    avatarUrl,
    serverName,
    serverIconUrl,
    messages,
    voiceHours,
    favoriteGame,
    rank,
    closing,
    className,
  },
  ref,
) {
  const avatar = avatarUrl || FALLBACK_AVATAR;
  const serverIcon = serverIconUrl || FALLBACK_SERVER;
  const safeName = displayName.slice(0, 28);
  const safeGame = favoriteGame.slice(0, 18);
  const safeClosing = closing.length > 48 ? `${closing.slice(0, 46)}…` : closing;

  return (
    <svg
      ref={ref}
      className={className}
      viewBox="0 0 1080 1920"
      width="100%"
      height="100%"
      role="img"
      aria-label={`Wrapped ${year} de ${safeName}`}
      xmlns="http://www.w3.org/2000/svg"
      xmlnsXlink="http://www.w3.org/1999/xlink"
    >
      <defs>
        <linearGradient id="wsBase" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#080615" />
          <stop offset="0.45" stopColor="#160c31" />
          <stop offset="1" stopColor="#080a22" />
        </linearGradient>
        <radialGradient id="wsHalo" cx="50%" cy="28%" r="55%">
          <stop stopColor="#b05dff" stopOpacity="0.38" />
          <stop offset="0.55" stopColor="#6e76ff" stopOpacity="0.14" />
          <stop offset="1" stopColor="#6e76ff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="wsAccent" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#b05dff" />
          <stop offset="1" stopColor="#6e76ff" />
        </linearGradient>
        <linearGradient id="wsYear" x1="0" y1="0" x2="1" y2="0">
          <stop stopColor="#c28dff" />
          <stop offset="1" stopColor="#7a84ff" />
        </linearGradient>
        <linearGradient id="wsCard" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="rgba(22,14,48,0.92)" />
          <stop offset="1" stopColor="rgba(12,8,28,0.88)" />
        </linearGradient>
        <linearGradient id="wsCity" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#7a3dff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#2a1460" stopOpacity="0.15" />
        </linearGradient>
        <filter id="wsGlow" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="10" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <filter id="wsSoft" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="4" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <clipPath id="wsAvatarClip">
          <circle cx="340" cy="520" r="78" />
        </clipPath>
        <clipPath id="wsServerClip">
          <circle cx="740" cy="520" r="78" />
        </clipPath>
        <pattern id="wsGrid" width="56" height="56" patternUnits="userSpaceOnUse">
          <path d="M56 0H0V56" fill="none" stroke="#ad99ee" strokeOpacity="0.07" />
        </pattern>
      </defs>

      <rect width="1080" height="1920" fill="url(#wsBase)" />
      <rect width="1080" height="1920" fill="url(#wsGrid)" />
      <ellipse cx="540" cy="360" rx="520" ry="380" fill="url(#wsHalo)" />

      <g opacity="0.55" fill="url(#wsCity)">
        <rect x="40" y="1580" width="70" height="220" rx="8" />
        <rect x="130" y="1490" width="90" height="310" rx="8" />
        <rect x="240" y="1540" width="60" height="260" rx="8" />
        <rect x="320" y="1460" width="110" height="340" rx="10" />
        <rect x="450" y="1520" width="80" height="280" rx="8" />
        <rect x="550" y="1440" width="100" height="360" rx="10" />
        <rect x="670" y="1510" width="70" height="290" rx="8" />
        <rect x="760" y="1470" width="120" height="330" rx="10" />
        <rect x="900" y="1550" width="80" height="250" rx="8" />
        <rect x="990" y="1500" width="50" height="300" rx="6" />
      </g>

      <path d="M-40 1680 C 220 1520, 420 1760, 700 1600 S 1100 1720, 1160 1580" fill="none" stroke="url(#wsAccent)" strokeOpacity="0.22" strokeWidth="6" />
      <path d="M-40 1740 C 240 1580, 460 1820, 740 1660 S 1120 1780, 1160 1640" fill="none" stroke="url(#wsAccent)" strokeOpacity="0.14" strokeWidth="10" />

      <g transform="translate(540 130)" filter="url(#wsSoft)">
        <circle r="42" fill="#140b2c" stroke="url(#wsAccent)" strokeWidth="3" />
        <g fill="none" stroke="#c28dff" strokeWidth="5" strokeLinecap="round">
          <path d="M-28 0 Q0 -24 28 0 Q0 24 -28 0Z" />
          <circle r="9" fill="#c28dff" stroke="none" />
        </g>
      </g>
      <text x="540" y="210" textAnchor="middle" fill="#c8a5ff" fontFamily="Segoe UI, system-ui, sans-serif" fontSize="22" fontWeight="700" letterSpacing="6">
        EYEDCOMUN
      </text>

      <text x="540" y="295" textAnchor="middle" fill="#ffffff" fontFamily="Segoe UI, system-ui, sans-serif" fontSize="92" fontWeight="800" letterSpacing="-2">
        WRAPPED
      </text>
      <circle cx="540" cy="370" r="54" fill="none" stroke="url(#wsAccent)" strokeWidth="3" opacity="0.85" filter="url(#wsGlow)" />
      <text x="540" y="385" textAnchor="middle" fill="url(#wsYear)" fontFamily="Segoe UI, system-ui, sans-serif" fontSize="48" fontWeight="800">
        {year}
      </text>

      <g>
        <circle cx="340" cy="520" r="86" fill="none" stroke="url(#wsAccent)" strokeWidth="3" opacity="0.9" filter="url(#wsGlow)" />
        <circle cx="340" cy="520" r="78" fill="#1a1233" />
        <image
          href={avatar}
          x="262"
          y="442"
          width="156"
          height="156"
          clipPath="url(#wsAvatarClip)"
          preserveAspectRatio="xMidYMid slice"
        />
        <text x="340" y="640" textAnchor="middle" fill="#ffffff" fontFamily="Segoe UI, system-ui, sans-serif" fontSize="24" fontWeight="700">
          {safeName}
        </text>
        <text x="340" y="670" textAnchor="middle" fill="#c0b1df" fontFamily="Segoe UI, system-ui, sans-serif" fontSize="18">
          Tu perfil
        </text>

        <path d="M430 520 H650" stroke="url(#wsAccent)" strokeWidth="3" strokeDasharray="8 10" opacity="0.55" />
        <circle cx="540" cy="520" r="10" fill="#b05dff" filter="url(#wsSoft)" />

        <circle cx="740" cy="520" r="86" fill="none" stroke="url(#wsAccent)" strokeWidth="3" opacity="0.9" filter="url(#wsGlow)" />
        <circle cx="740" cy="520" r="78" fill="#1a1233" />
        <image
          href={serverIcon}
          x="662"
          y="442"
          width="156"
          height="156"
          clipPath="url(#wsServerClip)"
          preserveAspectRatio="xMidYMid slice"
        />
        <text x="740" y="640" textAnchor="middle" fill="#ffffff" fontFamily="Segoe UI, system-ui, sans-serif" fontSize="24" fontWeight="700">
          {serverName.slice(0, 18)}
        </text>
        <text x="740" y="670" textAnchor="middle" fill="#c0b1df" fontFamily="Segoe UI, system-ui, sans-serif" fontSize="18">
          Servidor
        </text>
      </g>

      <text x="540" y="730" textAnchor="middle" fill="#d6c9e9" fontFamily="Segoe UI, system-ui, sans-serif" fontSize="28" fontStyle="italic">
        Mi año en la comunidad
      </text>

      <g>
        {statCard(90, 780, "Mensajes", messages, "msg")}
        {statCard(560, 780, "Horas en voz", voiceHours, "voice")}
        {statCard(90, 1100, "Juego favorito", safeGame || "—", "game")}
        {statCard(560, 1100, "Puesto", rank, "rank")}
      </g>

      <text x="540" y="1500" textAnchor="middle" fill="#ffffff" fontFamily="Segoe UI, system-ui, sans-serif" fontSize="34" fontWeight="700">
        {safeClosing}
      </text>
      <text x="540" y="1555" textAnchor="middle" fill="#c0b1df" fontFamily="Segoe UI, system-ui, sans-serif" fontSize="22">
        Nos vemos en el próximo capítulo
      </text>

      <text x="90" y="1840" fill="#9b86c9" fontFamily="Segoe UI, system-ui, sans-serif" fontSize="20" fontWeight="600" letterSpacing="3">
        EYEDCOMUN WRAPPED
      </text>
      <text x="990" y="1840" textAnchor="end" fill="#9b86c9" fontFamily="Segoe UI, system-ui, sans-serif" fontSize="20" fontWeight="600">
        {year}
      </text>
    </svg>
  );
});

function statCard(x: number, y: number, label: string, value: string, kind: "msg" | "voice" | "game" | "rank") {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width="430" height="280" rx="28" fill="url(#wsCard)" stroke="rgba(167,90,255,0.55)" strokeWidth="3" />
      <rect width="430" height="280" rx="28" fill="none" stroke="rgba(89,102,255,0.18)" strokeWidth="1" />
      <g transform="translate(36 42)" fill="none" stroke="#c28dff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
        {kind === "msg" && (
          <>
            <path d="M4 8h48a8 8 0 0 1 8 8v22a8 8 0 0 1-8 8H28l-14 14v-14H12a8 8 0 0 1-8-8V16a8 8 0 0 1 8-8z" />
            <circle cx="24" cy="27" r="3" fill="#c28dff" stroke="none" />
            <circle cx="36" cy="27" r="3" fill="#c28dff" stroke="none" />
            <circle cx="48" cy="27" r="3" fill="#c28dff" stroke="none" />
          </>
        )}
        {kind === "voice" && (
          <>
            <rect x="22" y="6" width="20" height="34" rx="10" />
            <path d="M12 30a22 22 0 0 0 40 0" />
            <path d="M32 52v12" />
          </>
        )}
        {kind === "game" && (
          <>
            <rect x="2" y="16" width="60" height="34" rx="12" />
            <path d="M18 33h12M24 27v12" />
            <circle cx="46" cy="28" r="3" fill="#c28dff" stroke="none" />
            <circle cx="52" cy="36" r="3" fill="#c28dff" stroke="none" />
          </>
        )}
        {kind === "rank" && (
          <path d="M8 48h48L50 20l-12 10L32 12 26 30 14 20z" />
        )}
      </g>
      <text x="36" y="140" fill="#c8a5ff" fontFamily="Segoe UI, system-ui, sans-serif" fontSize="22" fontWeight="600">
        {label}
      </text>
      <text x="36" y="210" fill="#ffffff" fontFamily="Segoe UI, system-ui, sans-serif" fontSize={value.length > 10 ? 42 : 54} fontWeight="800">
        {value || "—"}
      </text>
    </g>
  );
}
