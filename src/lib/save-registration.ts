// Guarda una ficha que llega por formulario (check-in online del huésped o mostrador): valida,
// cifra fotos y firma, y graba todo junto. Si algo falla, los archivos que alcanzó a subir quedan anotados para borrarse.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReceptionSettings } from "@/domain/pms/reception-settings";
import {
  RegistrationInput,
  registrationProblem,
  retainUntil,
  toRows,
} from "@/domain/pms/registrations";
import { DESK_ERROR_TEXT, deskError } from "@/domain/pms/errors";
import {
  imageType,
  removeGuestFiles,
  storeGuestFile,
  trashGuestFiles,
} from "@/lib/guest-files";
import type { Database, Json } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;
const MAX_FILE = 4 * 1024 * 1024;

export async function saveRegistration(
  db: Db,
  input: {
    reservation: { id: string; property_id: string; check_out: string };
    settings: ReceptionSettings;
    form: FormData;
    via: "online" | "front_desk";
    today: string;
    userId: string | null;
  },
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { reservation, settings, form, via } = input;
  let payload: unknown = null;
  try {
    payload = JSON.parse(String(form.get("payload") ?? ""));
  } catch {
    // Cae en la validación de abajo.
  }
  const parsed = RegistrationInput.safeParse(payload);
  if (!parsed.success)
    return {
      ok: false,
      message:
        "Revisá los datos: falta el nombre o el apellido de alguien, o hay un dato mal escrito.",
    };
  const { people, arrival_time, rules_accepted } = parsed.data;
  const problem = registrationProblem(people, settings, input.today);
  if (problem) return { ok: false, message: problem };
  if (via === "online" && !rules_accepted)
    return {
      ok: false,
      message: "Para terminar, aceptá las normas y el uso de tus datos.",
    };

  const signature = form.get("signature");
  if (via === "online" && !(signature instanceof File))
    return { ok: false, message: "Falta la firma." };
  const files: { slot: number | "signature"; bytes: Uint8Array }[] = [];
  for (const slot of [...people.keys(), "signature" as const]) {
    const f =
      slot === "signature"
        ? signature
        : settings.ask_photo
          ? form.get(`photo-${slot}`)
          : null;
    if (!(f instanceof File) || f.size === 0) continue;
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (f.size > MAX_FILE || !imageType(bytes))
      return {
        ok: false,
        message: "La foto tiene que ser JPG, PNG o WebP de hasta 4 MB.",
      };
    files.push({ slot, bytes });
  }

  const stored: string[] = [];
  try {
    const photos: (string | null)[] = people.map(() => null);
    let signaturePath: string | null = null;
    for (const f of files) {
      const path = await storeGuestFile(
        db,
        reservation.property_id,
        reservation.id,
        f.bytes,
      );
      stored.push(path);
      if (f.slot === "signature") signaturePath = path;
      else photos[f.slot] = path;
    }
    const { data: orphans, error } = await db.rpc("save_guest_registrations", {
      p_reservation_id: reservation.id,
      p_people: toRows(people, settings, {
        photos,
        signature: signaturePath,
      }) as unknown as NonNullable<Json>,
      p_via: via,
      p_retain_until: retainUntil(
        reservation.check_out,
        settings.retention_months,
      ),
      p_rules_accepted: rules_accepted,
      p_arrival_time: arrival_time || undefined,
      p_user: input.userId ?? undefined,
    });
    if (error) {
      await trashGuestFiles(db, stored);
      return { ok: false, message: DESK_ERROR_TEXT[deskError(error)] };
    }
    await removeGuestFiles(db, orphans ?? []).catch((e) =>
      console.error("[ficha] archivo viejo sin borrar:", e),
    );
    return { ok: true };
  } catch (err) {
    console.error("[ficha]", err instanceof Error ? err.message : err);
    await trashGuestFiles(db, stored);
    return {
      ok: false,
      message: "No se pudo guardar. Probá de nuevo en un rato.",
    };
  }
}
