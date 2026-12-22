"use client";
// Subida de una foto o un video: el archivo va directo del navegador al depósito privado y después se
// guarda la pieza. Si algo falla, lo escrito queda.
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Field } from "@/components/desk/parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { CREATIVES_BUCKET } from "@/domain/creatives/library";
import { createClient } from "@/lib/supabase/client";
import { finishUploadAction, startUploadAction } from "./actions";

export function UploadForm({
  propertyId,
  personas = [],
  creativeId,
}: {
  propertyId: string;
  personas?: { id: string; name: string }[];
  /** Si está, el archivo es para esa pieza (la que nació de un brief). */
  creativeId?: string;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<"idle" | "sending">("idle");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (state === "sending") return;
    const fd = new FormData(e.currentTarget);
    const file = fd.get("file");
    const fail = (text: string) => setMessage({ ok: false, text });
    if (!(file instanceof File) || !file.size)
      return fail("Elegí una foto o un video.");
    if (!creativeId && !String(fd.get("name")).trim())
      return fail("Ponele un nombre a la pieza.");
    setState("sending");
    setMessage(null);
    try {
      const s = await startUploadAction({
        propertyId,
        mime: file.type,
        size: file.size,
      });
      if (!s.ok) return fail(s.message);
      const { error } = await createClient()
        .storage.from(CREATIVES_BUCKET)
        .uploadToSignedUrl(s.path, s.token, file, { contentType: file.type });
      if (error) return fail("No se pudo subir el archivo. Probá de nuevo.");
      const r = await finishUploadAction({
        propertyId,
        path: s.path,
        creativeId,
        name: String(fd.get("name") ?? ""),
        angle: String(fd.get("angle") ?? ""),
        personaId: String(fd.get("personaId") ?? "") || null,
        format: String(fd.get("format") ?? "static"),
      });
      if (!r.ok) return fail(r.message);
      form.current?.reset();
      setMessage({
        ok: true,
        text: creativeId
          ? "Archivo subido. Ya podés armar el anuncio."
          : "Pieza subida.",
      });
      router.refresh();
    } catch {
      fail("Se cortó la conexión. Probá de nuevo.");
    } finally {
      setState("idle");
    }
  }

  const id = (s: string) => `${creativeId ? "pieza" : "nueva"}-${s}`;
  return (
    <form
      ref={form}
      onSubmit={onSubmit}
      className="space-y-4"
      data-testid="subir-pieza"
    >
      <Field
        label="Foto o video"
        htmlFor={id("file")}
        hint="JPG o PNG hasta 10 MB. MP4 o MOV hasta 50 MB."
      >
        <Input
          id={id("file")}
          name="file"
          type="file"
          accept="image/jpeg,image/png,video/mp4,video/quicktime"
        />
      </Field>
      {!creativeId && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre" htmlFor={id("name")}>
            <Input
              id={id("name")}
              name="name"
              maxLength={80}
              placeholder="Atardecer en el deck"
            />
          </Field>
          <Field
            label="Ángulo"
            htmlFor={id("angle")}
            hint="La idea de fondo, en pocas palabras."
          >
            <Input
              id={id("angle")}
              name="angle"
              maxLength={60}
              placeholder="Silencio y descanso"
            />
          </Field>
          <Field label="Para quién" htmlFor={id("personaId")}>
            <NativeSelect
              id={id("personaId")}
              name="personaId"
              className="w-full"
            >
              <option value="">Para todos</option>
              {personas.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field
            label="Formato"
            htmlFor={id("format")}
            hint="Si subís un video, queda como reel."
          >
            <NativeSelect
              id={id("format")}
              name="format"
              className="w-full"
              defaultValue="reel"
            >
              <option value="reel">Reel</option>
              <option value="static">Foto</option>
            </NativeSelect>
          </Field>
        </div>
      )}
      {message && (
        <p
          role={message.ok ? "status" : "alert"}
          className={
            message.ok
              ? "rounded-lg border border-success/50 bg-success/10 px-3 py-2 text-sm"
              : "rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm"
          }
        >
          {message.text}
        </p>
      )}
      <Button type="submit" disabled={state === "sending"}>
        {state === "sending"
          ? "Subiendo..."
          : creativeId
            ? "Subir archivo"
            : "Subir pieza"}
      </Button>
    </form>
  );
}
