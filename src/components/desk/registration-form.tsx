"use client";
// Ficha de pasajeros: la usa el huésped desde su celular (check-in online) y recepción en el
// mostrador. Las fotos se achican en el teléfono antes de subir.
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import type {
  ReceptionSettings,
  RegistrationField,
} from "@/domain/pms/reception-settings";
import { Field } from "./parts";

export type FormPerson = {
  id: string | null;
  first_name: string;
  last_name: string;
  document_type: "dni" | "passport" | "other";
  document_number: string;
  has_document: boolean;
  nationality: string;
  birth_date: string;
  address: string;
  vehicle_plate: string;
  occupation: string;
  origin: string;
  destination: string;
};

const EMPTY: FormPerson = {
  id: null,
  first_name: "",
  last_name: "",
  document_type: "dni",
  document_number: "",
  has_document: false,
  nationality: "Argentina",
  birth_date: "",
  address: "",
  vehicle_plate: "",
  occupation: "",
  origin: "",
  destination: "",
};

const PRIMARY_TEXT: { field: RegistrationField; label: string }[] = [
  { field: "address", label: "Domicilio" },
  { field: "vehicle_plate", label: "Patente del vehículo" },
  { field: "occupation", label: "Ocupación" },
  { field: "origin", label: "De dónde viene" },
  { field: "destination", label: "Próximo destino" },
];

/** Achica la foto a 1600 px y la pasa a JPG: pesa poco y se lee bien. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((ok, fail) =>
    canvas.toBlob(
      (b) => (b ? ok(b) : fail(new Error("foto"))),
      "image/jpeg",
      0.8,
    ),
  );
}

export function RegistrationForm({
  endpoint,
  settings,
  initial,
  arrivalTime,
  online,
}: {
  endpoint: string;
  settings: Pick<ReceptionSettings, "fields" | "ask_photo" | "house_rules">;
  initial: Partial<FormPerson>[];
  arrivalTime: string;
  /** Lo completa el huésped: pide firma y aceptación. */
  online: boolean;
}) {
  const uid = useId();
  const router = useRouter();
  const [people, setPeople] = useState<FormPerson[]>(
    initial.length ? initial.map((p) => ({ ...EMPTY, ...p })) : [EMPTY],
  );
  const [photos, setPhotos] = useState<(File | null)[]>([]);
  const [arrival, setArrival] = useState(arrivalTime);
  const [accepted, setAccepted] = useState(false);
  const [signed, setSigned] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  const [pending, setPending] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);

  const set = (i: number, patch: Partial<FormPerson>) =>
    setPeople((all) => all.map((p, n) => (n === i ? { ...p, ...patch } : p)));
  const shows = (f: RegistrationField, i: number) =>
    settings.fields[f] !== "hidden" &&
    (i === 0 || f === "document" || f === "nationality" || f === "birth_date");
  const needs = (f: RegistrationField) => settings.fields[f] === "required";
  const label = (text: string, f: RegistrationField) =>
    needs(f) ? text : `${text} (opcional)`;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    if (online && !signed) {
      setMessage({ ok: false, text: "Falta tu firma." });
      return;
    }
    setPending(true);
    try {
      const fd = new FormData();
      fd.set(
        "payload",
        JSON.stringify({
          people,
          arrival_time: arrival,
          rules_accepted: accepted,
        }),
      );
      for (const [i, f] of photos.entries())
        if (f && i < people.length)
          fd.set(`photo-${i}`, await shrink(f), "documento.jpg");
      if (online && canvas.current) {
        const blob = await new Promise<Blob | null>((ok) =>
          canvas.current!.toBlob(ok, "image/png"),
        );
        if (blob) fd.set("signature", blob, "firma.png");
      }
      const res = await fetch(endpoint, { method: "POST", body: fd });
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) throw new Error(body.message);
      setMessage({ ok: true, text: "Ficha guardada." });
      router.refresh();
    } catch (err) {
      const text =
        err instanceof Error && err.message && err.message !== "Failed to fetch"
          ? err.message
          : "No se pudo enviar. Revisá tu conexión y probá de nuevo.";
      setMessage({ ok: false, text });
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="space-y-5"
      data-testid="registration-form"
    >
      {people.map((p, i) => {
        const at = (k: string) => `${uid}-${i}-${k}`;
        return (
          <fieldset
            key={i}
            className="space-y-3 rounded-lg border border-border p-3"
            data-testid={`person-${i}`}
          >
            <legend className="px-1 text-sm font-medium">
              {i === 0
                ? online
                  ? "Tus datos"
                  : "Quien hizo la reserva"
                : `Acompañante ${i}`}
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nombre" htmlFor={at("first")}>
                <Input
                  id={at("first")}
                  required
                  maxLength={80}
                  value={p.first_name}
                  onChange={(e) => set(i, { first_name: e.target.value })}
                />
              </Field>
              <Field label="Apellido" htmlFor={at("last")}>
                <Input
                  id={at("last")}
                  required
                  maxLength={80}
                  value={p.last_name}
                  onChange={(e) => set(i, { last_name: e.target.value })}
                />
              </Field>
              {shows("document", i) && (
                <>
                  <Field label="Documento" htmlFor={at("type")}>
                    <NativeSelect
                      id={at("type")}
                      className="w-full"
                      value={p.document_type}
                      onChange={(e) =>
                        set(i, {
                          document_type: e.target
                            .value as FormPerson["document_type"],
                        })
                      }
                    >
                      <NativeSelectOption value="dni">DNI</NativeSelectOption>
                      <NativeSelectOption value="passport">
                        Pasaporte
                      </NativeSelectOption>
                      <NativeSelectOption value="other">
                        Otro
                      </NativeSelectOption>
                    </NativeSelect>
                  </Field>
                  <Field
                    label={label("Número", "document")}
                    htmlFor={at("number")}
                  >
                    <Input
                      id={at("number")}
                      maxLength={30}
                      autoComplete="off"
                      required={needs("document") && !p.has_document}
                      placeholder={p.has_document ? "Ya está cargado" : ""}
                      value={p.document_number}
                      onChange={(e) =>
                        set(i, { document_number: e.target.value })
                      }
                    />
                  </Field>
                </>
              )}
              {shows("nationality", i) && (
                <Field
                  label={label("Nacionalidad", "nationality")}
                  htmlFor={at("nat")}
                >
                  <Input
                    id={at("nat")}
                    maxLength={60}
                    required={needs("nationality")}
                    value={p.nationality}
                    onChange={(e) => set(i, { nationality: e.target.value })}
                  />
                </Field>
              )}
              {shows("birth_date", i) && (
                <Field
                  label={label("Fecha de nacimiento", "birth_date")}
                  htmlFor={at("birth")}
                >
                  <Input
                    id={at("birth")}
                    type="date"
                    required={needs("birth_date")}
                    value={p.birth_date}
                    onChange={(e) => set(i, { birth_date: e.target.value })}
                  />
                </Field>
              )}
              {PRIMARY_TEXT.filter((t) => shows(t.field, i)).map((t) => {
                const key = t.field as "address";
                return (
                  <Field
                    key={key}
                    label={label(t.label, key)}
                    htmlFor={at(key)}
                  >
                    <Input
                      id={at(key)}
                      maxLength={key === "address" ? 200 : 80}
                      required={needs(key)}
                      value={p[key]}
                      onChange={(e) => set(i, { [key]: e.target.value })}
                    />
                  </Field>
                );
              })}
            </div>
            {settings.ask_photo && (
              <Field
                label="Foto del documento (opcional)"
                htmlFor={at("photo")}
                hint="Se guarda cifrada. La ve solo el personal autorizado del alojamiento."
              >
                <Input
                  id={at("photo")}
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    setPhotos((all) =>
                      people.map((_, n) => (n === i ? f : (all[n] ?? null))),
                    );
                  }}
                />
              </Field>
            )}
            {i > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setPeople((all) => all.filter((_, n) => n !== i));
                  setPhotos((all) => all.filter((_, n) => n !== i));
                }}
              >
                Quitar acompañante
              </Button>
            )}
          </fieldset>
        );
      })}
      <Button
        type="button"
        variant="outline"
        onClick={() => setPeople((all) => [...all, EMPTY])}
        data-testid="add-person"
      >
        Sumar acompañante
      </Button>

      <Field label="Hora estimada de llegada (opcional)" htmlFor={`${uid}-eta`}>
        <Input
          id={`${uid}-eta`}
          type="time"
          className="max-w-40"
          value={arrival}
          onChange={(e) => setArrival(e.target.value)}
        />
      </Field>

      {online && (
        <>
          {settings.house_rules && (
            <div className="space-y-1.5">
              <p className="text-sm font-medium">Normas del alojamiento</p>
              <p className="max-h-48 overflow-y-auto rounded-lg border border-border bg-muted/40 p-3 text-sm whitespace-pre-line">
                {settings.house_rules}
              </p>
            </div>
          )}
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1 size-4"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
              required
              data-testid="accept-rules"
            />
            <span>
              {settings.house_rules
                ? "Acepto las normas del alojamiento y que"
                : "Acepto que"}{" "}
              el alojamiento guarde estos datos para el registro de pasajeros.
              No se usan para publicidad.
            </span>
          </label>
          <SignaturePad
            canvas={canvas}
            onChange={(v) => {
              setSigned(v);
              if (v) setMessage(null);
            }}
          />
        </>
      )}

      {message && (
        <p
          role={message.ok ? "status" : "alert"}
          data-testid={message.ok ? "registration-ok" : "registration-error"}
          className={
            message.ok
              ? "rounded-lg border border-success/50 bg-success/10 px-3 py-2 text-sm"
              : "rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm"
          }
        >
          {message.text}
        </p>
      )}
      <Button
        type="submit"
        disabled={pending}
        className={online ? "h-11 w-full" : ""}
        data-testid="registration-submit"
      >
        {pending
          ? "Guardando..."
          : online
            ? "Terminar el check-in"
            : "Guardar ficha"}
      </Button>
    </form>
  );
}

