import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CalendarDays, Sparkles } from "lucide-react";
import { auth } from "@/auth";
import { WrappedJourney } from "@/components/wrapped-journey";
import { EyedBotApiError, getCommunityServer, getCommunityWrapped } from "@/lib/eyedbot-api";

export default async function WrappedPage({ params }: { params: Promise<{ year: string }> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/");
  const userId = session.user.id;

  const { year: rawYear } = await params;
  const year = /^\d{4}$/.test(rawYear) ? Number(rawYear) : Number.NaN;
  if (!Number.isInteger(year) || year < 2020 || year > new Date().getUTCFullYear()) notFound();

  let wrapped;
  try {
    wrapped = await getCommunityWrapped(userId, year);
  } catch (error) {
    if (error instanceof EyedBotApiError && error.status === 403) redirect("/access-denied");
    return (
      <section className="empty-card">
        <h1>Tu Wrapped aún no está disponible</h1>
        <p>Vuelve cuando EyedBot haya podido preparar tus recuerdos.</p>
      </section>
    );
  }

  const seasonOpen = wrapped.season
    ? (year < wrapped.season.year || wrapped.season.open)
    : true;

  if (!seasonOpen) {
    return (
      <section className="wrapped-season-wait">
        <span className="eyebrow"><Sparkles size={14} /> Eyed Wrapped {year}</span>
        <h1>Se abre el 15 de diciembre</h1>
        <p>
          El recorrido anual se habilita cada 15 de diciembre.
          {wrapped.season?.opensOn ? ` Próxima apertura: ${wrapped.season.opensOn}.` : ""}
          {" "}Un administrador puede abrirlo antes desde el panel.
        </p>
        <Link href="/dashboard" className="ghost-button">Volver al resumen</Link>
      </section>
    );
  }

  const dailyRange = wrapped.dataFrom && wrapped.dataTo
    ? `${wrapped.dataFrom} — ${wrapped.dataTo}`
    : null;
  const trackingNote = wrapped.trackingStartedAt
    ? `El tracking diario empezó el ${wrapped.trackingStartedAt.slice(0, 10)}`
    : "El tracking diario aún es parcial";
  const lifetimeNote = wrapped.lifetime
    ? ` · Historial EyedBot: ${wrapped.lifetime.messages.toLocaleString("es")} mensajes · nivel ${wrapped.lifetime.level}`
    : "";

  const server = await getCommunityServer(userId).catch(() => null);

  return (
    <div className="wrapped wrapped-v2">
      <WrappedJourney
        wrapped={wrapped}
        serverName={server?.guild.name || "EyedComun"}
        serverIconUrl={server?.guild.iconUrl || null}
      />
      <div className="history-notice wrapped-live-note">
        <CalendarDays size={17} />
        {wrapped.finalized ? "Cobertura anual" : "Cobertura en vivo"}
        {dailyRange ? ` · actividad diaria ${dailyRange}` : ""}
        {" · "}
        {trackingNote}
        {lifetimeNote}
        {" · "}
        {wrapped.timezone}
      </div>
      {year > 2020 ? (
        <p className="wrapped-prev-link">
          <Link href={`/wrapped/${year - 1}`}>Ver Wrapped {year - 1}</Link>
        </p>
      ) : null}
    </div>
  );
}
