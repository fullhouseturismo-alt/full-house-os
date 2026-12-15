// El link del huésped (/g/<token>) es su llave de entrada: antes de mandar algo a Sentry se tapa.
const TOKEN = /[0-9a-f]{48}/g;

export function scrubToken<T>(event: T): T {
  const text = JSON.stringify(event);
  return text && TOKEN.test(text) ? (JSON.parse(text.replace(TOKEN, "<token>")) as T) : event;
}
