// Foto del documento o firma. La base decide si la persona puede verla y lo anota antes de
// devolver la ruta; recién ahí el servidor baja el archivo y lo descifra.
import { getCurrentUser } from "@/lib/auth";
import { readGuestFile } from "@/lib/guest-files";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

export async function GET(
  _: Request,
  { params }: RouteContext<"/recepcion/archivo/[id]/[kind]">,
) {
  const { id, kind } = await params;
  const none = new Response("No disponible", { status: 404 });
  if (
    !/^[0-9a-f-]{36}$/i.test(id) ||
    (kind !== "photo" && kind !== "signature") ||
    !(await getCurrentUser())
  )
    return none;
  const supabase = await createClient();
  const { data: path } = await supabase.rpc("open_guest_file", {
    p_id: id,
    p_kind: kind,
  });
  if (!path) return none;
  const file = await readGuestFile(createServiceClient(), path);
  if (!file) return none;
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": file.type,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    },
  });
}
