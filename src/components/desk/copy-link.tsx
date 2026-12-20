"use client";
// Link del check-in online para mandarle al huésped a mano (el envío automático llega el día 14).
import { useState } from "react";
import { Button } from "@/components/ui/button";

export function CopyLink({
  url,
  phone = null,
  property = "",
  label = "Copiar link de check-in online",
  testId = "checkin-link",
}: {
  url: string;
  phone?: string | null;
  property?: string;
  label?: string;
  testId?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const text = `Hola, te escribimos de ${property}. Para que no pierdas tiempo al llegar, podés hacer el check-in desde acá: ${url}`;
  return (
    <div className="flex flex-wrap gap-2" data-testid={testId} data-url={url}>
      <Button
        size="sm"
        variant="outline"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
          } catch {
            // Algunos navegadores de celular no dejan copiar solos: se muestra para copiarlo a mano.
            setManual(true);
          }
        }}
      >
        {copied ? "Link copiado" : label}
      </Button>
      {phone && (
        <a
          className="inline-flex h-7 items-center rounded-lg border border-border px-2.5 text-sm hover:bg-muted"
          target="_blank"
          rel="noreferrer"
          href={`https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`}
        >
          Abrir WhatsApp
        </a>
      )}
      {manual && (
        <input
          readOnly
          aria-label="Link para copiar"
          value={url}
          onFocus={(e) => e.target.select()}
          className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base md:text-sm"
        />
      )}
    </div>
  );
}
