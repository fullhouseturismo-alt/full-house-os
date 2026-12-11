"use client";
// Formulario de la web de prueba: manda los datos con window.FHOS.identify (del script /t.js).
import { useState, type FormEvent } from "react";

type Fhos = {
  identify: (
    who: {
      name?: string;
      phone?: string;
      email?: string;
      marketing_email?: boolean;
      consent_text?: string;
    },
    props?: Record<string, string>,
  ) => Promise<{ ok?: boolean; guest?: boolean }>;
};

const CONSENT =
  "Acepto que Complejo Sierras use mis datos para responder esta consulta.";

/** El script /t.js carga aparte: si todavía no llegó, se espera hasta 5 segundos. */
async function waitForFhos(): Promise<Fhos | null> {
  for (let i = 0; i < 50; i++) {
    const fhos = (window as unknown as { FHOS?: Fhos }).FHOS;
    if (fhos) return fhos;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}

export function ContactForm() {
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">(
    "idle",
  );

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setState("sending");
    const fhos = await waitForFhos();
    if (!fhos) {
      setState("error");
      return;
    }
    const res = await fhos.identify(
      {
        name: String(data.get("name") ?? ""),
        phone: String(data.get("phone") ?? ""),
        email: String(data.get("email") ?? ""),
        marketing_email: data.get("marketing") === "on",
        consent_text: CONSENT,
      },
      { form: "cotizacion" },
    );
    setState(res.ok ? "done" : "error");
  }

  if (state === "done") {
    return (
      <p
        role="status"
        className="mt-5 rounded-lg bg-[#eef7ee] px-4 py-3 text-sm"
      >
        ¡Gracias! Te escribimos por WhatsApp en el día.
      </p>
    );
  }

  const input =
    "mt-1 w-full rounded-lg border border-[#d9cfc3] bg-white px-3 py-2 text-base";
  return (
    <form onSubmit={onSubmit} className="mt-5 space-y-4">
      <label className="block text-sm font-medium">
        Nombre
        <input name="name" required autoComplete="name" className={input} />
      </label>
      <label className="block text-sm font-medium">
        WhatsApp
        <input
          name="phone"
          required
          type="tel"
          autoComplete="tel"
          placeholder="351 15 123 4567"
          className={input}
        />
      </label>
      <label className="block text-sm font-medium">
        Email (opcional)
        <input
          name="email"
          type="email"
          autoComplete="email"
          className={input}
        />
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input name="marketing" type="checkbox" className="mt-1" />
        Quiero recibir novedades y propuestas por email.
      </label>
      <p className="text-xs text-[#5b5148]">{CONSENT}</p>
      <button
        type="submit"
        disabled={state === "sending"}
        className="w-full rounded-full bg-[#2b2520] px-4 py-3 font-medium text-white disabled:opacity-60"
      >
        {state === "sending" ? "Enviando..." : "Pedir cotización"}
      </button>
      {state === "error" && (
        <p role="alert" className="text-sm text-red-700">
          No se pudo enviar. Probá de nuevo en un momento.
        </p>
      )}
    </form>
  );
}
