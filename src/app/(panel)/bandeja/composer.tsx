"use client";
// Compositor de respuestas. Con la ventana de 24 h abierta se escribe libre; cerrada, solo se
// puede mandar una plantilla aprobada (regla de WhatsApp), con sus variables.
import { useActionState, useRef, useState } from "react";
import { SendHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { sendReplyAction, type ActionState } from "./actions";
import { attempt } from "@/lib/load-error";

export type TemplateOption = {
  id: string;
  name: string;
  category: string;
  body: string;
};

const initial: ActionState = { ok: false, message: null };

function variableCount(body: string) {
  const nums = [...body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
  return nums.length ? Math.max(...nums) : 0;
}

export function Composer({
  conversationId,
  windowOpen,
  templates,
  costNote,
}: {
  conversationId: string;
  windowOpen: boolean;
  templates: TemplateOption[];
  costNote: string;
}) {
  const [mode, setMode] = useState<"text" | "template">(
    windowOpen ? "text" : "template",
  );
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [params, setParams] = useState<string[]>([]);
  const form = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(async (prev: ActionState, data: FormData) => {
    const result = await attempt(() => sendReplyAction(prev, data));
    if (result.ok) {
      form.current?.reset();
      setParams([]);
    }
    return result;
  }, initial);
  const template = templates.find((t) => t.id === templateId);
  const count = template ? variableCount(template.body) : 0;
  const preview = template?.body.replace(
    /\{\{(\d+)\}\}/g,
    (_, n: string) => params[Number(n) - 1] || `{{${n}}}`,
  );

  return (
    <form
      ref={form}
      action={action}
      className="border-t border-border p-3"
      data-testid="composer"
    >
      <input type="hidden" name="conversationId" value={conversationId} />
      <input type="hidden" name="mode" value={mode} />
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        {windowOpen ? (
          <>
            <button
              type="button"
              onClick={() => setMode("text")}
              className={
                mode === "text"
                  ? "font-medium underline underline-offset-4"
                  : "text-muted-foreground"
              }
            >
              Mensaje
            </button>
            <button
              type="button"
              onClick={() => setMode("template")}
              className={
                mode === "template"
                  ? "font-medium underline underline-offset-4"
                  : "text-muted-foreground"
              }
            >
              Plantilla
            </button>
          </>
        ) : (
          <span className="rounded bg-warning/25 px-2 py-0.5 font-medium">
            Ventana cerrada: solo plantillas aprobadas.
          </span>
        )}
        <span className="ml-auto text-muted-foreground">{costNote}</span>
      </div>

      {mode === "text" ? (
        <div className="flex items-end gap-2">
          <label htmlFor={`body-${conversationId}`} className="sr-only">
            Respuesta
          </label>
          <textarea
            id={`body-${conversationId}`}
            name="body"
            rows={2}
            maxLength={4096}
            placeholder="Escribí tu respuesta..."
            className="min-h-11 flex-1 resize-y rounded-lg border border-input bg-transparent px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey))
                form.current?.requestSubmit();
            }}
          />
          <Button type="submit" disabled={pending} aria-label="Enviar">
            <SendHorizontal />{" "}
            <span className="hidden sm:inline">
              {pending ? "Enviando..." : "Enviar"}
            </span>
          </Button>
        </div>
      ) : templates.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No hay plantillas aprobadas para este alojamiento.
        </p>
      ) : (
        <div className="space-y-2">
          <label className="block text-sm">
            <span className="sr-only">Plantilla</span>
            <select
              name="templateId"
              value={templateId}
              onChange={(e) => {
                setTemplateId(e.target.value);
                setParams([]);
              }}
              className="h-9 w-full rounded-lg border border-input bg-transparent px-2 text-sm"
            >
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} (
                  {t.category === "marketing" ? "marketing" : "utilidad"})
                </option>
              ))}
            </select>
          </label>
          {Array.from({ length: count }, (_, i) => (
            <label key={`${templateId}-${i}`} className="block text-sm">
              Variable {i + 1}
              <input
                name="param"
                required
                maxLength={200}
                value={params[i] ?? ""}
                onChange={(e) =>
                  setParams((p) =>
                    Object.assign([...p], { [i]: e.target.value }),
                  )
                }
                className="mt-1 h-9 w-full rounded-lg border border-input bg-transparent px-2 text-base md:text-sm"
              />
            </label>
          ))}
          <p
            className="rounded-lg bg-muted px-3 py-2 text-sm"
            data-testid="template-preview"
          >
            {preview}
          </p>
          <Button type="submit" disabled={pending}>
            <SendHorizontal /> {pending ? "Enviando..." : "Enviar plantilla"}
          </Button>
        </div>
      )}
      {state.message && (
        <p
          role={state.ok ? "status" : "alert"}
          className={
            state.ok ? "mt-2 text-sm" : "mt-2 text-sm text-destructive"
          }
        >
          {state.message}
        </p>
      )}
    </form>
  );
}
