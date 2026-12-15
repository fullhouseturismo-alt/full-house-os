"use client";
// Link del check-in online para mandarle al huésped a mano (el envío automático llega el día 14).
import { useState } from "react";
import { Button } from "@/components/ui/button";

export function CopyLink({
  url,
  phone,
  property,
}: {
  url: string;
  phone: string | null;
  property: string;
}) {
  const [copied, setCopied] = useState(false);
  const text = `Hola, te escribimos de ${property}. Para que no pierdas tiempo al llegar, podés hacer el check-in desde acá: ${url}`;
  return (
    <div
      className="flex flex-wrap gap-2"
      data-testid="checkin-link"
      data-url={url}
    >
      <Button
        size="sm"
        variant="outline"
        onClick={async () => {
          await navigator.clipboard.writeText(url);
          setCopied(true);
        }}
      >
        {copied ? "Link copiado" : "Copiar link de check-in online"}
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
    </div>
  );
}
