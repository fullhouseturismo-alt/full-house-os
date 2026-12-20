"use client";
// Foto de una oferta: se achica en el navegador antes de subirla.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { attempt } from "@/lib/load-error";
import { shrink } from "@/lib/shrink-image";
import { offerPhotoAction } from "./actions";

export function OfferPhoto({
  propertyId,
  offerId,
  name,
  url,
}: {
  propertyId: string;
  offerId: string;
  name: string;
  url: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const send = (file?: File) =>
    start(async () => {
      setError("");
      const fd = new FormData();
      fd.set("propertyId", propertyId);
      fd.set("offerId", offerId);
      try {
        if (file) fd.set("file", await shrink(file, 900), "foto");
        const r = await attempt(() => offerPhotoAction(fd));
        if (!r.ok) setError(r.message);
        router.refresh();
      } catch {
        setError("No pudimos leer esa foto. Probá con otra en JPG o PNG.");
      }
    });
  return (
    <div className="space-y-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && (
        <img
          src={url}
          alt={name}
          className="h-24 w-36 rounded-lg border border-border object-cover"
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-border px-3 text-sm font-medium focus-within:ring-2 focus-within:ring-ring hover:bg-muted">
          {pending ? "Subiendo..." : url ? "Cambiar la foto" : "Subir una foto"}
          <input
            type="file"
            accept="image/*"
            disabled={pending}
            aria-label={`Foto de ${name}`}
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) send(f);
              e.target.value = "";
            }}
          />
        </label>
        {url && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => send()}
          >
            Sacar
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
