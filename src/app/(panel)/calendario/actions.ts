"use server";
// Bloqueos de unidades desde el calendario. El permiso se chequea con la sesión (RLS) y la
// escritura va por src/domain/pms/blocks.ts con la clave secreta.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  BLOCK_ERROR_TEXT,
  BLOCK_SOURCES,
  createUnitBlock,
  removeUnitBlock,
} from "@/domain/pms/blocks";
import { getPanelContext } from "@/lib/auth";
import { canBlockUnits } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

export type BlockActionResult = { ok: true } | { ok: false; message: string };

const NO_PERMISSION =
  "No tenés permiso para bloquear unidades de este alojamiento.";

const BlockInput = z.object({
  unitId: z.uuid(),
  startsOn: z.iso.date(),
  endsOn: z.iso.date(),
  source: z.enum(BLOCK_SOURCES),
  reason: z.string().trim().max(300),
});

export async function createBlockAction(
  input: z.input<typeof BlockInput>,
): Promise<BlockActionResult> {
  const parsed = BlockInput.safeParse(input);
  if (!parsed.success)
    return { ok: false, message: "Elegí la unidad y las fechas del bloqueo." };
  const b = parsed.data;
  const ctx = await getPanelContext();
  const supabase = await createClient();
  const { data: unit } = await supabase
    .from("units")
    .select("id, org_id, property_id")
    .eq("id", b.unitId)
    .maybeSingle();
  if (!unit || !canBlockUnits(ctx, unit.org_id, unit.property_id))
    return { ok: false, message: NO_PERMISSION };
  const r = await createUnitBlock(
    createServiceClient(),
    {
      propertyId: unit.property_id,
      unitId: unit.id,
      startsOn: b.startsOn,
      endsOn: b.endsOn,
      source: b.source,
      reason: b.reason,
    },
    { userId: ctx.user.id, source: "panel" },
  );
  if (!r.ok) return { ok: false, message: BLOCK_ERROR_TEXT[r.error] };
  revalidatePath("/calendario");
  return { ok: true };
}

export async function removeBlockAction(
  blockId: string,
): Promise<BlockActionResult> {
  const id = z.uuid().safeParse(blockId);
  if (!id.success)
    return { ok: false, message: BLOCK_ERROR_TEXT.bloqueo_inexistente };
  const ctx = await getPanelContext();
  const supabase = await createClient();
  const { data: block } = await supabase
    .from("inventory_blocks")
    .select("id, org_id, property_id")
    .eq("id", id.data)
    .maybeSingle();
  if (!block || !canBlockUnits(ctx, block.org_id, block.property_id))
    return { ok: false, message: NO_PERMISSION };
  const r = await removeUnitBlock(createServiceClient(), block.id, {
    userId: ctx.user.id,
    source: "panel",
  });
  if (!r.ok) return { ok: false, message: BLOCK_ERROR_TEXT[r.error] };
  revalidatePath("/calendario");
  return { ok: true };
}
