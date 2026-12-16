"use client";
// Web de reservas: si falla una lectura no se muestran precios ni "sin lugar", se avisa y se reintenta.
import { useSearchParams } from "next/navigation";
import { langFrom } from "@/domain/booking-engine/settings";
import { HTML_LANG, TEXTS } from "@/domain/booking-engine/texts";
import { LoadError } from "@/components/load-error";

export default function WebError(props: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const lang = langFrom(useSearchParams().get("lang"));
  return (
    <main lang={HTML_LANG[lang]}>
      <LoadError {...props} texts={TEXTS[lang].loadError} />
    </main>
  );
}
