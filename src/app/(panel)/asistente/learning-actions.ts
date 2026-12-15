"use server";
// Acciones del aprendizaje controlado del vendedor: cargar la respuesta a lo que no supo,
// descartar preguntas, importar información (texto, web o PDF) y aprobar o descartar
// sugerencias. Escriben con la sesión del usuario (RLS) y solo el dueño o el encargado pueden.
// La llamada a Claude del importador usa la clave secreta solo para registrar el costo.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { withinAiBudget } from "@/ai/client";
import {
  draftKnowledgeFromSource,
  MAX_PDF_BYTES,
  MAX_TEXT_CHARS,
  type ImportSource,
} from "@/ai/learning/import-knowledge";
import {
  approveSuggestion,
  rejectSuggestion,
  saveSuggestions,
} from "@/ai/learning/suggestions";
import {
  answerUnknownQuestion,
  dismissUnknownQuestion,
} from "@/ai/learning/unknown-questions";
import { fetchPage, type FetchPageResult } from "@/integrations/web/fetch-page";
import { getPanelContext } from "@/lib/auth";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import type { FormState } from "./actions";

async function manager() {
  const ctx = await getPanelContext();
  if (!ctx.current || !canManage(ctx, ctx.current.orgId, ctx.current.id)) return null;
  return {
    property: ctx.current,
    userId: ctx.user.id,
    supabase: await createClient(),
  };
}

const NO_PERMISSION: FormState = {
  ok: false,
  message: "Solo el dueño o el encargado pueden hacer esto.",
};

const Answer = z.object({
  question_id: z.uuid(),
  title: z.string().trim().min(1, "Falta el título").max(120),
  content: z.string().trim().min(1, "Falta la respuesta").max(2000),
  topic: z.string().trim().max(40).optional(),
});

export async function answerUnknownQuestionAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const c = await manager();
  if (!c) return NO_PERMISSION;
  const parsed = Answer.safeParse({
    question_id: formData.get("question_id"),
    title: formData.get("title"),
    content: formData.get("content"),
    topic: formData.get("topic") || undefined,
  });
  if (!parsed.success)
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Revisá los datos.",
    };
  const r = await answerUnknownQuestion(c.supabase, {
    orgId: c.property.orgId,
    propertyId: c.property.id,
    questionId: parsed.data.question_id,
    title: parsed.data.title,
    content: parsed.data.content,
    topic: parsed.data.topic || "general",
    userId: c.userId,
  });
  if (!r.ok)
    return {
      ok: false,
      message:
        r.reason === "not_found"
          ? "Esa pregunta ya se resolvió."
          : "No se pudo guardar. Probá de nuevo.",
    };
  revalidatePath("/asistente");
  return { ok: true, message: "Listo: desde ahora el asistente lo sabe." };
}

export async function dismissUnknownQuestionAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const c = await manager();
  if (!c) return NO_PERMISSION;
  const id = z.uuid().safeParse(formData.get("question_id"));
  if (!id.success) return { ok: false, message: "No se encontró." };
  await dismissUnknownQuestion(c.supabase, {
    propertyId: c.property.id,
    questionId: id.data,
    userId: c.userId,
  });
  revalidatePath("/asistente");
  return { ok: true, message: null };
}

const FETCH_ERRORS: Record<
  Exclude<FetchPageResult, { ok: true }>["reason"],
  string
> = {
  invalid_url:
    "La dirección no es válida. Pegá la dirección completa, por ejemplo https://tuhotel.com.ar",
  blocked_host: "Esa dirección no se puede leer desde acá.",
  dns_failed: "No encontramos esa página. Revisá la dirección.",
  timeout: "La página tardó demasiado en responder.",
  too_large: "La página es demasiado grande. Probá con una sección puntual.",
  not_html:
    "Esa dirección no es una página web. Si es un PDF, subilo como PDF.",
  http_error: "La página respondió con un error.",
  bad_redirect: "La página redirige a otro sitio. Pegá la dirección final.",
  empty: "La página no tiene texto para leer.",
};

