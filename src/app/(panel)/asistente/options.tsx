// Opciones de cómo escribe, cotiza, frena y hace seguimiento el vendedor IA. Van adentro del
// formulario "Cómo trabaja", en grupos que se abren y se cierran.
import type { ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import {
  DEFAULT_GUIDELINES,
  FOLLOWUP_TIERS,
  type BotSettings,
} from "@/domain/sales/bot-settings";
import { TIER_LABELS, toDayMonth } from "@/domain/sales/bot-settings-form";

const textarea =
  "w-full rounded-lg border border-input bg-background p-2 text-sm disabled:opacity-60";

function Group({
  title,
  help,
  testId,
  children,
}: {
  title: string;
  help: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <details
      data-testid={testId}
      className="rounded-lg border border-border md:col-span-2"
    >
      <summary className="cursor-pointer p-3 text-sm font-medium">
        {title}
        <span className="block text-xs font-normal text-muted-foreground">
          {help}
        </span>
      </summary>
      <div className="grid gap-4 border-t border-border p-3 md:grid-cols-2">
        {children}
      </div>
    </details>
  );
}

function Field({
  id,
  label,
  help,
  wide,
  children,
}: {
  id: string;
  label: string;
  help?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={wide ? "space-y-2 md:col-span-2" : "space-y-2"}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
    </div>
  );
}

function Num({
  id,
  value,
  min,
  max,
  required = true,
}: {
  id: string;
  value: number | null;
  min: number;
  max: number;
  required?: boolean;
}) {
  return (
    <Input
      id={id}
      name={id}
      type="number"
      min={min}
      max={max}
      step={1}
      required={required}
      defaultValue={value ?? ""}
    />
  );
}

function Pct({
  id,
  label,
  value,
  placeholder,
}: {
  id: string;
  label: string;
  value: number | null;
  placeholder: string;
}) {
  return (
    <Field id={id} label={label}>
      <Input
        id={id}
        name={id}
        inputMode="decimal"
        maxLength={6}
        defaultValue={value === null ? "" : String(value).replace(".", ",")}
        placeholder={placeholder}
      />
    </Field>
  );
}

function Pick({
  id,
  value,
  options,
}: {
  id: string;
  value: string;
  options: [string, string][];
}) {
  return (
    <NativeSelect id={id} name={id} defaultValue={value} className="w-full">
      {options.map(([v, label]) => (
        <NativeSelectOption key={v} value={v}>
          {label}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}

function Check({
  name,
  checked,
  label,
  help,
}: {
  name: string;
  checked: boolean;
  label: string;
  help?: string;
}) {
  return (
    <div className="md:col-span-2">
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name={name}
          defaultChecked={checked}
          className="mt-0.5"
        />
        {label}
      </label>
      {help && <p className="ml-6 text-xs text-muted-foreground">{help}</p>}
    </div>
  );
}

export function BotOptions({ s }: { s: BotSettings }) {
  const q = s.quoting;
  return (
    <>
      <Group
        title="Cómo escribe"
        help="Pautas, largo de los mensajes y respuestas cortas."
        testId="options-style"
      >
        <Field
          id="guidelines"
          label="Pautas de comunicación"
          help="Es un modelo: cambialo por cómo hablan ustedes. No puede pisar las reglas fijas (no inventar, no hacer descuentos)."
          wide
        >
          <textarea
            id="guidelines"
            name="guidelines"
            rows={5}
            maxLength={1500}
            defaultValue={s.guidelines || DEFAULT_GUIDELINES}
            className={textarea}
          />
        </Field>
        <Field
          id="max_words"
          label="Largo máximo por turno (palabras)"
          help="De 25 a 150. De fábrica, 60. El link no cuenta."
        >
          <Num id="max_words" value={s.max_words} min={25} max={150} />
        </Field>
        <Check
          name="brief"
          checked={s.brief}
          label="Respuesta reducida"
          help="Un solo mensaje por turno, directo al precio."
        />
      </Group>

      <Group
        title="Cómo cotiza"
        help="Cuántas opciones pasa, cómo escribe el precio y qué agrega."
        testId="options-quote"
      >
        <Field id="max_options" label="Cuántas opciones ofrece">
          <Pick
            id="max_options"
            value={String(q.max_options)}
            options={[
              ["1", "Una, la que mejor encaja"],
              ["2", "Hasta dos"],
              ["3", "Hasta tres"],
            ]}
          />
        </Field>
        <Field id="quote_order" label="En qué orden">
          <Pick
            id="quote_order"
            value={q.order}
            options={[
              ["best_fit", "Primero la que mejor encaja"],
              ["price_asc", "De la más barata a la más cara"],
              ["price_desc", "De la más cara a la más barata"],
            ]}
          />
        </Field>
        <Field id="quote_detail" label="Cuánto cuenta de la unidad">
          <Pick
            id="quote_detail"
            value={q.detail}
            options={[
              ["short", "Un solo detalle"],
              ["full", "Hasta dos frases"],
            ]}
          />
        </Field>
        <Field id="price_format" label="Cómo escribe el precio">
          <Pick
            id="price_format"
            value={q.price_format}
            options={[
              ["total", "Total de la estadía"],
              ["total_and_night", "Total y valor por noche"],
            ]}
          />
        </Field>
        <Field id="taxes" label="Impuestos">
          <Pick
            id="taxes"
            value={q.taxes}
            options={[
              ["unset", "No los nombra"],
              ["included", "Dice que están incluidos"],
              ["excluded", "Aclara que no están incluidos"],
            ]}
          />
        </Field>
        <Field id="photos" label="Fotos de la unidad">
          <Pick
            id="photos"
            value={q.photos}
            options={[
              ["on_request", "Las manda si las piden"],
              ["with_quote", "Las manda con la cotización"],
              ["never", "No manda"],
            ]}
          />
        </Field>
        <Field
          id="includes"
          label="Qué incluye el precio"
          help="En una línea. Vacío: no lo nombra."
          wide
        >
          <Input
            id="includes"
            name="includes"
            maxLength={200}
            defaultValue={q.includes}
            placeholder="Ejemplo: ropa blanca, wifi y pileta"
          />
        </Field>
        <Field
          id="direct_benefit"
          label="Beneficio por reservar directo"
          help="Lo cuenta cuando dicen que en Booking u otro portal está más barato."
          wide
        >
          <Input
            id="direct_benefit"
            name="direct_benefit"
            maxLength={300}
            defaultValue={q.direct_benefit}
            placeholder="Ejemplo: salida tardía hasta las 14, sin cargo"
          />
        </Field>
        <Field
          id="after_quote_note"
          label="Mensaje fijo después de cotizar"
          help="Sale tal cual en cada cotización, antes de la pregunta de cierre. Vacío: no agrega nada."
          wide
        >
          <textarea
            id="after_quote_note"
            name="after_quote_note"
            rows={2}
            maxLength={300}
            defaultValue={s.after_quote_note}
            className={textarea}
          />
        </Field>
        <Check
          name="offer_nearest"
          checked={s.offer_nearest}
          label="Si no hay lugar, ofrecer la fecha más cercana"
          help="Sin tildar, dice que no hay y pregunta si quiere que lo vea alguien del equipo."
        />
      </Group>

      <Group
        title="Datos del hotel para vender"
        help="Lo que más preguntan. Lo que quede vacío no lo afirma: lo contesta una persona."
        testId="options-hotel"
      >
        <Field
          id="min_guest_age"
          label="Edad mínima para alojarse"
          help="Solo si no reciben chicos. Vacío: vale la política de Chicos."
        >
          <Num
            id="min_guest_age"
            value={s.hotel.min_guest_age}
            min={1}
            max={21}
            required={false}
          />
        </Field>
        <Field
          id="booking_rule"
          label="Frente a Booking"
          help="Si muestran un precio más bajo. Para igualar pide una captura y la compara con lo que cotizó."
          wide
        >
          <Pick
            id="booking_rule"
            value={s.hotel.booking_rule}
            options={[
              ["match", "Igualar con límite"],
              ["derive", "No igualar y derivar"],
            ]}
          />
        </Field>
        <Pct
          id="booking_commission_pct"
          label="Comisión que te cobra Booking (%)"
          value={s.hotel.booking_commission_pct}
          placeholder="Ejemplo: 17,5"
        />
        <Pct
          id="mp_fee_pct"
          label="Lo que te cobra Mercado Pago (%)"
          value={s.hotel.mp_fee_pct}
          placeholder="Ejemplo: 6,5"
        />
        <p className="-mt-2 text-xs text-muted-foreground md:col-span-2">
          Con estos dos datos el sistema calcula hasta dónde iguala: nunca te
          queda menos que si te reservaran por Booking a tu precio normal. Si
          falta alguno, no iguala y te lo pasa. El huésped nunca ve el límite.
        </p>
        <Field
          id="extra_bed"
          label="Colchón o cama extra"
          help="Si se puede y cuánto sale. Vacío: respeta la capacidad de cada unidad."
          wide
        >
          <Input
            id="extra_bed"
            name="extra_bed"
            maxLength={200}
            defaultValue={s.hotel.extra_bed}
            placeholder="Ejemplo: uno por cabaña, $ 15.000 por noche"
          />
        </Field>
        <Field id="balance" label="Cómo se paga el saldo" wide>
          <Input
            id="balance"
            name="balance"
            maxLength={200}
            defaultValue={s.hotel.balance}
            placeholder="Ejemplo: al llegar, en efectivo, transferencia o tarjeta"
          />
        </Field>
        <Field id="zone_center" label="Distancia al centro" wide>
          <Input
            id="zone_center"
            name="zone_center"
            maxLength={200}
            defaultValue={s.hotel.zone_center}
            placeholder="Ejemplo: 2 km, 5 minutos en auto"
          />
        </Field>
        <Field
          id="zone_rivers"
          label="Ríos y balnearios"
          help="Cuál, a qué distancia y si es apto para chicos."
          wide
        >
          <Input
            id="zone_rivers"
            name="zone_rivers"
            maxLength={200}
            defaultValue={s.hotel.zone_rivers}
            placeholder="Ejemplo: balneario a 5 km, tranquilo para chicos"
          />
        </Field>
        <Field id="zone_market" label="Supermercado más cercano" wide>
          <Input
            id="zone_market"
            name="zone_market"
            maxLength={200}
            defaultValue={s.hotel.zone_market}
            placeholder="Ejemplo: a 800 metros, abre hasta las 21"
          />
        </Field>
        <Field
          id="zone_road"
          label="Camino hasta el alojamiento"
          help="Asfalto o ripio, y si se llega con un auto común."
          wide
        >
          <Input
            id="zone_road"
            name="zone_road"
            maxLength={200}
            defaultValue={s.hotel.zone_road}
            placeholder="Ejemplo: todo asfalto, se llega con cualquier auto"
          />
        </Field>
        <Field id="zone_food" label="Dónde comer" wide>
          <Input
            id="zone_food"
            name="zone_food"
            maxLength={200}
            defaultValue={s.hotel.zone_food}
            placeholder="Ejemplo: dos restaurantes a 1 km"
          />
        </Field>
        <Field
          id="hotel_web"
          label="Web del alojamiento"
          help="Vacío: usa la web de reservas, si está publicada."
          wide
        >
          <Input
            id="hotel_web"
            name="hotel_web"
            maxLength={200}
            defaultValue={s.hotel.web}
            placeholder="https://"
          />
        </Field>
        <Field
          id="payment_name"
          label="Nombre que figura en el link de pago"
          help="Lo cuenta a quien desconfía. El link de reseñas de Google se carga en Satisfacción."
          wide
        >
          <Input
            id="payment_name"
            name="payment_name"
            maxLength={120}
            defaultValue={s.hotel.payment_name}
            placeholder="Ejemplo: Complejo Las Sierras"
          />
        </Field>
        <Field
          id="contact"
          label="Quién recibe al huésped"
          help="Nombre y teléfono. Va en el mensaje que sale cuando paga la seña."
          wide
        >
          <Input
            id="contact"
            name="contact"
            maxLength={200}
            defaultValue={s.hotel.contact}
            placeholder="Ejemplo: Marta, 351 555 1234"
          />
        </Field>
        <Field
          id="location"
          label="Ubicación"
          help="Dirección o link de Google Maps. Va en el mismo mensaje."
          wide
        >
          <Input
            id="location"
            name="location"
            maxLength={300}
            defaultValue={s.hotel.location}
            placeholder="https://maps.app.goo.gl/"
          />
        </Field>
        <Check
          name="ask_invoice"
          checked={s.hotel.ask_invoice}
          label="Preguntar si necesita factura A o B cuando paga la seña"
        />
      </Group>

      <Group
        title="Cuándo frena y pasa con una persona"
        help="Además de las reglas fijas: reclamos, comprobantes, cambios de reserva y grupos grandes."
        testId="options-pause"
      >
        <Field
          id="stop_when"
          label="Freno cuando... (una situación por línea, hasta 10)"
          wide
        >
          <textarea
            id="stop_when"
            name="stop_when"
            rows={3}
            defaultValue={s.stop_when.join("\n")}
            placeholder="Ejemplo: preguntan por un casamiento o un evento"
            className={textarea}
          />
        </Field>
        <Check
          name="pause_no_availability"
          checked={s.auto_pause.no_availability}
          label="Frenar cuando no hay lugar"
        />
        <Field
          id="pause_max_nights"
          label="Frenar en estadías de más de estas noches"
          help="Vacío: no frena por eso."
        >
          <Num
            id="pause_max_nights"
            value={s.auto_pause.max_nights}
            min={1}
            max={60}
            required={false}
          />
        </Field>
        <Field
          id="human_pause_hours"
          label="Vuelve solo después de estas horas sin actividad del equipo"
          help="Cuando una persona contesta, el asistente se calla. De fábrica, 12."
        >
          <Num
            id="human_pause_hours"
            value={s.human_pause_hours}
            min={1}
            max={168}
          />
        </Field>
        <Field
          id="pause_message"
          label="Qué recibe el huésped cuando frena"
          help="Vacío: lo escribe el asistente según el caso."
          wide
        >
          <textarea
            id="pause_message"
            name="pause_message"
            rows={2}
            maxLength={300}
            defaultValue={s.pause.message}
            placeholder="Ejemplo: Te escribe Marta en un rato."
            className={textarea}
          />
        </Field>
        <Field
          id="pause_alt_message"
          label="Mensaje alternativo"
          help="Reemplaza al anterior en el momento que elijas. Vacío: siempre el mismo."
          wide
        >
          <textarea
            id="pause_alt_message"
            name="pause_alt_message"
            rows={2}
            maxLength={300}
            defaultValue={s.pause.alt_message}
            placeholder="Ejemplo: Mañana a partir de las 9 te contesta Marta."
            className={textarea}
          />
        </Field>
        <Field id="pause_alt_when" label="Cuándo va el alternativo" wide>
          <Pick
            id="pause_alt_when"
            value={s.pause.alt_when}
            options={[
              ["off_hours", "Fuera del horario del equipo"],
              ["low_season", "En temporada baja"],
            ]}
          />
        </Field>
        <Field id="office_from" label="El equipo atiende desde (hora)">
          <Num id="office_from" value={s.pause.office_from} min={0} max={23} />
        </Field>
        <Field id="office_to" label="El equipo atiende hasta (hora)">
          <Num id="office_to" value={s.pause.office_to} min={1} max={24} />
        </Field>
        <Field id="season_from" label="Temporada baja desde (día/mes)">
          <Input
            id="season_from"
            name="season_from"
            defaultValue={toDayMonth(s.pause.season_from)}
            maxLength={5}
          />
        </Field>
        <Field id="season_to" label="Temporada baja hasta (día/mes)">
          <Input
            id="season_to"
            name="season_to"
            defaultValue={toDayMonth(s.pause.season_to)}
            maxLength={5}
          />
        </Field>
      </Group>

      <Group
        title="Seguimientos"
        help="Si la persona no contesta, le escribe hasta dos veces. Cuanto más cerca está la fecha, antes sale."
        testId="options-followups"
      >
        <Check
          name="followups_enabled"
          checked={s.followups.enabled}
          label="Mandar seguimientos"
          help="Se cortan si la persona contesta, paga o pide que no le escriban más."
        />
        <Field id="followups_from" label="Desde qué hora salen">
          <Num id="followups_from" value={s.followups.from} min={6} max={20} />
        </Field>
        <Field id="followups_to" label="Hasta qué hora salen">
          <Num id="followups_to" value={s.followups.to} min={10} max={23} />
        </Field>
        <div className="space-y-2 md:col-span-2">
          <p className="text-xs text-muted-foreground">
            Horas desde el último mensaje, según cuánto falta para la fecha que
            consultó. Pasadas 24 horas sin que escriba, WhatsApp solo permite
            mandar una plantilla aprobada por Meta.
          </p>
          <div className="grid grid-cols-[1fr_4.5rem_4.5rem] items-center gap-2 text-sm">
            <span className="text-xs text-muted-foreground">La fecha es</span>
            <span className="text-xs text-muted-foreground">Primero</span>
            <span className="text-xs text-muted-foreground">Segundo</span>
            {FOLLOWUP_TIERS.map((t) => (
              <div key={t} className="contents">
                <span>{TIER_LABELS[t]}</span>
                {(["first", "second"] as const).map((k) => (
                  <Input
                    key={k}
                    name={`followup_${t}_${k}`}
                    aria-label={`${TIER_LABELS[t]}: ${k === "first" ? "primer" : "segundo"} seguimiento, en horas`}
                    type="number"
                    min={k === "first" ? 1 : 2}
                    max={k === "first" ? 72 : 240}
                    step={1}
                    required
                    defaultValue={s.followups[t][k]}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </Group>
    </>
  );
}
