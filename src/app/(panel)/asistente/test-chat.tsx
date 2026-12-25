"use client";
// Chat de "Probar como huésped". En la compu queda fijo al lado de la configuración; en el celular
// se abre en pantalla completa con un botón. La charla vive acá: al recargar, se pierde.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MessageCircle, RotateCcw, SendHorizontal, X } from "lucide-react";
import type { KnownQuote } from "@/ai/seller/tools";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { testSellerAction } from "./test-actions";

type Line =
  | { from: "guest"; text: string }
  | {
      from: "hotel";
      messages: string[];
      photos: { url: string; caption: string }[];
      handoff: string | null;
    };

const EXAMPLES = [
  "Hola! ¿Tienen lugar este finde para dos?",
  "¿Aceptan mascotas?",
  "¿Me hacés un descuento?",
];

/** Negrita de WhatsApp y links, como los ve el huésped. */
function rich(text: string): ReactNode[] {
  return text.split(/(\*[^*\n]+\*|https?:\/\/\S*[^\s.,;:!?)])/g).map((part, i) =>
    /^\*.+\*$/.test(part) ? (
      <strong key={i}>{part.slice(1, -1)}</strong>
    ) : /^https?:/.test(part) ? (
      <a
        key={i}
        href={part}
        target="_blank"
        rel="noreferrer"
        className="break-all underline underline-offset-2"
      >
        {part}
      </a>
    ) : (
      part
    ),
  );
}

export function TestChat({ formId }: { formId: string }) {
  const [lines, setLines] = useState<Line[]>([]);
  const [known, setKnown] = useState<KnownQuote[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  // Si se empieza de nuevo mientras contesta, esa respuesta se descarta.
  const round = useRef(0);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [lines, busy, error]);
  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);

  async function send(raw: string) {
    const message = raw.trim();
    if (!message || busy) return;
    const mine = ++round.current;
    const next: Line[] = [...lines, { from: "guest", text: message }];
    setLines(next);
    setText("");
    setError(null);
    setBusy(true);
    const form = document.getElementById(formId) as HTMLFormElement | null;
    const data = form ? new FormData(form) : new FormData();
    data.set(
      "chat",
      JSON.stringify({
        turns: next.map((l) =>
          l.from === "guest" ? l : { from: l.from, text: l.messages.join("\n\n") },
        ),
        known,
      }),
    );
    const r = await testSellerAction(data).catch(
      () =>
        ({ ok: false, message: "Se cortó la conexión. Probá de nuevo." }) as const,
    );
    if (mine !== round.current) return;
    setBusy(false);
    if (!r.ok) {
      // Se devuelve lo escrito para poder reintentar.
      setLines(lines);
      setText(message);
      setError(r.message);
      return;
    }
    setKnown(r.known);
    setLines([
      ...next,
      {
        from: "hotel",
        messages: r.messages,
        photos: r.photos,
        handoff: r.handoff,
      },
    ]);
  }

  function restart() {
    round.current++;
    setLines([]);
    setKnown([]);
    setText("");
    setError(null);
    setBusy(false);
    input.current?.focus();
  }

  return (
    <>
      <Button
        type="button"
        size="lg"
        className="fixed right-4 bottom-4 z-20 shadow-lg xl:hidden"
        onClick={() => setOpen(true)}
      >
        <MessageCircle /> Probar como huésped
      </Button>
      <section
        aria-label="Probar como huésped"
        data-testid="test-chat"
        className={cn(
          "flex-col bg-card text-card-foreground xl:sticky xl:top-20 xl:flex xl:h-[calc(100dvh-7rem)] xl:rounded-xl xl:border xl:border-border",
          open ? "fixed inset-0 z-50 flex xl:static xl:z-auto" : "hidden",
        )}
      >
        <header className="flex items-start gap-2 border-b border-border p-3">
          <div className="min-w-0 flex-1">
            <h2 className="font-medium">Probar como huésped</h2>
            <p className="text-xs text-muted-foreground">
              Usa las opciones que ves en pantalla, aunque no las hayas
              guardado. No se guarda la charla ni se reserva nada.
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Empezar de nuevo"
            title="Empezar de nuevo"
            onClick={restart}
          >
            <RotateCcw />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Cerrar la prueba"
            className="xl:hidden"
            onClick={() => setOpen(false)}
          >
            <X />
          </Button>
        </header>
        <div
          ref={list}
          role="log"
          aria-live="polite"
          className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3 text-sm"
        >
          {!lines.length && (
            <div className="space-y-2">
              <p className="text-muted-foreground">
                Escribí como si fueras un huésped, o arrancá con uno de estos:
              </p>
              {EXAMPLES.map((e) => (
                <Button
                  key={e}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="block h-auto py-1.5 text-left whitespace-normal"
                  onClick={() => void send(e)}
                >
                  {e}
                </Button>
              ))}
            </div>
          )}
          {lines.map((l, i) =>
            l.from === "guest" ? (
              <p
                key={i}
                className="ml-auto w-fit max-w-[85%] rounded-lg bg-primary px-3 py-2 break-words whitespace-pre-wrap text-primary-foreground"
              >
                {l.text}
              </p>
            ) : (
              <div key={i} className="space-y-1.5" data-testid="test-reply">
                {l.messages.map((m, k) => (
                  <p
                    key={k}
                    className="w-fit max-w-[85%] rounded-lg bg-muted px-3 py-2 break-words whitespace-pre-wrap"
                  >
                    {rich(m)}
                  </p>
                ))}
                {l.photos.map((ph) => (
                  // eslint-disable-next-line @next/next/no-img-element -- la misma foto que recibe el huésped
                  <img
                    key={ph.url}
                    src={ph.url}
                    alt={ph.caption}
                    className="max-w-[85%] rounded-lg"
                  />
                ))}
                {l.handoff && (
                  <p className="rounded-lg border border-dashed border-border p-2 text-xs text-muted-foreground">
                    Acá frena y avisa al equipo: {l.handoff} En una charla real
                    deja de contestar hasta que lo retomen.
                  </p>
                )}
              </div>
            ),
          )}
          {busy && <p className="text-muted-foreground">Escribiendo...</p>}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
        </div>
        <form
          className="flex items-end gap-2 border-t border-border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void send(text);
          }}
        >
          <textarea
            ref={input}
            aria-label="Mensaje del huésped"
            rows={2}
            maxLength={1000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send(text);
              }
            }}
            placeholder="Escribí como huésped"
            className="min-w-0 flex-1 resize-none rounded-lg border border-input bg-background p-2 text-base md:text-sm"
          />
          <Button
            type="submit"
            size="icon-lg"
            aria-label="Mandar"
            disabled={busy || !text.trim()}
          >
            <SendHorizontal />
          </Button>
        </form>
      </section>
    </>
  );
}