export async function importKnowledgeAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const c = await manager();
  if (!c) return NO_PERMISSION;
  const kind = z.enum(["text", "url", "pdf"]).safeParse(formData.get("source"));
  if (!kind.success) return { ok: false, message: "Elegí qué vas a importar." };

  let source: ImportSource;
  let origin: "import_text" | "import_web" | "import_pdf";
  let ref: string | null = null;
  if (kind.data === "text") {
    const text = String(formData.get("text") ?? "").trim();
    if (text.length < 20)
      return { ok: false, message: "Pegá un texto un poco más largo." };
    if (text.length > MAX_TEXT_CHARS)
      return {
        ok: false,
        message: "El texto es demasiado largo. Partilo en dos partes.",
      };
    source = { kind: "text", text };
    origin = "import_text";
    ref = text.slice(0, 80);
  } else if (kind.data === "url") {
    const page = await fetchPage(String(formData.get("url") ?? ""));
    if (!page.ok) return { ok: false, message: FETCH_ERRORS[page.reason] };
    source = { kind: "web", url: page.url, title: page.title, text: page.text };
    origin = "import_web";
    ref = page.url;
  } else {
    const file = formData.get("pdf");
    if (!(file instanceof File) || file.size === 0)
      return { ok: false, message: "Elegí un archivo PDF." };
    if (file.size > MAX_PDF_BYTES)
      return {
        ok: false,
        message: "El PDF pesa más de 3,5 MB. Probá con uno más liviano.",
      };
    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-")
      return { ok: false, message: "El archivo no es un PDF." };
    source = {
      kind: "pdf",
      filename: file.name || "archivo.pdf",
      base64: bytes.toString("base64"),
    };
    origin = "import_pdf";
    ref = file.name.slice(0, 200) || null;
  }

  // La propiedad ya se validó con la sesión y canManage; la clave secreta es para ai_runs.
  const service = createServiceClient();
  if (!(await withinAiBudget(service, c.property.orgId, c.property.id)))
    return {
      ok: false,
      message: "Este alojamiento llegó a su tope mensual de IA.",
    };
  let items;
  try {
    ({ items } = await draftKnowledgeFromSource(service, {
      orgId: c.property.orgId,
      propertyId: c.property.id,
      propertyName: c.property.name,
      source,
    }));
  } catch {
    return {
      ok: false,
      message: "No pudimos leer el material. Probá de nuevo en un rato.",
    };
  }
  if (!items.length)
    return {
      ok: true,
      message: "No encontramos datos nuevos para cargar en ese material.",
    };
  const saved = await saveSuggestions(c.supabase, {
    orgId: c.property.orgId,
    propertyId: c.property.id,
    source: origin,
    sourceRef: ref,
    items,
  });
  if (!saved.ok)
    return { ok: false, message: "No se pudieron guardar las sugerencias." };
  revalidatePath("/asistente");
  return {
    ok: true,
    message: `Listo: ${saved.count} ${saved.count === 1 ? "punto para revisar" : "puntos para revisar"} abajo.`,
  };
}

const Approve = z.object({
  id: z.uuid(),
  title: z.string().trim().max(120).optional(),
  content: z.string().trim().max(2000).optional(),
  topic: z.string().trim().max(40).optional(),
});

export async function approveSuggestionAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const c = await manager();
  if (!c) return NO_PERMISSION;
  const opt = (k: string) => {
    const v = formData.get(k);
    return typeof v === "string" ? v : undefined;
  };
  const parsed = Approve.safeParse({
    id: formData.get("id"),
    title: opt("title"),
    content: opt("content"),
    topic: opt("topic"),
  });
  if (!parsed.success)
    return { ok: false, message: "Revisá el texto: es demasiado largo." };
  const { id, ...edits } = parsed.data;
  const r = await approveSuggestion(c.supabase, {
    orgId: c.property.orgId,
    propertyId: c.property.id,
    suggestionId: id,
    userId: c.userId,
    edits,
  });
  if (!r.ok)
    return {
      ok: false,
      message:
        r.reason === "not_found"
          ? "Esa sugerencia ya se resolvió."
          : r.reason === "invalid"
            ? "Falta el título o el texto, o el tema no es válido."
            : "No se pudo aprobar. Probá de nuevo.",
    };
  revalidatePath("/asistente");
  return {
    ok: true,
    message:
      r.kind === "instruction"
        ? "Aprobada. El cambio de instrucciones se publica después de correr las pruebas del vendedor."
        : "Aprobado y cargado.",
  };
}

export async function rejectSuggestionAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const c = await manager();
  if (!c) return NO_PERMISSION;
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) return { ok: false, message: "No se encontró." };
  await rejectSuggestion(c.supabase, {
    propertyId: c.property.id,
    suggestionId: id.data,
    userId: c.userId,
  });
  revalidatePath("/asistente");
  return { ok: true, message: null };
}
