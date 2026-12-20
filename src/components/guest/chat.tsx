"use client";
// Chat con recepción. Pregunta por respuestas nuevas cada 10 segundos mientras la página está a la vista.
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { ChatMessage } from "@/domain/concierge/chat";
import { cn } from "@/lib/utils";

const FAILED = "No se pudo mandar. Probá de nuevo: no se duplica.";

export function GuestChat({
  token,
  initial,
}: {
  token: string;
  initial: ChatMessage[];
}) {
  const [messages, setMessages] = useState(initial);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const id = useRef<string | null>(null);
  const url = `/api/g/${token}/chat`;

  const load = useCallback(async () => {
    const r = await fetch(url, { cache: "no-store" }).catch(() => null);
    if (r?.ok)
      setMessages(((await r.json()) as { messages: ChatMessage[] }).messages);
  }, [url]);

  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 10_000);
    return () => clearInterval(t);
  }, [load]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !text.trim()) return;
    setBusy(true);
    setError("");
    id.current ??= crypto.randomUUID();
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: id.current, text }),
    }).catch(() => null);
    if (r?.ok) {
      id.current = null;
      setText("");
      await load();
    } else {
      const body = (await r?.json().catch(() => null)) as {
        message?: string;
      } | null;
      setError(body?.message ?? FAILED);
    }
    setBusy(false);
  }

  return (
    <div className="space-y-3" data-testid="guest-chat">
      {messages.length > 0 && (
        <ul className="max-h-80 space-y-2 overflow-y-auto" aria-live="polite">
          {messages.map((m) => (
            <li
              key={m.id}
              data-from={m.from}
              className={cn(
                "w-fit max-w-[85%] rounded-lg px-3 py-2 text-sm wrap-anywhere whitespace-pre-line",
                m.from === "guest"
                  ? "ml-auto bg-primary text-primary-foreground"
                  : "bg-muted",
              )}
            >
              {m.text}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={send} className="space-y-2">
        <label htmlFor="chat-text" className="sr-only">
          Mensaje para recepción
        </label>
        <textarea
          id="chat-text"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            id.current = null;
          }}
          rows={2}
          maxLength={1500}
          placeholder="Escribile a recepción"
          className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-base"
        />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" disabled={busy || !text.trim()}>
          {busy ? "Enviando..." : "Enviar"}
        </Button>
      </form>
    </div>
  );
}
