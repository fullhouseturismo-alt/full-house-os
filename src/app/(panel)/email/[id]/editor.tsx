"use client";
// Editor de una campaña: datos, borrador con Claude, bloques, vista previa en celular y computadora,
// prueba a la propia casilla y envío.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Field, Section } from "@/components/desk/parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import {
  BLOCK_LABEL,
  emptyBlock,
  MAX_BLOCKS,
  TOPICS,
  type Block,
  type BlockType,
  type Topic,
} from "@/domain/email/content";
import { attempt, LOAD_ERROR } from "@/lib/load-error";
import { cn } from "@/lib/utils";
import {
  launchCampaignAction,
  previewAction,
  saveCampaignAction,
  saveTemplateAction,
  sendTestAction,
  writeDraftAction,
  type DraftInput,
} from "../actions";

type Photo = { path: string; url: string; alt: string };
export type SegmentOption = {
  id: string;
  name: string;
  text: string;
  total: number;
  reachable: number;
};
type Note = { ok: boolean; text: string } | null;
type Keyed = { key: number; block: Block };

const area =
  "w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm";

export function CampaignEditor({
  propertyId,
  campaignId,
  isDemo,
  initial,
  segments,
  photos,
  testEmail,
}: {
  propertyId: string;
  campaignId: string;
  isDemo: boolean;
  initial: {
    name: string;
    subject: string;
    previewText: string;
    topic: Topic;
    segmentId: string;
    blocks: Block[];
  };
  segments: SegmentOption[];
  photos: Photo[];
  testEmail: string;
}) {
  const router = useRouter();
  const nextKey = useRef(initial.blocks.length);
  const keyed = (blocks: Block[]): Keyed[] =>
    blocks.map((block) => ({ key: nextKey.current++, block }));
  const [name, setName] = useState(initial.name);
  const [subject, setSubject] = useState(initial.subject);
  const [previewText, setPreviewText] = useState(initial.previewText);
  const [topic, setTopic] = useState<Topic>(initial.topic);
  const [segmentId, setSegmentId] = useState(initial.segmentId);
  const [items, setItems] = useState<Keyed[]>(() =>
    initial.blocks.map((block, key) => ({ key, block })),
  );
  const [goal, setGoal] = useState("");
  const [aiNotes, setAiNotes] = useState<string[]>([]);
  const [notes, setNotes] = useState<Record<string, Note>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();
  const [when, setWhen] = useState<"now" | "later">("now");
  const [date, setDate] = useState("");
  const [asking, setAsking] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [wide, setWide] = useState(false);
  const [preview, setPreview] = useState<{
    html: string;
    subject: string;
    problems: string[];
  } | null>(null);
  const [previewError, setPreviewError] = useState(false);

  const blocks = items.map((i) => i.block);
  const content = JSON.stringify({ subject, previewText, blocks });
  const segment = segments.find((s) => s.id === segmentId);
  const draft = (): DraftInput => ({
    name,
    subject,
    previewText,
    topic,
    segmentId: segmentId || null,
    blocks,
  });

  // La vista previa la arma el servidor con el mismo código que arma el envío.
  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      const r = await attempt(() =>
        previewAction(propertyId, JSON.parse(content)),
      );
      if (!current) return;
      setPreviewError(!r.ok);
      if (r.ok) setPreview(r);
    }, 500);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [content, propertyId]);

  function run(
    what: string,
    work: () => Promise<{ ok: boolean; message?: string }>,
  ) {
    if (busy) return;
    setBusy(what);
    setNotes({});
    start(async () => {
      let note: Note;
      try {
        const r = await attempt(work);
        note = r.message ? { ok: r.ok, text: r.message } : null;
      } catch {
        note = {
          ok: false,
          text: "Se cortó la conexión. Recargá la página para ver cómo quedó.",
        };
      }
      setNotes({ [what]: note });
      setBusy(null);
    });
  }

  const change = (key: number, patch: Partial<Block>) =>
    setItems((list) =>
      list.map((i) =>
        i.key === key ? { ...i, block: { ...i.block, ...patch } as Block } : i,
      ),
    );
  const shift = (index: number, by: -1 | 1) =>
    setItems((list) => {
      const next = [...list];
      const [moved] = next.splice(index, 1);
      if (moved) next.splice(index + by, 0, moved);
      return next;
    });

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <div className="min-w-0 space-y-5">
        <Section title="Campaña">
          <div className="space-y-4">
            <Field label="Nombre (solo lo ves vos)" htmlFor="c-name">
              <Input
                id="c-name"
                value={name}
                maxLength={120}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label="A quién le llega" htmlFor="c-segment">
              <NativeSelect
                id="c-segment"
                className="w-full"
                value={segmentId}
                onChange={(e) => setSegmentId(e.target.value)}
              >
                <NativeSelectOption value="">
                  Elegí un segmento
                </NativeSelectOption>
                {segments.map((s) => (
                  <NativeSelectOption key={s.id} value={s.id}>
                    {s.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            {segment && (
              <p className="text-sm" data-testid="alcance">
                Son {segment.total}. Le podemos escribir a{" "}
                <strong>{segment.reachable}</strong>: el resto no aceptó recibir
                emails, se dio de baja o no tiene email.
              </p>
            )}
            <Field
              label="Tema"
              htmlFor="c-topic"
              hint="A quien eligió no recibir este tema no le llega."
            >
              <NativeSelect
                id="c-topic"
                className="w-full"
                value={topic}
                onChange={(e) => setTopic(e.target.value as Topic)}
              >
                {Object.entries(TOPICS).map(([k, label]) => (
                  <NativeSelectOption key={k} value={k}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          </div>
        </Section>

        <Section title="Borrador con Claude" testId="borrador-ia">
          <div className="space-y-3">
            <Field
              label="Qué querés lograr"
              htmlFor="c-goal"
              hint="Escribe con los datos que tenés cargados. No pone precios ni descuentos."
            >
              <textarea
                id="c-goal"
                rows={3}
                maxLength={1500}
                className={area}
                value={goal}
                placeholder="Ejemplo: que las parejas que ya vinieron reserven un fin de semana de marzo"
                onChange={(e) => setGoal(e.target.value)}
              />
            </Field>
            <Button
              type="button"
              variant="outline"
              disabled={busy !== null}
              onClick={() =>
                run("ia", async () => {
                  const r = await writeDraftAction(
                    propertyId,
                    goal,
                    segmentId || null,
                  );
                  if (!r.ok) return r;
                  setSubject(r.subject);
                  setPreviewText(r.previewText);
                  setItems(keyed(r.blocks));
                  setAiNotes(r.notes);
                  return {
                    ok: true,
                    message:
                      "Listo el borrador. Revisalo: reemplazó lo que había.",
                  };
                })
              }
            >
              {busy === "ia" ? "Escribiendo..." : "Escribir borrador"}
            </Button>
            <NoteLine note={notes.ia} testId="ia" />
            {aiNotes.length > 0 && (
              <div
                className="rounded-lg border border-warning/60 bg-warning/10 px-3 py-2 text-sm"
                data-testid="ia-confirmar"
              >
                <p className="font-medium">Confirmá antes de mandar:</p>
                <ul className="mt-1 list-disc space-y-1 pl-5">
                  {aiNotes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Section>

        <Section title="Contenido">
          <div className="space-y-4">
            <Field
              label="Asunto"
              htmlFor="c-subject"
              hint="Escribí {{nombre}} donde quieras el nombre del huésped."
            >
              <Input
                id="c-subject"
                value={subject}
                maxLength={150}
                onChange={(e) => setSubject(e.target.value)}
              />
            </Field>
            <Field
              label="Texto que se ve al lado del asunto"
              htmlFor="c-preview"
            >
              <Input
                id="c-preview"
                value={previewText}
                maxLength={150}
                onChange={(e) => setPreviewText(e.target.value)}
              />
            </Field>
            <ol className="space-y-3" data-testid="bloques">
              {items.map(({ key, block }, i) => (
                <li
                  key={key}
                  className="rounded-lg border border-border p-3"
                  data-testid="bloque"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">
                      {i + 1}. {BLOCK_LABEL[block.type]}
                    </span>
                    <span className="flex gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={i === 0}
                        aria-label={`Subir bloque ${i + 1}`}
                        onClick={() => shift(i, -1)}
                      >
                        ↑
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={i === items.length - 1}
                        aria-label={`Bajar bloque ${i + 1}`}
                        onClick={() => shift(i, 1)}
                      >
                        ↓
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`Sacar bloque ${i + 1}`}
                        onClick={() =>
                          setItems((l) => l.filter((x) => x.key !== key))
                        }
                      >
                        Sacar
                      </Button>
                    </span>
                  </div>
                  <BlockFields
                    id={`b${key}`}
                    n={i + 1}
                    block={block}
                    photos={photos}
                    onChange={(patch) => change(key, patch)}
                  />
                </li>
              ))}
            </ol>
            <div>
              <p className="mb-1.5 text-sm font-medium">Agregar</p>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(BLOCK_LABEL) as BlockType[]).map((t) => (
                  <Button
                    key={t}
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={items.length >= MAX_BLOCKS}
                    onClick={() =>
                      setItems((l) => [...l, ...keyed([emptyBlock(t)])])
                    }
                  >
                    {BLOCK_LABEL[t]}
                  </Button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-border pt-4">
              <Button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  run("guardar", () =>
                    saveCampaignAction(propertyId, campaignId, draft()),
                  )
                }
              >
                {busy === "guardar" ? "Guardando..." : "Guardar borrador"}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy !== null}
                title={testEmail}
                onClick={() =>
                  run("prueba", () =>
                    sendTestAction(propertyId, {
                      subject,
                      previewText,
                      blocks,
                    }),
                  )
                }
              >
                {busy === "prueba" ? "Mandando..." : "Mandarme una prueba"}
              </Button>
            </div>
            <NoteLine note={notes.guardar} testId="guardar" />
            <NoteLine note={notes.prueba} testId="prueba" />
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1 basis-48">
                <Field label="Guardar como plantilla" htmlFor="c-template">
                  <Input
                    id="c-template"
                    value={templateName}
                    maxLength={80}
                    placeholder="Nombre de la plantilla"
                    onChange={(e) => setTemplateName(e.target.value)}
                  />
                </Field>
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={busy !== null || !templateName.trim()}
                onClick={() =>
                  run("plantilla", () =>
                    saveTemplateAction(propertyId, templateName, blocks),
                  )
                }
              >
                Guardar plantilla
              </Button>
            </div>
            <NoteLine note={notes.plantilla} testId="plantilla" />
          </div>
        </Section>

        <Section title="Envío" testId="envio">
          <div className="space-y-3">
            {isDemo && (
              <p className="text-sm text-muted-foreground">
                En la demo el envío es simulado: queda todo anotado, pero a
                ningún huésped le llega un email.
              </p>
            )}
            <fieldset className="space-y-1">
              <legend className="sr-only">Cuándo sale</legend>
              {(
                [
                  ["now", "Ahora"],
                  ["later", "En otro momento"],
                ] as const
              ).map(([v, label]) => (
                <label
                  key={v}
                  className="flex min-h-9 items-center gap-2 text-sm"
                >
                  <input
                    type="radio"
                    name="when"
                    checked={when === v}
                    onChange={() => setWhen(v)}
                    className="size-4 accent-primary"
                  />
                  {label}
                </label>
              ))}
            </fieldset>
            {when === "later" && (
              <Field label="Día y hora" htmlFor="c-date">
                <Input
                  id="c-date"
                  type="datetime-local"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </Field>
            )}
            <p className="text-xs text-muted-foreground">
              Sale de 10 a 20.30 (domingos desde las 11) y de a poco. Nadie
              recibe más de uno por semana ni de tres por mes.
            </p>
            {asking && segment && (
              <p className="text-sm font-medium" data-testid="confirmar-envio">
                {when === "now" ? "Sale ahora" : "Queda programada"} para{" "}
                {segment.reachable}{" "}
                {segment.reachable === 1 ? "persona" : "personas"} de{" "}
                {segment.name}. ¿La mandamos?
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  if (!segment)
                    return setNotes({
                      enviar: { ok: false, text: "Elegí a quién le llega." },
                    });
                  if (when === "later" && !date)
                    return setNotes({
                      enviar: { ok: false, text: "Elegí el día y la hora." },
                    });
                  if (!asking) {
                    setNotes({});
                    return setAsking(true);
                  }
                  run("enviar", async () => {
                    const r = await launchCampaignAction(
                      propertyId,
                      campaignId,
                      draft(),
                      when === "now" ? "" : date,
                    );
                    setAsking(false);
                    if (r.ok) router.refresh();
                    return r;
                  });
                }}
              >
                {busy === "enviar"
                  ? "Enviando..."
                  : asking
                    ? "Sí, confirmar"
                    : when === "now"
                      ? "Enviar campaña"
                      : "Programar envío"}
              </Button>
              {asking && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() => setAsking(false)}
                >
                  No
                </Button>
              )}
            </div>
            <NoteLine note={notes.enviar} testId="enviar" />
          </div>
        </Section>
      </div>

      <aside className="min-w-0 lg:sticky lg:top-4">
        <Section
          title="Vista previa"
          testId="vista-previa"
          aside={
            <span className="flex gap-1">
              {[false, true].map((w) => (
                <Button
                  key={String(w)}
                  type="button"
                  size="sm"
                  variant={wide === w ? "default" : "ghost"}
                  aria-pressed={wide === w}
                  onClick={() => setWide(w)}
                >
                  {w ? "Computadora" : "Celular"}
                </Button>
              ))}
            </span>
          }
        >
          {previewError && (
            <p role="alert" className="mb-2 text-sm text-destructive">
              {LOAD_ERROR}.
            </p>
          )}
          {preview ? (
            <>
              <p className="mb-2 truncate text-sm">
                <span className="text-muted-foreground">Asunto:</span>{" "}
                {preview.subject || "sin asunto"}
              </p>
              <div className="overflow-x-auto rounded-lg border border-border bg-muted">
                <iframe
                  title="Vista previa del email"
                  srcDoc={preview.html}
                  sandbox=""
                  className={cn(
                    "mx-auto block h-[36rem]",
                    wide ? "w-[700px]" : "w-full max-w-[375px]",
                  )}
                />
              </div>
              {preview.problems.length > 0 && (
                <div className="mt-3 text-sm" data-testid="faltantes">
                  <p className="font-medium">Antes de mandar:</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
                    {preview.problems.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Armando...</p>
          )}
        </Section>
      </aside>
    </div>
  );
}

function NoteLine({ note, testId }: { note?: Note; testId: string }) {
  if (!note) return null;
  return (
    <p
      role={note.ok ? "status" : "alert"}
      data-testid={`${testId}-${note.ok ? "ok" : "error"}`}
      className={cn(
        "rounded-lg border px-3 py-2 text-sm",
        note.ok
          ? "border-success/50 bg-success/10"
          : "border-destructive/40 bg-destructive/10",
      )}
    >
      {note.text}
    </p>
  );
}

function BlockFields({
  id,
  n,
  block,
  photos,
  onChange,
}: {
  id: string;
  n: number;
  block: Block;
  photos: Photo[];
  onChange: (patch: Partial<Block>) => void;
}) {
  const label = (what: string) => `${what} del bloque ${n}`;
  switch (block.type) {
    case "image":
      return (
        <div className="space-y-3">
          {photos.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Todavía no hay fotos. Se cargan en Reservas web.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {photos.map((p) => (
                <button
                  key={p.path}
                  type="button"
                  aria-label={`Usar foto de ${p.alt}`}
                  aria-pressed={block.path === p.path}
                  onClick={() => onChange({ path: p.path, alt: p.alt })}
                  className={cn(
                    "overflow-hidden rounded-lg border-2",
                    block.path === p.path
                      ? "border-primary"
                      : "border-transparent",
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- miniatura ya achicada */}
                  <img src={p.url} alt="" className="h-16 w-24 object-cover" />
                </button>
              ))}
            </div>
          )}
          <Field label="Qué muestra la foto" htmlFor={id}>
            <Input
              id={id}
              aria-label={label("Descripción de la foto")}
              value={block.alt}
              maxLength={160}
              onChange={(e) => onChange({ alt: e.target.value })}
            />
          </Field>
        </div>
      );
    case "heading":
      return (
        <Input
          aria-label={label("Título")}
          value={block.text}
          maxLength={120}
          onChange={(e) => onChange({ text: e.target.value })}
        />
      );
    case "text":
      return (
        <textarea
          aria-label={label("Texto")}
          rows={6}
          className={area}
          value={block.text}
          maxLength={1500}
          onChange={(e) => onChange({ text: e.target.value })}
        />
      );
    case "offer":
      return (
        <div className="space-y-3">
          <Field label="Nombre de la propuesta" htmlFor={`${id}-t`}>
            <Input
              id={`${id}-t`}
              value={block.title}
              maxLength={120}
              onChange={(e) => onChange({ title: e.target.value })}
            />
          </Field>
          <Field label="De qué se trata" htmlFor={`${id}-x`}>
            <textarea
              id={`${id}-x`}
              rows={3}
              className={area}
              value={block.text}
              maxLength={600}
              onChange={(e) => onChange({ text: e.target.value })}
            />
          </Field>
          <Field
            label="Qué incluye"
            htmlFor={`${id}-i`}
            hint="Una cosa por renglón, hasta 8."
          >
            <textarea
              id={`${id}-i`}
              rows={3}
              className={area}
              defaultValue={block.includes.join("\n")}
              onChange={(e) =>
                onChange({
                  includes: e.target.value
                    .split("\n")
                    .map((x) => x.trim().slice(0, 120))
                    .filter(Boolean)
                    .slice(0, 8),
                })
              }
            />
          </Field>
        </div>
      );
    case "button":
      return (
        <div className="space-y-3">
          <Field label="Texto del botón" htmlFor={`${id}-l`}>
            <Input
              id={`${id}-l`}
              value={block.label}
              maxLength={40}
              onChange={(e) => onChange({ label: e.target.value })}
            />
          </Field>
          <Field
            label="A dónde lleva"
            htmlFor={`${id}-u`}
            hint="Vacío: a tu web de reservas. Otra dirección tiene que empezar con https://"
          >
            <Input
              id={`${id}-u`}
              inputMode="url"
              value={block.url}
              maxLength={500}
              placeholder="Tu web de reservas"
              onChange={(e) => onChange({ url: e.target.value })}
            />
          </Field>
        </div>
      );
    case "whatsapp":
      return (
        <div className="space-y-3">
          <Field label="Texto del botón" htmlFor={`${id}-l`}>
            <Input
              id={`${id}-l`}
              value={block.label}
              maxLength={40}
              onChange={(e) => onChange({ label: e.target.value })}
            />
          </Field>
          <Field label="Mensaje que le aparece escrito" htmlFor={`${id}-m`}>
            <textarea
              id={`${id}-m`}
              rows={2}
              className={area}
              value={block.message}
              maxLength={300}
              onChange={(e) => onChange({ message: e.target.value })}
            />
          </Field>
        </div>
      );
  }
}
