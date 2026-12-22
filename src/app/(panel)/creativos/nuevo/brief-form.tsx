"use client";
// Formulario del brief: tarda cerca de un minuto y al terminar abre la pieza nueva.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Field } from "@/components/desk/parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { attempt } from "@/lib/load-error";
import { generateBriefAction } from "../actions";

export function BriefForm({
  propertyId,
  personas,
}: {
  propertyId: string;
  personas: { id: string; name: string; description: string | null }[];
}) {
  const router = useRouter();
  const [persona, setPersona] = useState(personas[0]!.id);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const who = personas.find((p) => p.id === persona)?.description;

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const fd = new FormData(e.currentTarget);
    fd.set("propertyId", propertyId);
    setError(null);
    start(async () => {
      try {
        const r = await attempt(() => generateBriefAction(fd));
        if (r.ok) router.push(`/creativos/${r.id}`);
        else setError(r.message);
      } catch {
        setError(
          "Se cortó la conexión. Antes de pedirlo de nuevo, fijate si ya está en la biblioteca.",
        );
      }
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" data-testid="pedir-brief">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Para quién" htmlFor="personaId">
          <NativeSelect
            id="personaId"
            name="personaId"
            className="w-full"
            value={persona}
            onChange={(e) => setPersona(e.target.value)}
          >
            {personas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Formato" htmlFor="format">
          <NativeSelect id="format" name="format" className="w-full">
            <option value="reel">Reel, segundo a segundo</option>
            <option value="static">Foto, con su composición</option>
          </NativeSelect>
        </Field>
      </div>
      {who && <p className="text-sm text-muted-foreground">{who}</p>}
      <Field
        label="Qué querés mostrar (opcional)"
        htmlFor="note"
        hint="Por ejemplo: que se vea el hogar prendido, para el finde largo de junio."
      >
        <textarea
          id="note"
          name="note"
          maxLength={400}
          rows={3}
          className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
        />
      </Field>
      <Field
        label="Regalo que autorizás a prometer (opcional)"
        htmlFor="gift"
        hint="Si lo dejás vacío, los extras se ofrecen para sumar, no de regalo."
      >
        <Input id="gift" name="gift" maxLength={120} />
      </Field>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm"
        >
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending
          ? "Armando el brief, tarda cerca de un minuto..."
          : "Armar el brief"}
      </Button>
    </form>
  );
}
