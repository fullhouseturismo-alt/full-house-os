// Supabase devuelve como máximo 1000 filas por pedido, aunque se pida un .limit() mayor.
// fetchAllPages trae todas las páginas con .range(): la consulta tiene que tener un orden fijo
// (por ejemplo .order("id")) para que las páginas no se pisen ni salteen filas.

/** Texto de un error de Supabase o de cualquier otro tipo. */
export function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error)
    return String((error as { message: unknown }).message);
  return String(error);
}
export const PAGE_SIZE = 1000;

export async function fetchAllPages<T>(
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<{ data: T[]; error: unknown }> {
  const all: T[] = [];
  for (let start = 0; ; start += PAGE_SIZE) {
    const { data, error } = await page(start, start + PAGE_SIZE - 1);
    if (error) return { data: all, error };
    all.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return { data: all, error: null };
  }
}
