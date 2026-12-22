"use client";
// Caja para preguntar, con ejemplos que se mandan con un toque.
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { attempt } from "@/lib/load-error";
import { askAction } from "./actions";

export function AskBox({
  propertyId,
  examples,
}: {
  propertyId: string;
  examples: string[];
}) {
  const router = useRouter();
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const [asked, setAsked] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function ask(question: string) {
    if (pending || question.trim().length < 4) {
      box.current?.focus();
      return;
    }
    const fd = new FormData();
    fd.set("propertyId", propertyId);
    fd.set("question", question);
    setAsked(question);
    setError(null);
    start(async () => {
      try {
        const r = await attempt(() => askAction(fd));
        if (r.ok) {
          setText("");
          router.refresh();
        } else setError(r.message);
      } catch {
        setError("Se cortó la conexión. Probá de nuevo.");
      }
    });
  }

  return (
    <div className="space-y-3">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(text);
        }}
        className="space-y-2"
        data-testid="preguntar"
      >
        <label htmlFor="pregunta" className="text-sm font-medium">
          Tu pregunta
        </label>
        <textarea
          id="pregunta"
          ref={box}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              ask(text);
            }
          }}
          rows={2}
          maxLength={600}
          placeholder="¿Cuánto facturamos el mes pasado?"
          className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
        />
        <Button type="submit" disabled={pending}>
          {pending ? "Buscando..." : "Preguntar"}
        </Button>
      </form>
      <div className="flex flex-wrap gap-2" aria-label="Ejemplos" role="group">
        {examples.map((x) => (
          <button
            key={x}
            type="button"
            disabled={pending}
            onClick={() => ask(x)}
            className="rounded-full border border-border px-3 py-1.5 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-60"
          >
            {x}
          </button>
        ))}
      </div>
      <div aria-live="polite">
        {pending && (
          <p className="text-sm text-muted-foreground" data-testid="buscando">
            Buscando en tus datos: {asked}
          </p>
        )}
        {error && !pending && (
          <p
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm"
          >
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
