// Transcripción de audios con ElevenLabs Scribe (POST /v1/speech-to-text, multipart).
// Modo simulado con ELEVENLABS_MODE=mock o sin clave: devuelve un texto fijo.
export class TranscriptionError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "TranscriptionError";
  }
}

export type Transcript = {
  text: string;
  languageCode: string | null;
  model: string;
  simulated: boolean;
  /** Audio con ruido o mal escuchado: conviene confirmar lo entendido. */
  doubtful: boolean;
};

/** Confianza media por palabra por debajo de la que la transcripción es dudosa (HIPÓTESIS). */
const MIN_CONFIDENCE = 0.75;

/** Dudosa si casi no hay palabras reconocidas o si la confianza media es baja. */
export function isDoubtful(
  words: { type?: string; logprob?: number }[] | undefined,
): boolean {
  if (!words) return false;
  const p = words
    .filter((w) => w.type === "word" && typeof w.logprob === "number")
    .map((w) => Math.exp(w.logprob!));
  if (!p.length) return true;
  return p.reduce((a, b) => a + b, 0) / p.length < MIN_CONFIDENCE;
}

export async function transcribeAudio(
  audio: Blob,
  filename: string,
): Promise<Transcript> {
  const model = process.env.ELEVENLABS_STT_MODEL || "scribe_v2";
  const key = process.env.ELEVENLABS_API_KEY;
  if (process.env.ELEVENLABS_MODE === "mock" || !key) {
    return {
      text: "(transcripción simulada) Hola, quería consultar por una cabaña.",
      languageCode: "es",
      model,
      simulated: true,
      doubtful: false,
    };
  }
  const form = new FormData();
  form.set("model_id", model);
  form.set("language_code", "es");
  form.set("tag_audio_events", "false");
  form.set("file", audio, filename);
  const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
    method: "POST",
    headers: { "xi-api-key": key },
    body: form,
    signal: AbortSignal.timeout(120_000),
  });
  const json = (await res.json().catch(() => ({}))) as {
    text?: string;
    language_code?: string;
    words?: { type?: string; logprob?: number }[];
    detail?: unknown;
  };
  if (!res.ok || typeof json.text !== "string") {
    throw new TranscriptionError(
      `ElevenLabs respondió ${res.status}`,
      res.status,
    );
  }
  return {
    text: json.text.trim(),
    languageCode: json.language_code ?? null,
    model,
    simulated: false,
    doubtful: isDoubtful(json.words),
  };
}
