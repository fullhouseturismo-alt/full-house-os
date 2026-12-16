// Texto único para cuando una lectura falla, y cómo tratar esa falla en los formularios.
import { unstable_rethrow } from "next/navigation";

export const LOAD_ERROR = "No se pudieron cargar los datos, reintentá";

/** Corre una acción desde un formulario: si se corta, avisa ahí mismo y no se pierde lo cargado. */
export async function attempt<T>(
  action: () => Promise<T>,
): Promise<T | { ok: false; message: string; failed: true }> {
  try {
    return await action();
  } catch (e) {
    // Las redirecciones de Next también llegan como error: esas siguen su camino.
    unstable_rethrow(e);
    return { ok: false, message: `${LOAD_ERROR}.`, failed: true };
  }
}
