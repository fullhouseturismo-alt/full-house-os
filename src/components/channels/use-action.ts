"use client";
// Corre una acción de servidor que devuelve { ok, value } o { ok: false, message } y guarda el
// estado para mostrarlo: pendiente, mensaje de éxito o error entendible.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

export type ActionOutcome<T> =
  { ok: true; value: T } | { ok: false; message: string };

export type ActionNotice = { kind: "ok" | "error"; text: string } | null;

export function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<ActionNotice>(null);

  function run<T>(
    fn: () => Promise<ActionOutcome<T>>,
    okText: string | ((value: T) => string),
    onOk?: (value: T) => void,
  ) {
    setNotice(null);
    start(async () => {
      try {
        const r = await fn();
        if (r.ok) {
          setNotice({
            kind: "ok",
            text: typeof okText === "function" ? okText(r.value) : okText,
          });
          onOk?.(r.value);
          router.refresh();
        } else setNotice({ kind: "error", text: r.message });
      } catch {
        setNotice({
          kind: "error",
          text: "No pudimos conectarnos con el servidor. Revisá internet y probá de nuevo.",
        });
      }
    });
  }

  return { pending, notice, setNotice, run };
}
