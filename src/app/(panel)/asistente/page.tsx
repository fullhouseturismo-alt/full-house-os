// Pantalla Asistente: cómo trabaja el vendedor IA de este alojamiento (modo, nombre, encargado,
// transferencia, palancas de venta, tono), sus políticas y la información que puede contar.
import type { Metadata } from "next";
import { MessageSquareText } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { botSettingsFrom, LEVER_KINDS } from "@/domain/sales/bot-settings";
import { getPanelContext } from "@/lib/auth";
import { BOT_MODE, LEVER_LABELS, POLICY_TOPICS } from "@/lib/labels";
import { canManage, canSell } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import {
  deleteKnowledgeAction,
  saveBotSettingsAction,
  saveKnowledgeAction,
  savePoliciesAction,
} from "./actions";
import { SaveForm } from "./save-form";

export const metadata: Metadata = { title: "Asistente" };

const textarea =
  "w-full rounded-lg border border-input bg-background p-2 text-sm disabled:opacity-60";

const MODE_HELP: Record<string, string> = {
  off: "No responde. Todo lo atiende el equipo.",
  shadow:
    "Escribe cada respuesta como borrador. Alguien la aprueba en la bandeja o respondiendo 1 al aviso por WhatsApp.",
  copilot:
    "Manda solo lo simple (preguntas frecuentes y cotizaciones). El resto queda en borrador.",
  autopilot:
    "Responde solo, con una demora natural. Igual pasa a una persona cuando hace falta.",
};

