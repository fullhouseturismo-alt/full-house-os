"use client";
// Arma un segmento sumando condiciones y va mostrando cuántos son y a cuántos se les puede escribir.
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Field } from "@/components/desk/parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { PARTIES, SEASONS, type SegmentField } from "@/domain/email/segments";
import { attempt, LOAD_ERROR } from "@/lib/load-error";
import { countSegmentAction, createSegmentAction } from "../actions";
import type { SegmentSummary } from "../data";

type Kind =
  | { type: "choice"; options: [string, string][] }
  | { type: "number"; unit: string; initial: string }
  | { type: "money" }
  | { type: "text"; placeholder: string }
  | { type: "yes" };
type Draft = { key: number; campo: SegmentField; valor: string };

const FIELDS: Record<SegmentField, { label: string; kind: Kind }> = {
  party: {
    label: "Con quién vinieron",
    kind: { type: "choice", options: Object.entries(PARTIES) },
  },
  season: {
    label: "En qué época vinieron",
    kind: { type: "choice", options: Object.entries(SEASONS) },
  },
  stays_count: {
    label: "Se alojaron al menos",
    kind: { type: "number", unit: "veces", initial: "1" },
  },
  months_since_stay: {
    label: "No vienen hace más de",
    kind: { type: "number", unit: "meses", initial: "6" },
  },
  spend_cents: { label: "Gastaron en total al menos", kind: { type: "money" } },
  no_future_booking: {
    label: "No tienen una reserva futura",
    kind: { type: "yes" },
  },
  asked_not_booked: {
    label: "Consultaron y nunca reservaron",
    kind: { type: "yes" },
  },
  occasion: {
    label: "Consultaron por un motivo",
    kind: { type: "text", placeholder: "aniversario" },
  },
  city: {
    label: "Son de una ciudad",
    kind: { type: "text", placeholder: "Rosario" },
  },
  persona: {
    label: "Son de una persona",
    kind: { type: "choice", options: [] },
  },
  has_pets: { label: "Viajan con mascota", kind: { type: "yes" } },
  email_opened: {
    label: "Abrieron un email en los últimos",
    kind: { type: "number", unit: "días", initial: "90" },
  },
  email_clicked: {
    label: "Hicieron clic en un email en los últimos",
    kind: { type: "number", unit: "días", initial: "90" },
  },
  email_ignored: {
    label: "Recibieron y nunca abrieron al menos",
    kind: { type: "number", unit: "emails", initial: "3" },
  },
};

