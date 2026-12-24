// Nombre que el vendedor puede usar para tratar a la persona. El de WhatsApp muchas veces no es un
// nombre ("Lu 💕", "Ventas Juan", "Cabañas del Sol"): en ese caso no se usa ninguno. Lógica pura.
const NOT_A_NAME =
  /^(ventas?|info|informaci[oó]n|admin|administraci[oó]n|hotel|caba[ñn]as?|hosteria|hoster[ií]a|reservas?|turismo|viajes|tienda|local|empresa|grupo|estudio|consultorio|dr|dra|lic|ing|arq|familia|flia|flia\.|mam[aá]|pap[aá]|t[ií]a|t[ií]o|abuela|abuelo|amor|vida|hu[eé]sped|usuario|cliente|contacto|soporte|service|servicio|taller|kiosco|almac[eé]n|test|prueba|yo|soy|la|el|los|las|mi)$/i;

/** Primer nombre usable, o null si lo que hay no parece el nombre de una persona. */
export function usableFirstName(raw: string | null | undefined): string | null {
  const name = raw?.trim();
  if (!name || name.length > 60) return null;
  // Emojis, números, arrobas o símbolos: es un apodo o un negocio.
  if (!/^[\p{L}\p{M}'’.\- ]+$/u.test(name)) return null;
  const words = name.split(/\s+/);
  if (
    words.length > 5 ||
    words.some(
      (w) => NOT_A_NAME.test(w) && w.length > 3 && !/^(las?|los)$/i.test(w),
    )
  )
    return null;
  const first = words[0]!.replace(/[.'’-]+$/, "");
  if (first.length < 3 || NOT_A_NAME.test(first)) return null;
  if (!/[aeiouáéíóúüy]/i.test(first)) return null;
  return (
    first.charAt(0).toLocaleUpperCase("es") +
    first.slice(1).toLocaleLowerCase("es")
  );
}
