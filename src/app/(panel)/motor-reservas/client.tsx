"use client";
// Subir fotos (se achican en el navegador antes de mandarlas) y copiar el código para la web.
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { removePhotoAction, uploadPhotoAction } from "./actions";
import { attempt } from "@/lib/load-error";

/** Achica la imagen y la pasa a WebP (o JPG si el navegador no puede): carga rápido en el celular. */
async function shrink(file: File, maxWidth: number): Promise<Blob> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, maxWidth / img.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const to = (type: string) =>
    new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.78));
  const webp = await to("image/webp");
  if (webp?.type === "image/webp") return webp;
  // El logo puede tener fondo transparente: JPG lo pondría negro.
  const other = await to(maxWidth < 500 ? "image/png" : "image/jpeg");
  if (!other) throw new Error("sin imagen");
  return other;
}

export function PhotoUploader({
  propertyId,
  unitTypeId,
  photos,
  label,
  name,
}: {
  propertyId: string;
  /** Sin unidad: es el logo. */
  unitTypeId?: string;
  photos: { path: string; url: string }[];
  label: string;
  name: string;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  function form(extra: Record<string, string | Blob>) {
    const fd = new FormData();
    fd.set("propertyId", propertyId);
    if (unitTypeId) fd.set("unitTypeId", unitTypeId);
    for (const [k, v] of Object.entries(extra)) fd.set(k, v);
    return fd;
  }
  const run = (work: () => Promise<{ ok: boolean; text: string }>) =>
    start(async () => {
      setMessage(null);
      try {
        setMessage(await work());
      } catch {
        setMessage({
          ok: false,
          text: "No pudimos leer o subir esa foto. Probá con otra en JPG o PNG.",
        });
      }
      if (input.current) input.current.value = "";
      router.refresh();
    });

  return (
    <div className="space-y-2">
      {photos.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {photos.map((p, i) => (
            <li key={p.path} className="space-y-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- miniatura ya achicada */}
              <img
                src={p.url}
                alt={`${name}, imagen ${i + 1}`}
                className={
                  unitTypeId
                    ? "h-20 w-28 rounded-lg border border-border object-cover"
                    : "h-14 w-auto max-w-40 rounded-lg border border-border object-contain"
                }
              />
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={pending}
                aria-label={`Sacar imagen ${i + 1} de ${name}`}
                onClick={() =>
                  run(async () => {
                    const r = await attempt(() => removePhotoAction(form({ path: p.path })));
                    return { ok: r.ok, text: r.message ?? "Imagen sacada." };
                  })
                }
              >
                Sacar
              </Button>
            </li>
          ))}
        </ul>
      )}
      <label className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-border px-3 text-sm font-medium focus-within:ring-2 focus-within:ring-ring hover:bg-muted">
        {pending ? "Subiendo..." : label}
        <input
          ref={input}
          type="file"
          accept="image/*"
          multiple={!!unitTypeId}
          disabled={pending}
          aria-label={`${label} de ${name}`}
          className="sr-only"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            if (!files.length) return;
            run(async () => {
              for (const f of files) {
                const file = await shrink(f, unitTypeId ? 900 : 320);
                const r = await attempt(() => uploadPhotoAction(form({ file })));
                if (!r.ok) return { ok: false, text: r.message };
              }
              return { ok: true, text: "Guardado." };
            });
          }}
        />
      </label>
      {message && (
        <p
          role={message.ok ? "status" : "alert"}
          className={`text-sm ${message.ok ? "" : "text-destructive"}`}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}

export function CopyField({
  label,
  value,
  testId,
}: {
  label: string;
  value: string;
  testId: string;
}) {
  const [done, setDone] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={`Copiar: ${label}`}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setDone(true);
            } catch {
              // Si el navegador no deja copiar solo, queda seleccionado para copiarlo a mano.
              ref.current?.select();
            }
          }}
        >
          {done ? "Copiado" : "Copiar"}
        </Button>
      </div>
      <textarea
        ref={ref}
        readOnly
        rows={2}
        aria-label={label}
        value={value}
        data-testid={testId}
        onFocus={(e) => e.target.select()}
        className="w-full rounded-lg border border-input bg-muted px-2.5 py-2 font-mono text-xs"
      />
    </div>
  );
}