export function SegmentBuilder({
  propertyId,
  personas,
}: {
  propertyId: string;
  personas: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [rules, setRules] = useState<Draft[]>([]);
  const [nextKey, setNextKey] = useState(0);
  const [count, setCount] = useState<SegmentSummary | "error" | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const kindOf = (f: SegmentField): Kind =>
    f === "persona"
      ? { type: "choice", options: personas.map((p) => [p.id, p.name]) }
      : FIELDS[f].kind;
  const fields = (Object.keys(FIELDS) as SegmentField[]).filter(
    (f) => f !== "persona" || personas.length > 0,
  );
  const value = (r: Draft) => {
    if (kindOf(r.campo).type !== "money") return r.valor.trim();
    const pesos = r.valor.replace(/\D/g, "");
    return pesos ? `${pesos}00` : "";
  };
  const ready = rules.every((r) => value(r) !== "");
  const payload = JSON.stringify(
    rules.map((r) => ({ campo: r.campo, valor: value(r) })),
  );

  useEffect(() => {
    if (!ready) return;
    let current = true;
    const timer = setTimeout(async () => {
      const r = await attempt(() =>
        countSegmentAction(propertyId, JSON.parse(payload)),
      );
      if (current) setCount(!r || "failed" in r ? "error" : r);
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [payload, propertyId, ready]);

  function initialFor(f: SegmentField): string {
    const k = kindOf(f);
    if (k.type === "choice") return k.options[0]?.[0] ?? "";
    if (k.type === "number") return k.initial;
    return k.type === "yes" ? "true" : "";
  }
  const set = (key: number, patch: Partial<Draft>) =>
    setRules((l) => l.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  return (
    <div className="space-y-4">
      <Field label="Nombre" htmlFor="s-name">
        <Input
          id="s-name"
          value={name}
          maxLength={80}
          placeholder="Parejas que vinieron en verano"
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <div className="space-y-3">
        <p className="text-sm">
          {rules.length
            ? "Tienen que cumplir todas estas condiciones:"
            : "Sin condiciones entran todos los huéspedes y contactos."}
        </p>
        {rules.map((r, i) => {
          const k = kindOf(r.campo);
          const id = `rule-${r.key}`;
          return (
            <div
              key={r.key}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-3"
              data-testid="condicion"
            >
              <NativeSelect
                aria-label={`Condición ${i + 1}`}
                className="w-full sm:w-auto"
                value={r.campo}
                onChange={(e) => {
                  const campo = e.target.value as SegmentField;
                  set(r.key, { campo, valor: initialFor(campo) });
                }}
              >
                {fields.map((f) => (
                  <NativeSelectOption key={f} value={f}>
                    {FIELDS[f].label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              {k.type === "choice" && (
                <NativeSelect
                  id={id}
                  aria-label={`Valor de la condición ${i + 1}`}
                  value={r.valor}
                  onChange={(e) => set(r.key, { valor: e.target.value })}
                >
                  {k.options.map(([v, label]) => (
                    <NativeSelectOption key={v} value={v}>
                      {label}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              )}
              {(k.type === "number" ||
                k.type === "money" ||
                k.type === "text") && (
                <span className="flex items-center gap-2 text-sm">
                  {k.type === "money" && "$"}
                  <Input
                    id={id}
                    aria-label={`Valor de la condición ${i + 1}`}
                    className={k.type === "number" ? "w-20" : "w-40"}
                    inputMode={k.type === "text" ? "text" : "numeric"}
                    maxLength={60}
                    value={r.valor}
                    placeholder={k.type === "text" ? k.placeholder : undefined}
                    onChange={(e) => set(r.key, { valor: e.target.value })}
                  />
                  {k.type === "number" && k.unit}
                </span>
              )}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`Sacar condición ${i + 1}`}
                onClick={() =>
                  setRules((l) => l.filter((x) => x.key !== r.key))
                }
              >
                Sacar
              </Button>
            </div>
          );
        })}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={rules.length >= 10}
          onClick={() => {
            const campo =
              fields.find((f) => !rules.some((r) => r.campo === f)) ?? "party";
            setRules((l) => [
              ...l,
              { key: nextKey, campo, valor: initialFor(campo) },
            ]);
            setNextKey((n) => n + 1);
          }}
        >
          Agregar condición
        </Button>
      </div>
      <p className="text-sm" data-testid="cuenta" aria-live="polite">
        {!ready
          ? "Completá las condiciones para ver cuántos son."
          : count === "error"
            ? `${LOAD_ERROR}.`
            : count
              ? `Son ${count.total}. Se les puede escribir a ${count.reachable}.`
              : "Contando..."}
      </p>
      {note && (
        <p
          role={note.ok ? "status" : "alert"}
          data-testid={`segmento-${note.ok ? "ok" : "error"}`}
          className={`rounded-lg border px-3 py-2 text-sm ${note.ok ? "border-success/50 bg-success/10" : "border-destructive/40 bg-destructive/10"}`}
        >
          {note.text}
        </p>
      )}
      <Button
        type="button"
        disabled={pending || !ready}
        onClick={() =>
          start(async () => {
            const fd = new FormData();
            fd.set("propertyId", propertyId);
            fd.set("name", name);
            fd.set("rules", payload);
            const r = await attempt(() => createSegmentAction(fd));
            setNote({ ok: r.ok, text: r.message ?? "Guardado." });
            if (r.ok) {
              setName("");
              setRules([]);
              router.refresh();
            }
          })
        }
      >
        {pending ? "Guardando..." : "Guardar segmento"}
      </Button>
    </div>
  );
}
