"use client";
// Piezas con estado de la pantalla Asistente para el aprendizaje del vendedor: el importador de
// información (texto, web o PDF) y cada sugerencia para revisar (editar, aprobar o descartar).
import { useActionState, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import type { FormState } from "./actions";
import {
  approveSuggestionAction,
  importKnowledgeAction,
  rejectSuggestionAction,
} from "./learning-actions";

const initial: FormState = { ok: false, message: null };
const textarea =
  "w-full rounded-lg border border-input bg-background p-2 text-sm disabled:opacity-60";

function Status({ state }: { state: FormState }) {
  if (!state.message) return null;
  return (
    <p
      role="status"
      className={
        state.ok ? "text-sm text-muted-foreground" : "text-sm text-destructive"
      }
    >
      {state.message}
    </p>
  );
}

const SOURCES = [
  { value: "text", label: "Pegar texto" },
  { value: "url", label: "Página web" },
  { value: "pdf", label: "PDF" },
] as const;

export function ImportForm() {
  const [source, setSource] = useState<"text" | "url" | "pdf">("text");
  const [state, run, pending] = useActionState(importKnowledgeAction, initial);
  return (
    <form action={run} data-testid="import-form" className="space-y-3">
      <fieldset className="flex flex-wrap gap-2" disabled={pending}>
        <legend className="sr-only">Qué vas a importar</legend>
        {SOURCES.map((s) => (
          <label
            key={s.value}
            data-testid={`import-source-${s.value}`}
            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm ${
              source === s.value
                ? "border-primary bg-primary/5"
                : "border-border"
            }`}
          >
            <input
              type="radio"
              name="source"
              value={s.value}
              checked={source === s.value}
              onChange={() => setSource(s.value)}
              className="sr-only"
            />
            {s.label}
          </label>
        ))}
      </fieldset>

      {source === "text" && (
        <div className="space-y-2">
          <Label htmlFor="import-text">Texto</Label>
          <textarea
            id="import-text"
            name="text"
            rows={6}
            maxLength={60000}
            placeholder="Pegá lo que tengas: respuestas rápidas de WhatsApp, la descripción de Booking, el reglamento interno."
            className={textarea}
            data-testid="import-text"
          />
        </div>
      )}
      {source === "url" && (
        <div className="space-y-2">
          <Label htmlFor="import-url">Dirección de la página</Label>
          <Input
            id="import-url"
            name="url"
            type="url"
            inputMode="url"
            placeholder="https://tuhotel.com.ar/servicios"
            data-testid="import-url"
          />
          <p className="text-xs text-muted-foreground">
            Se lee una sola página. Si la información está repartida, importá
            cada sección por separado.
          </p>
        </div>
      )}
      {source === "pdf" && (
        <div className="space-y-2">
          <Label htmlFor="import-pdf">Archivo PDF (hasta 3,5 MB)</Label>
          <Input
            id="import-pdf"
            name="pdf"
            type="file"
            accept="application/pdf,.pdf"
            data-testid="import-pdf"
          />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          size="sm"
          disabled={pending}
          data-testid="import-submit"
        >
          {pending ? "Leyendo... puede tardar un minuto" : "Armar borrador"}
        </Button>
        <Status state={state} />
      </div>
    </form>
  );
}

export type SuggestionView = {
  id: string;
  kind: "knowledge" | "policy" | "instruction";
  source: string;
  topic: string | null;
  title: string | null;
  content: string;
  rationale: string | null;
};

const KIND_LABEL: Record<SuggestionView["kind"], string> = {
  knowledge: "Dato",
  policy: "Política",
  instruction: "Instrucciones",
};

const SOURCE_LABEL: Record<string, string> = {
  import_web: "de la web",
  import_pdf: "del PDF",
  import_text: "del texto",
  weekly_review: "de la revisión semanal",
};

export function SuggestionItem({
  s,
  policyTopics,
  canDecide,
}: {
  s: SuggestionView;
  policyTopics: { value: string; label: string }[];
  canDecide: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [approveState, approve, approving] = useActionState(
    approveSuggestionAction,
    initial,
  );
  const [rejectState, reject, rejecting] = useActionState(
    rejectSuggestionAction,
    initial,
  );
  const busy = approving || rejecting;
  const policyLabel =
    s.kind === "policy"
      ? (policyTopics.find((t) => t.value === s.topic)?.label ?? s.topic)
      : null;

  return (
    <div
      className="rounded-lg border border-border p-3"
      data-testid={`suggestion-${s.id}`}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Badge variant="outline">{KIND_LABEL[s.kind]}</Badge>
        <span className="text-xs text-muted-foreground">
          {SOURCE_LABEL[s.source] ?? s.source}
        </span>
      </div>
      <form action={approve} className="space-y-2">
        <input type="hidden" name="id" value={s.id} />
        {editing ? (
          <>
            {s.kind === "policy" ? (
              <div className="space-y-1">
                <Label htmlFor={`topic-${s.id}`}>Tema</Label>
                <NativeSelect
                  id={`topic-${s.id}`}
                  name="topic"
                  defaultValue={s.topic ?? "other"}
                  className="w-full"
                >
                  {policyTopics.map((t) => (
                    <NativeSelectOption key={t.value} value={t.value}>
                      {t.label}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
            ) : (
              <div className="space-y-1">
                <Label htmlFor={`title-${s.id}`}>Título</Label>
                <Input
                  id={`title-${s.id}`}
                  name="title"
                  defaultValue={s.title ?? ""}
                  maxLength={120}
                />
              </div>
            )}
            <div className="space-y-1">
              <Label htmlFor={`content-${s.id}`}>Texto</Label>
              <textarea
                id={`content-${s.id}`}
                name="content"
                rows={4}
                maxLength={s.kind === "policy" ? 1500 : 2000}
                defaultValue={s.content}
                className={textarea}
                data-testid={`suggestion-content-${s.id}`}
              />
            </div>
          </>
        ) : (
          <div className="space-y-1">
            <p className="text-sm font-medium">
              {s.kind === "policy" ? policyLabel : s.title}
            </p>
            <p className="text-sm whitespace-pre-line">{s.content}</p>
          </div>
        )}
        {s.rationale && (
          <p className="text-xs text-muted-foreground">
            Por qué: {s.rationale}
          </p>
        )}
        {s.kind === "instruction" && (
          <p className="text-xs text-muted-foreground">
            Aprobarla no cambia al asistente en el acto: un cambio de
            instrucciones se publica recién después de correr las pruebas del
            vendedor.
          </p>
        )}
        {canDecide && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              type="submit"
              size="sm"
              disabled={busy}
              data-testid={`suggestion-approve-${s.id}`}
            >
              {approving ? "Aprobando..." : "Aprobar"}
            </Button>
            {!editing && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => setEditing(true)}
                data-testid={`suggestion-edit-${s.id}`}
              >
                Editar
              </Button>
            )}
            <Button
              type="submit"
              size="sm"
              variant="ghost"
              disabled={busy}
              formAction={reject}
              data-testid={`suggestion-reject-${s.id}`}
            >
              {rejecting ? "Descartando..." : "Descartar"}
            </Button>
            <Status state={approveState.message ? approveState : rejectState} />
          </div>
        )}
      </form>
    </div>
  );
}