export default async function AsistentePage() {
  const ctx = await getPanelContext();
  if (!ctx.current) {
    return (
      <EmptyState
        className="mt-8"
        icon={<MessageSquareText />}
        title="Elegí un alojamiento"
        description="Arriba, en el selector."
      />
    );
  }
  const property = ctx.current;
  const manage = canManage(ctx, property.orgId);
  const editKnowledge = manage || canSell(ctx, property.orgId);
  const supabase = await createClient();
  const [{ data: row }, { data: policies }, { data: knowledge }] =
    await Promise.all([
      supabase
        .from("properties")
        .select("settings")
        .eq("id", property.id)
        .single(),
      supabase
        .from("policies")
        .select("topic, text")
        .eq("property_id", property.id),
      supabase
        .from("knowledge_items")
        .select("id, topic, title, content")
        .eq("property_id", property.id)
        .order("topic")
        .order("title"),
    ]);
  const s = botSettingsFrom(row?.settings);
  const policyText = new Map((policies ?? []).map((p) => [p.topic, p.text]));
  const levers = (kind: string) =>
    s.sales_levers
      .filter((l) => l.kind === kind)
      .map((l) => l.text)
      .join("\n");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Asistente"
        description="Lo que sabe y cómo trabaja el vendedor IA de este alojamiento. Precios y disponibilidad los toma siempre del calendario."
        actions={
          <Badge variant="outline">
            Modo: {BOT_MODE[s.mode].split(" (")[0]}
          </Badge>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Cómo trabaja</CardTitle>
          <CardDescription>
            {manage
              ? "Lo cambian el dueño y el encargado."
              : "Solo el dueño o el encargado pueden cambiar esto."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SaveForm action={saveBotSettingsAction} testId="bot-settings">
            <fieldset disabled={!manage} className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="mode">Modo</Label>
                <NativeSelect
                  id="mode"
                  name="mode"
                  defaultValue={s.mode}
                  className="w-full"
                >
                  {Object.entries(BOT_MODE).map(([k, label]) => (
                    <NativeSelectOption key={k} value={k}>
                      {label}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                <ul className="space-y-0.5 text-xs text-muted-foreground">
                  {Object.entries(MODE_HELP).map(([k, help]) => (
                    <li key={k}>
                      <span className="font-medium">
                        {BOT_MODE[k as keyof typeof BOT_MODE].split(" (")[0]}:
                      </span>{" "}
                      {help}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="space-y-2">
                <Label htmlFor="assistant_name">
                  Nombre con el que se presenta
                </Label>
                <Input
                  id="assistant_name"
                  name="assistant_name"
                  defaultValue={s.assistant_name}
                  maxLength={40}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="max_group">
                  Grupos de más de cuántas personas pasan a una persona
                </Label>
                <Input
                  id="max_group"
                  name="max_group"
                  type="number"
                  min={2}
                  max={100}
                  defaultValue={s.max_group}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="manager_name">
                  Encargado (cómo lo nombra el bot)
                </Label>
                <Input
                  id="manager_name"
                  name="manager_name"
                  defaultValue={s.manager_name}
                  maxLength={60}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="manager_phone">
                  WhatsApp del encargado, para avisos
                </Label>
                <Input
                  id="manager_phone"
                  name="manager_phone"
                  defaultValue={s.manager_phone ?? ""}
                  placeholder="351 15 555 1234"
                  inputMode="tel"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="bank_alias">Alias para transferencia</Label>
                <Input
                  id="bank_alias"
                  name="bank_alias"
                  defaultValue={s.bank_transfer?.alias ?? ""}
                  maxLength={60}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="bank_holder">Titular de la cuenta</Label>
                <Input
                  id="bank_holder"
                  name="bank_holder"
                  defaultValue={s.bank_transfer?.holder ?? ""}
                  maxLength={120}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="bank_cbu">CBU o CVU (opcional)</Label>
                <Input
                  id="bank_cbu"
                  name="bank_cbu"
                  defaultValue={s.bank_transfer?.cbu ?? ""}
                  maxLength={30}
                  inputMode="numeric"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="bank_name">Banco (opcional)</Label>
                <Input
                  id="bank_name"
                  name="bank_name"
                  defaultValue={s.bank_transfer?.bank ?? ""}
                  maxLength={60}
                />
              </div>

              <div className="space-y-1 md:col-span-2">
                <h3 className="text-sm font-medium">Palancas de venta</h3>
                <p className="text-xs text-muted-foreground">
                  El vendedor nunca baja el precio. Cuando el precio o una duda
                  frenan la venta, ofrece esto. Una por línea.
                </p>
              </div>
              {LEVER_KINDS.map((kind) => (
                <div key={kind} className="space-y-2">
                  <Label htmlFor={`lever_${kind}`}>
                    {LEVER_LABELS[kind].label}
                  </Label>
                  <textarea
                    id={`lever_${kind}`}
                    name={`lever_${kind}`}
                    rows={2}
                    defaultValue={levers(kind)}
                    placeholder={LEVER_LABELS[kind].hint}
                    className={textarea}
                  />
                </div>
              ))}

              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="house_phrases">
                  Frases de la casa (opcional, una por línea)
                </Label>
                <textarea
                  id="house_phrases"
                  name="house_phrases"
                  rows={2}
                  defaultValue={s.tone.house_phrases.join("\n")}
                  className={textarea}
                />
                <div className="flex flex-wrap gap-4 text-sm">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      name="formal"
                      defaultChecked={s.tone.formal}
                    />{" "}
                    Tratar de usted
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      name="emojis"
                      defaultChecked={s.tone.emojis}
                    />{" "}
                    Puede usar emojis
                  </label>
                </div>
              </div>
            </fieldset>
          </SaveForm>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Políticas</CardTitle>
          <CardDescription>
            El vendedor las cita tal cual. Lo que quede vacío, no lo promete:
            deriva a una persona.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SaveForm action={savePoliciesAction} testId="policies">
            <fieldset disabled={!manage} className="grid gap-4 md:grid-cols-2">
              {Object.entries(POLICY_TOPICS).map(([topic, t]) => (
                <div key={topic} className="space-y-2">
                  <Label htmlFor={`policy_${topic}`}>{t.label}</Label>
                  <textarea
                    id={`policy_${topic}`}
                    name={`policy_${topic}`}
                    rows={4}
                    maxLength={1500}
                    defaultValue={policyText.get(topic) ?? ""}
                    placeholder={t.hint}
                    className={textarea}
                  />
                </div>
              ))}
            </fieldset>
          </SaveForm>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Información del alojamiento</CardTitle>
          <CardDescription>
            Llegada, servicios, qué hacer en la zona, wifi: todo lo que el
            vendedor puede contar.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4" data-testid="knowledge">
          {(knowledge ?? []).map((k) => (
            <div key={k.id} className="rounded-lg border border-border p-3">
              <SaveForm
                action={saveKnowledgeAction}
                testId={`knowledge-${k.id}`}
                variant="outline"
              >
                <input type="hidden" name="id" value={k.id} />
                <input type="hidden" name="topic" value={k.topic} />
                <fieldset disabled={!editKnowledge} className="space-y-2">
                  <Label htmlFor={`title-${k.id}`} className="sr-only">
                    Título
                  </Label>
                  <Input
                    id={`title-${k.id}`}
                    name="title"
                    defaultValue={k.title}
                    maxLength={120}
                    className="font-medium"
                  />
                  <Label htmlFor={`content-${k.id}`} className="sr-only">
                    Texto
                  </Label>
                  <textarea
                    id={`content-${k.id}`}
                    name="content"
                    rows={3}
                    maxLength={2000}
                    defaultValue={k.content}
                    className={textarea}
                  />
                </fieldset>
              </SaveForm>
              {editKnowledge && (
                <SaveForm
                  action={deleteKnowledgeAction}
                  testId={`knowledge-delete-${k.id}`}
                  submitLabel="Borrar"
                  variant="ghost"
                  className="-mt-1 flex justify-end"
                >
                  <input type="hidden" name="id" value={k.id} />
                </SaveForm>
              )}
            </div>
          ))}
          {editKnowledge && (
            <div className="rounded-lg border border-dashed border-border p-3">
              <h3 className="mb-2 text-sm font-medium">Agregar información</h3>
              <SaveForm
                action={saveKnowledgeAction}
                testId="knowledge-new"
                submitLabel="Agregar"
                resetOnSuccess
              >
                <div className="space-y-2">
                  <Label htmlFor="new-title">Título</Label>
                  <Input
                    id="new-title"
                    name="title"
                    placeholder="Ejemplo: Cómo llegar"
                    maxLength={120}
                    required
                  />
                  <Label htmlFor="new-content">Texto</Label>
                  <textarea
                    id="new-content"
                    name="content"
                    rows={3}
                    maxLength={2000}
                    required
                    className={textarea}
                  />
                </div>
              </SaveForm>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
