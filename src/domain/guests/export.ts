// Junta todo lo que el sistema sabe de un huésped, en hojas legibles, para entregárselo cuando lo pide
// (derecho de acceso, Ley 25.326). Lee con la sesión de quien exporta: sale solo lo que esa persona ve.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import {
  BOOKING_CHANNEL,
  CONSENT_KIND,
  CONTACT_CHANNEL,
  CONVERSATION_CHANNEL,
  EVENT_LABEL,
  IDENTITY_KIND,
  RESERVATION_STATUS,
} from "@/lib/labels";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { fetchAllPages } from "@/lib/supabase/pages";

type Db = SupabaseClient<Database>;
export type Sheet = { name: string; columns: string[]; rows: string[][] };

const day = (d: string | null) => (d ? formatDate(`${d}T12:00:00Z`) : "");
const at = (d: string | null) => (d ? formatDateTime(d) : "");
const yes = (b: boolean | null) => (b === null ? "" : b ? "Sí" : "No");
const money = (c: number | null, cur: string | null) =>
  c === null ? "" : formatMoney(c, cur === "USD" ? "USD" : "ARS");

/** null: la ficha no existe o ya no tiene datos. */
export async function guestExport(
  db: Db,
  guestId: string,
): Promise<{ sheets: Sheet[]; orgId: string } | null> {
  const { data: g, error } = await db
    .from("guests")
    .select("*")
    .eq("id", guestId)
    .is("merged_into", null)
    .is("erased_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!g) return null;

  /** Una exportación a medias sería peor que ninguna: ante cualquier error, se corta. */
  async function all<T>(
    page: Parameters<typeof fetchAllPages<T>>[0],
  ): Promise<T[]> {
    const r = await fetchAllPages(page);
    if (r.error) throw new Error("No se pudo leer todo el historial");
    return r.data;
  }

  const [
    identities,
    consents,
    messages,
    reservations,
    people,
    orders,
    surveys,
    feedback,
    events,
    contacts,
  ] = await Promise.all([
    all((a, b) =>
      db
        .from("guest_identities")
        .select("kind, value, first_seen_at")
        .eq("guest_id", guestId)
        .order("id")
        .range(a, b),
    ),
    all((a, b) =>
      db
        .from("consents")
        .select("kind, granted, source, at, text_shown")
        .eq("guest_id", guestId)
        .order("at")
        .order("id")
        .range(a, b),
    ),
    all((a, b) =>
      db
        .from("messages")
        .select(
          "sent_at, direction, body, transcript, media_type, draft_status, conversations!inner(channel, guest_id)",
        )
        .eq("conversations.guest_id", guestId)
        .order("sent_at")
        .order("id")
        .range(a, b),
    ),
    all((a, b) =>
      db
        .from("reservations")
        .select(
          "check_in, check_out, status, channel, adults, children, total_cents, paid_cents, currency, special_requests, properties(name), unit_types(name)",
        )
        .eq("guest_id", guestId)
        .order("check_in")
        .order("id")
        .range(a, b),
    ),
    all((a, b) =>
      db
        .from("guest_registrations")
        .select(
          "id, first_name, last_name, document_type, nationality, birth_date, address, vehicle_plate, completed_at",
        )
        .eq("guest_id", guestId)
        .order("id")
        .range(a, b),
    ),
    all((a, b) =>
      db
        .from("orders")
        .select("created_at, items, total_cents, currency")
        .eq("guest_id", guestId)
        .order("created_at")
        .order("id")
        .range(a, b),
    ),
    all((a, b) =>
      db
        .from("survey_responses")
        .select("created_at, nps, score, answers")
        .eq("guest_id", guestId)
        .order("created_at")
        .order("id")
        .range(a, b),
    ),
    all((a, b) =>
      db
        .from("feedback_items")
        .select("created_at, aspect, quote")
        .eq("guest_id", guestId)
        .order("created_at")
        .order("id")
        .range(a, b),
    ),
    all((a, b) =>
      db
        .from("events")
        .select("occurred_at, name, ad_platform")
        .eq("guest_id", guestId)
        .order("occurred_at")
        .order("id")
        .range(a, b),
    ),
    all((a, b) =>
      db
        .from("contact_log")
        .select("send_at, channel, topic, purpose")
        .eq("guest_id", guestId)
        .eq("decision", "sent")
        .order("created_at")
        .order("id")
        .range(a, b),
    ),
  ]);

  const documents = new Map<string, string>();
  for (let i = 0; i < people.length; i += 500) {
    const { data, error: e } = await db.rpc("read_guest_documents", {
      p_ids: people.slice(i, i + 500).map((p) => p.id),
      p_purpose: "pedido_del_huesped",
    });
    if (e) throw new Error("No se pudieron leer los documentos");
    for (const d of data) documents.set(d.registration_id, d.document_number);
  }

  const facts: [string, string | null][] = [
    ["Nombre", g.display_name],
    ["Nombre de pila", g.first_name],
    ["Apellido", g.last_name],
    ["Email", g.email],
    ["Teléfono", g.phone_e164],
    ["Ciudad", g.city],
    ["País", g.country],
    ["Idioma", g.language],
    ["Cumpleaños", day(g.birthday)],
    ["Viaja con chicos", yes(g.has_children)],
    ["Edades de los chicos", g.children_ages?.join(", ") ?? null],
    ["Viaja con mascota", yes(g.has_pets)],
    ["Etiquetas", g.tags.join(", ")],
    ["Notas", g.notes],
    [
      "Preferencias",
      Object.entries((g.preferences ?? {}) as Record<string, unknown>)
        .map(
          ([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`,
        )
        .join("; "),
    ],
    ["Primer contacto", at(g.first_seen_at)],
  ];

  const sheets: Sheet[] = [
    {
      name: "Datos",
      columns: ["Dato", "Valor"],
      rows: facts.flatMap(([k, v]) => (v ? [[k, v]] : [])),
    },
    {
      name: "Identificadores",
      columns: ["Tipo", "Valor", "Desde"],
      rows: identities.map((i) => [
        IDENTITY_KIND[i.kind] ?? i.kind,
        i.value,
        at(i.first_seen_at),
      ]),
    },
    {
      name: "Permisos",
      columns: ["Permiso", "Aceptó", "Cuándo", "Texto que vio"],
      rows: consents.map((c) => [
        CONSENT_KIND[c.kind] ?? c.kind,
        c.granted ? "Sí" : "No",
        at(c.at),
        c.text_shown ?? "",
      ]),
    },
    {
      name: "Mensajes",
      columns: ["Cuándo", "Canal", "De", "Mensaje"],
      // Los borradores que nunca se mandaron no son parte de la conversación.
      rows: messages
        .filter(
          (m) => m.draft_status !== "proposed" && m.draft_status !== "rejected",
        )
        .map((m) => [
          at(m.sent_at),
          CONVERSATION_CHANNEL[m.conversations.channel],
          m.direction === "in" ? "Huésped" : "Alojamiento",
          m.body ?? m.transcript ?? (m.media_type ? "(archivo)" : ""),
        ]),
    },
    {
      name: "Reservas",
      columns: [
        "Alojamiento",
        "Unidad",
        "Entrada",
        "Salida",
        "Estado",
        "Canal",
        "Personas",
        "Total",
        "Pagado",
        "Pedidos especiales",
      ],
      rows: reservations.map((r) => [
        r.properties?.name ?? "",
        r.unit_types?.name ?? "",
        day(r.check_in),
        day(r.check_out),
        RESERVATION_STATUS[r.status],
        BOOKING_CHANNEL[r.channel],
        String(r.adults + r.children),
        money(r.total_cents, r.currency),
        money(r.paid_cents, r.currency),
        r.special_requests ?? "",
      ]),
    },
    {
      name: "Ficha de pasajeros",
      columns: [
        "Nombre",
        "Apellido",
        "Documento",
        "Número",
        "Nacionalidad",
        "Nacimiento",
        "Domicilio",
        "Patente",
        "Completada",
      ],
      rows: people.map((p) => [
        p.first_name,
        p.last_name,
        p.document_type ?? "",
        documents.get(p.id) ?? "",
        p.nationality ?? "",
        day(p.birth_date),
        p.address ?? "",
        p.vehicle_plate ?? "",
        at(p.completed_at),
      ]),
    },
    {
      name: "Consumos",
      columns: ["Cuándo", "Qué", "Total"],
      rows: orders.map((o) => [
        at(o.created_at),
        (Array.isArray(o.items) ? o.items : [])
          .map((i) =>
            i &&
            typeof i === "object" &&
            !Array.isArray(i) &&
            typeof i.name === "string"
              ? i.name
              : "",
          )
          .filter(Boolean)
          .join(", "),
        money(o.total_cents, o.currency),
      ]),
    },
    {
      name: "Opiniones",
      columns: ["Cuándo", "Qué"],
      rows: [
        ...surveys.map((s) => [
          at(s.created_at),
          [
            s.nps !== null && `Recomendaría ${s.nps} de 10`,
            s.score !== null && `Puntaje ${s.score} de 5`,
            ...Object.values(
              (s.answers ?? {}) as Record<string, unknown>,
            ).filter((v) => typeof v === "string" && v),
          ]
            .filter(Boolean)
            .join(". "),
        ]),
        ...feedback.map((f) => [
          at(f.created_at),
          `${f.aspect}${f.quote ? `: ${f.quote}` : ""}`,
        ]),
      ],
    },
    {
      name: "Actividad",
      columns: ["Cuándo", "Qué", "Anuncio"],
      rows: events.map((e) => [
        at(e.occurred_at),
        EVENT_LABEL[e.name] ?? e.name,
        e.ad_platform ?? "",
      ]),
    },
    {
      name: "Mensajes programados",
      columns: ["Cuándo", "Canal", "Tema"],
      rows: contacts.map((c) => [
        at(c.send_at),
        c.channel ? CONTACT_CHANNEL[c.channel] : "",
        c.topic ?? c.purpose,
      ]),
    },
  ];
  return { sheets: sheets.filter((s) => s.rows.length > 0), orgId: g.org_id };
}