function SignaturePad({
  canvas,
  onChange,
}: {
  canvas: React.RefObject<HTMLCanvasElement | null>;
  onChange: (signed: boolean) => void;
}) {
  const drawing = useRef(false);

  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - box.left) / box.width) * e.currentTarget.width,
      y: ((e.clientY - box.top) / box.height) * e.currentTarget.height,
    };
  }

  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">Firmá con el dedo</p>
      <canvas
        ref={canvas}
        width={600}
        height={200}
        aria-label="Lugar para firmar"
        data-testid="signature"
        className="h-32 w-full touch-none rounded-lg border border-border bg-white"
        onPointerDown={(e) => {
          const c = e.currentTarget.getContext("2d")!;
          const p = point(e);
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          c.lineWidth = 3;
          c.lineCap = "round";
          c.strokeStyle = "#1f1b16";
          c.beginPath();
          c.moveTo(p.x, p.y);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const c = e.currentTarget.getContext("2d")!;
          const p = point(e);
          c.lineTo(p.x, p.y);
          c.stroke();
          onChange(true);
        }}
        onPointerUp={() => {
          drawing.current = false;
        }}
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => {
          const el = canvas.current;
          el?.getContext("2d")?.clearRect(0, 0, el.width, el.height);
          onChange(false);
        }}
      >
        Borrar firma
      </Button>
    </div>
  );
}
