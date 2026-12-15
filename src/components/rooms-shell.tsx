"use client";

import dynamic from "next/dynamic";

const RoomsClient = dynamic(
  () => import("@/components/rooms-client").then((mod) => mod.RoomsClient),
  {
    ssr: false,
    loading: () => (
      <div className="rooms-loading panel">
        <strong>Cargando Eyed Rooms…</strong>
        <span>Preparando el mapa y la sincronización en vivo.</span>
      </div>
    ),
  },
);

type Props = {
  viewer: { id: string; name: string; image: string | null };
  discordVoiceUrl: string | null;
  wsUrl: string | null;
};

export function RoomsShell(props: Props) {
  return <RoomsClient {...props} />;
}
