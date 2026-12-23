"use server";
// Importar reservas de una planilla. Se vuelve a validar todo en el servidor contra las unidades
// reales del alojamiento y cada fila se crea con createReservation (pasa por el candado). Las
// filas cuya referencia ya existe en el alojamiento se saltean: reimportar no duplica.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { findOrCreateGuest } from "@/domain/pms/guests";
import {
  createReservation,
  INVENTORY_ERROR_TEXT,
} from "@/domain/pms/inventory";
import {
  IMPORT_FIELDS,
  MAX_IMPORT_ROWS,
  validateImport,
  type ImportMapping,
} from "@/domain/pms/import";
import { getPanelContext } from "@/lib/auth";
import { toLocalDateString } from "@/lib/dates";
import { canSell } from "@/lib/permissions";
import { createClient, createServiceReader } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

export type ImportLineResult = {
  line: number;
  guest: string;
  status: "created" | "skipped" | "failed";
  message: string;
  reservationId?: string;
};

export type ImportOutcome =
  | {
      ok: true;
      results: ImportLineResult[];
      invalid: { line: number; problems: string[] }[];
    }
  | { ok: false; message: string };

const Input = z.object({
  propertyId: z.uuid(),
  hasHeader: z.boolean(),
  data: z
    .array(z.array(z.string().max(500)).max(60))
    .min(1)
    .max(MAX_IMPORT_ROWS + 1),
  mapping: z.object(
    Object.fromEntries(
      IMPORT_FIELDS.map((f) => [f, z.number().int().min(0).max(59).nullable()]),
    ) as Record<(typeof IMPORT_FIELDS)[number], z.ZodNullable<z.ZodNumber>>,
  ),
});

export async function importReservationsAction(
  input: z.input<typeof Input>,
): Promise<ImportOutcome> {
  const parsed = Input.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      message: `El archivo no se pudo leer. Revisá que tenga como mucho ${MAX_IMPORT_ROWS} filas.`,
    };
  const { propertyId, hasHeader, data } = parsed.data;
  const mapping = parsed.data.mapping as ImportMapping;
  const ctx = await getPanelContext();
  const property = ctx.properties.find((p) => p.id === propertyId);
  if (!property || !canSell(ctx, property.orgId, property.id))
    return {
      ok: false,
      message: "No tenés permiso para cargar reservas en este alojamiento.",
    };

  const supabase = await createClient();
  const [types, units] = await Promise.all([
    supabase
      .from("unit_types")
      .select("id, name")
      .eq("property_id", propertyId),
    supabase
      .from("units")
      .select("id, name, code, unit_type_id")
      .eq("property_id", propertyId)
      .eq("active", true),
  ]);
  const { rows, problems } = validateImport(
    data,
    mapping,
    {
      unitTypes: types.data ?? [],
      units: (units.data ?? []).map((u) => ({
        id: u.id,
        name: u.name,
        code: u.code,
        unitTypeId: u.unit_type_id,
      })),
    },
    { hasHeader, today: toLocalDateString(new Date()) },
  );

  const db = createServiceClient();
  const refs = rows.flatMap((r) => (r.reference ? [r.reference] : []));
  const existing = new Set<string>();
  // Si esto falla, se corta: seguir podría cargar dos veces la misma reserva.
  const reader = await createServiceReader();
  for (let i = 0; i < refs.length; i += 200) {
    const { data: found } = await reader
      .from("reservations")
      .select("external_ref")
      .eq("property_id", propertyId)
      .in("external_ref", refs.slice(i, i + 200));
    for (const f of found ?? [])
      if (f.external_ref) existing.add(f.external_ref);
  }

  const results: ImportLineResult[] = [];
  for (const row of rows) {
    if (row.reference && existing.has(row.reference)) {
      results.push({
        line: row.line,
        guest: row.guestName,
        status: "skipped",
        message: `Ya estaba cargada (referencia ${row.reference}).`,
      });
      continue;
    }
    let guestId: string;
    try {
      ({ guestId } = await findOrCreateGuest(db, property.orgId, {
        name: row.guestName,
        phone: row.phone,
        email: row.email,
        isDemo: property.isDemo,
      }));
    } catch {
      results.push({
        line: row.line,
        guest: row.guestName,
        status: "failed",
        message: "No se pudo guardar el huésped. Revisá teléfono y email.",
      });
      continue;
    }
    const r = await createReservation(
      db,
      {
        propertyId,
        unitTypeId: row.unitTypeId,
        unitId: row.unitId,
        checkIn: row.checkIn,
        checkOut: row.checkOut,
        channel: row.channel,
        status: "confirmed",
        guestId,
        adults: row.adults,
        totalCents: row.totalCents,
        paidCents: Math.min(row.paidCents, row.totalCents || row.paidCents),
        currency: property.currency,
        externalRef: row.reference,
        specialRequests: row.notes,
        isDemo: property.isDemo,
      },
      { userId: ctx.user.id, source: "import" },
    );
    results.push(
      r.ok
        ? {
            line: row.line,
            guest: row.guestName,
            status: "created",
            message: "Entró.",
            reservationId: r.value.reservationId,
          }
        : {
            line: row.line,
            guest: row.guestName,
            status: "failed",
            message: INVENTORY_ERROR_TEXT[r.error],
          },
    );
    if (r.ok && row.reference) existing.add(row.reference);
  }

  revalidatePath("/reservas");
  revalidatePath("/calendario");
  return { ok: true, results, invalid: problems };
}
