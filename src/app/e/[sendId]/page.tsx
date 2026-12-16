// Página de baja y preferencias a la que llega el huésped desde el pie de un email. Abrirla no cambia
// nada: la baja se hace con el botón, y se aplica en el acto.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { TOPICS } from "@/domain/email/content";
import { readableOn } from "@/domain/booking-engine/settings";
import { loadSend } from "@/integrations/email-public";
import { createServiceReader } from "@/lib/supabase/server";
import { savePreferencesAction, unsubscribeAction } from "./actions";

export const metadata: Metadata = {
  title: "Emails que recibís",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const button =
  "inline-flex h-12 items-center justify-center rounded-lg px-5 text-base font-medium";

export default async function EmailPreferencesPage({
  params,
  searchParams,
}: PageProps<"/e/[sendId]">) {
  const { sendId } = await params;
  const { ok } = await searchParams;
  const db = await createServiceReader();
  const s = await loadSend(db, sendId);
  if (!s) notFound();
  const [{ data: block }, { data: prefs }] = await Promise.all([
    db.rpc("email_block_reason", { p_guest_id: s.send.guest_id }),
    db
      .from("email_preferences")
      .select("monthly, muted_topics")
      .eq("guest_id", s.send.guest_id)
      .maybeSingle(),
  ]);
  const out = block !== null;
  const style = {
    "--primary": s.brand.color,
    "--primary-foreground": readableOn(s.brand.color),
    "--ring": s.brand.color,
  } as CSSProperties;
  return (
    <div style={style} className="min-h-dvh bg-background text-foreground">
      <main className="mx-auto max-w-lg space-y-8 px-4 py-10">
        <header>
          <p className="text-sm text-muted-foreground">{s.brand.hotel}</p>
          <h1 className="font-heading text-2xl font-semibold">
            {out
              ? "No te vamos a escribir más por email"
              : "Emails que recibís"}
          </h1>
        </header>
        {out ? (
          <p role="status" data-testid="baja-hecha">
            Ya no vas a recibir novedades ni propuestas de {s.brand.hotel} por
            email. Si tenés una reserva, los avisos de tu estadía te llegan
            igual.
          </p>
        ) : (
          <>
            <form action={unsubscribeAction} className="space-y-3">
              <input type="hidden" name="sendId" value={s.send.id} />
              <p>
                Con un clic dejás de recibir novedades y propuestas por email.
              </p>
              <button
                type="submit"
                className={`${button} bg-primary text-primary-foreground hover:opacity-90`}
              >
                Darme de baja
              </button>
            </form>
            <form
              action={savePreferencesAction}
              id="preferencias"
              className="space-y-5 rounded-xl border border-border bg-card p-5"
            >
              <input type="hidden" name="sendId" value={s.send.id} />
              <h2 className="font-heading text-lg font-semibold">
                O elegí qué recibir
              </h2>
              {ok === "1" && (
                <p
                  role="status"
                  data-testid="preferencias-ok"
                  className="rounded-lg border border-success/50 bg-success/10 px-3 py-2 text-sm"
                >
                  Guardado. Ya lo tenemos en cuenta.
                </p>
              )}
              <fieldset className="space-y-2">
                <legend className="mb-1 text-sm font-medium">
                  Cada cuánto
                </legend>
                <Choice
                  type="radio"
                  name="frequency"
                  value="normal"
                  on={!prefs?.monthly}
                  label="Como hasta ahora (nunca más de uno por semana)"
                />
                <Choice
                  type="radio"
                  name="frequency"
                  value="monthly"
                  on={Boolean(prefs?.monthly)}
                  label="Como mucho uno por mes"
                />
              </fieldset>
              <fieldset className="space-y-2">
                <legend className="mb-1 text-sm font-medium">Qué temas</legend>
                {Object.entries(TOPICS).map(([k, label]) => (
                  <Choice
                    key={k}
                    type="checkbox"
                    name="topics"
                    value={k}
                    on={!prefs?.muted_topics.includes(k)}
                    label={label}
                  />
                ))}
              </fieldset>
              <button
                type="submit"
                className={`${button} border border-border hover:bg-muted`}
              >
                Guardar preferencias
              </button>
            </form>
          </>
        )}
      </main>
    </div>
  );
}

function Choice({
  type,
  name,
  value,
  on,
  label,
}: {
  type: "radio" | "checkbox";
  name: string;
  value: string;
  on: boolean;
  label: string;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-sm">
      <input
        type={type}
        name={name}
        value={value}
        defaultChecked={on}
        className="size-5 shrink-0 accent-primary"
      />
      {label}
    </label>
  );
}
