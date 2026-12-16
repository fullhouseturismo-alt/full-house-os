"use client";
// Alta manual de una reserva (teléfono, mostrador u OTA cargada a mano). El precio lo propone el
// cotizador con las tarifas cargadas y se puede cambiar. Al guardar pasa por el candado: si no
// hay lugar, se ve el motivo y no se crea nada.
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import {
  createReservationAction,
  quoteStayAction,
} from "@/app/(panel)/reservas/actions";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOptGroup,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { addDays, diffDays } from "@/domain/pms/calendar";
import type { Proposal } from "@/domain/pms/proposal";
import { BOOKING_CHANNEL } from "@/lib/labels";
import {
  centsToInput,
  formatMoney,
  parseMoneyToCents,
  type Currency,
} from "@/lib/money";
import type { Database } from "@/lib/supabase/database.types";
import { GuestPicker, guestPayload, type GuestValue } from "./guest-picker";
import { isOtaChannel } from "./reservation-style";
import { attempt } from "@/lib/load-error";
import { QuoteError } from "@/components/quote-error";

type Channel = Database["public"]["Enums"]["booking_channel"];

export type FormUnitType = {
  id: string;
  name: string;
  maxOccupancy: number;
  units: { id: string; name: string }[];
};
export type FormRatePlan = {
  id: string;
  name: string;
  depositPct: number;
  policy: string | null;
};

const DIRECT_CHANNELS: Channel[] = [
  "direct_phone",
  "direct_whatsapp",
  "direct_instagram",
  "direct_email",
  "direct_web",
  "walk_in",
];
const OTA_CHANNELS: Channel[] = [
  "booking",
  "airbnb",
  "expedia",
  "despegar",
  "google",
  "agoda",
  "hostelworld",
  "agency",
  "other",
];

export function ChannelSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: Channel;
  onChange: (c: Channel) => void;
}) {
  return (
    <NativeSelect
      id={id}
      className="w-full"
      value={value}
      onChange={(e) => onChange(e.target.value as Channel)}
      data-testid="res-channel"
    >
      <NativeSelectOptGroup label="Directo">
        {DIRECT_CHANNELS.map((c) => (
          <NativeSelectOption key={c} value={c}>
            {BOOKING_CHANNEL[c]}
          </NativeSelectOption>
        ))}
      </NativeSelectOptGroup>
      <NativeSelectOptGroup label="OTA o intermediario">
        {OTA_CHANNELS.map((c) => (
          <NativeSelectOption key={c} value={c}>
            {BOOKING_CHANNEL[c]}
          </NativeSelectOption>
        ))}
      </NativeSelectOptGroup>
    </NativeSelect>
  );
}

export function ReservationForm({
  propertyId,
  currency,
  unitTypes,
  ratePlans,
  today,
  initial,
}: {
  propertyId: string;
  currency: Currency;
  unitTypes: FormUnitType[];
  ratePlans: FormRatePlan[];
  today: string;
  initial?: { checkIn?: string; unitTypeId?: string; unitId?: string };
}) {
  const uid = useId();
  const router = useRouter();
  const [guest, setGuest] = useState<GuestValue>({
    kind: "new",
    name: "",
    phone: "",
    email: "",
  });
  const [channel, setChannel] = useState<Channel>("direct_phone");
  const [commission, setCommission] = useState("15");
  const [externalRef, setExternalRef] = useState("");
  const [checkIn, setCheckIn] = useState(initial?.checkIn ?? today);
  const [checkOut, setCheckOut] = useState(
    addDays(initial?.checkIn ?? today, 2),
  );
  const [typeId, setTypeId] = useState(
    initial?.unitTypeId ?? unitTypes[0]?.id ?? "",
  );
  const [unitId, setUnitId] = useState(initial?.unitId ?? "");
  const [adults, setAdults] = useState(2);
  const [ages, setAges] = useState<string[]>([]);
  const [planId, setPlanId] = useState(ratePlans[0]?.id ?? "");
  const [total, setTotal] = useState("");
  const [totalTouched, setTotalTouched] = useState(false);
  const [paid, setPaid] = useState("");
  const [status, setStatus] = useState<"tentative" | "confirmed">("tentative");
  const [notes, setNotes] = useState("");
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  // No se pudo leer el precio: no hay cotización hasta que se reintente.
  const [quoteFailed, setQuoteFailed] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const [tries, setTries] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const type = unitTypes.find((t) => t.id === typeId);
  const plan = ratePlans.find((p) => p.id === planId);
  const nights = diffDays(checkIn, checkOut);
  const childAges = ages.map((a) => Number.parseInt(a, 10));
  const agesComplete = childAges.every(
    (a) => Number.isInteger(a) && a >= 0 && a <= 17,
  );

  useEffect(() => {
    if (!typeId || !checkIn || !checkOut || nights < 1 || !agesComplete) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      setQuoting(true);
      const r = await attempt(() =>
        quoteStayAction({
          propertyId,
          unitTypeId: typeId,
          ratePlanId: planId || null,
          checkIn,
          checkOut,
          adults,
          children: childAges.length,
          childrenAges: childAges,
        }),
      );
      if (cancelled) return;
      setQuoting(false);
      setQuoteFailed(!r.ok && "failed" in r);
      setProposal(r.ok ? r.value : null);
      setQuoteError(r.ok ? null : r.message);
      // Sin precio para estas fechas no queda cargado el de la cotización anterior.
      if (!totalTouched)
        setTotal(
          r.ok && r.value.totalCents !== null
            ? centsToInput(r.value.totalCents)
            : "",
        );
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // childAges se deriva de ages; con ages alcanza.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    propertyId,
    typeId,
    planId,
    checkIn,
    checkOut,
    adults,
    ages,
    totalTouched,
    nights,
    agesComplete,
    tries,
  ]);

  const totalCents = total.trim() ? parseMoneyToCents(total) : 0n;
  const paidCents = paid.trim() ? parseMoneyToCents(paid) : 0n;
  const hasPayment = paidCents !== null && paidCents > 0n;
  const ota = isOtaChannel(channel);
  const depositSuggested =
    plan && totalCents !== null && totalCents > 0n
      ? Math.round((Number(totalCents) * plan.depositPct) / 100 / 100) * 100
      : null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (quoteFailed && !total.trim())
      return setError(
        "No se pudo calcular el precio. Tocá Reintentar o cargá el total a mano.",
      );
    if (totalCents === null || totalCents < 0n)
      return setError("El total no es un monto válido. Ejemplo: 150.000");
    if (paidCents === null || paidCents < 0n)
      return setError("Lo pagado no es un monto válido. Ejemplo: 45.000");
    if (!agesComplete)
      return setError("Cargá la edad de cada chico (de 0 a 17).");
    start(async () => {
      const r = await attempt(() =>
        createReservationAction({
          propertyId,
          guest: guestPayload(guest),
          unitTypeId: typeId,
          unitId: unitId || null,
          ratePlanId: planId || null,
          checkIn,
          checkOut,
          adults,
          children: childAges.length,
          childrenAges: childAges,
          channel,
          otaCommissionPct: ota ? Number(commission.replace(",", ".")) || 0 : 0,
          status,
          totalCents: Number(totalCents),
          paidCents: Number(paidCents),
          externalRef: externalRef.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      );
      if (r.ok) router.push(`/reservas/${r.value.reservationId}?creada=1`);
      else setError(r.message);
    });
  }

  const section =
    "space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5";

  return (
    <form
      onSubmit={submit}
      className="mt-6 space-y-5"
      data-testid="reservation-form"
    >
      <section className={section}>
        <GuestPicker
          propertyId={propertyId}
          value={guest}
          onChange={setGuest}
        />
      </section>

      <section className={section} aria-labelledby={`${uid}-stay`}>
        <h2 id={`${uid}-stay`} className="font-medium">
          Estadía
        </h2>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-in`}>Llegada</Label>
            <Input
              id={`${uid}-in`}
              type="date"
              required
              value={checkIn}
              onChange={(e) => {
                const v = e.target.value;
                setCheckIn(v);
                if (v && checkOut <= v) setCheckOut(addDays(v, 1));
              }}
              data-testid="res-check-in"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-out`}>Salida</Label>
            <Input
              id={`${uid}-out`}
              type="date"
              required
              min={checkIn ? addDays(checkIn, 1) : undefined}
              value={checkOut}
              onChange={(e) => setCheckOut(e.target.value)}
              data-testid="res-check-out"
            />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-type`}>Tipo de unidad</Label>
            <NativeSelect
              id={`${uid}-type`}
              className="w-full"
              value={typeId}
              onChange={(e) => {
                setTypeId(e.target.value);
                setUnitId("");
              }}
              data-testid="res-unit-type"
            >
              {unitTypes.map((t) => (
                <NativeSelectOption key={t.id} value={t.id}>
                  {t.name} (hasta {t.maxOccupancy})
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-unit`}>Unidad</Label>
            <NativeSelect
              id={`${uid}-unit`}
              className="w-full"
              value={unitId}
              onChange={(e) => setUnitId(e.target.value)}
              data-testid="res-unit"
            >
              <NativeSelectOption value="">La primera libre</NativeSelectOption>
              {type?.units.map((u) => (
                <NativeSelectOption key={u.id} value={u.id}>
                  {u.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-adults`}>Adultos</Label>
            <Input
              id={`${uid}-adults`}
              type="number"
              min={1}
              max={30}
              required
              value={adults}
              onChange={(e) =>
                setAdults(Math.max(1, Number(e.target.value) || 1))
              }
              data-testid="res-adults"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-children`}>Chicos</Label>
            <Input
              id={`${uid}-children`}
              type="number"
              min={0}
              max={20}
              value={ages.length}
              onChange={(e) => {
                const n = Math.min(
                  20,
                  Math.max(0, Number(e.target.value) || 0),
                );
                setAges((a) => Array.from({ length: n }, (_, i) => a[i] ?? ""));
              }}
              data-testid="res-children"
            />
          </div>
        </div>
        {ages.length > 0 && (
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Edad de cada chico</legend>
            <div className="flex flex-wrap gap-2">
              {ages.map((a, i) => (
                <Input
                  key={i}
                  aria-label={`Edad del chico ${i + 1}`}
                  type="number"
                  min={0}
                  max={17}
                  required
                  className="w-20"
                  value={a}
                  onChange={(e) =>
                    setAges((all) =>
                      all.map((x, j) => (j === i ? e.target.value : x)),
                    )
                  }
                />
              ))}
            </div>
          </fieldset>
        )}
        {type && adults + ages.length > type.maxOccupancy && (
          <p role="alert" className="text-sm text-destructive">
            {type.name} es para hasta {type.maxOccupancy} personas.
          </p>
        )}
      </section>

      <section className={section} aria-labelledby={`${uid}-origin`}>
        <h2 id={`${uid}-origin`} className="font-medium">
          Origen
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-channel`}>Canal</Label>
            <ChannelSelect
              id={`${uid}-channel`}
              value={channel}
              onChange={setChannel}
            />
          </div>
          {ota && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor={`${uid}-comm`}>Comisión %</Label>
                <Input
                  id={`${uid}-comm`}
                  inputMode="decimal"
                  value={commission}
                  onChange={(e) => setCommission(e.target.value)}
                  data-testid="res-commission"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${uid}-ref`}>
                  Número de reserva en el canal
                </Label>
                <Input
                  id={`${uid}-ref`}
                  maxLength={120}
                  value={externalRef}
                  onChange={(e) => setExternalRef(e.target.value)}
                  data-testid="res-external-ref"
                />
              </div>
            </>
          )}
        </div>
      </section>

      <section className={section} aria-labelledby={`${uid}-price`}>
        <h2 id={`${uid}-price`} className="font-medium">
          Precio y pago
        </h2>
        {ratePlans.length > 0 && (
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-plan`}>Plan de tarifa</Label>
            <NativeSelect
              id={`${uid}-plan`}
              className="w-full sm:w-80"
              value={planId}
              onChange={(e) => setPlanId(e.target.value)}
              data-testid="res-plan"
            >
              {ratePlans.map((p) => (
                <NativeSelectOption key={p.id} value={p.id}>
                  {p.name} (seña {p.depositPct}%)
                </NativeSelectOption>
              ))}
            </NativeSelect>
            {plan?.policy && (
              <p className="text-xs text-muted-foreground">{plan.policy}</p>
            )}
          </div>
        )}

        <div
          className="rounded-lg border border-border bg-muted/40 p-3 text-sm"
          aria-live="polite"
          data-testid="res-proposal"
        >
          {quoteFailed ? (
            <QuoteError
              pending={quoting}
              retry={() => setTries((n) => n + 1)}
            />
          ) : quoteError ? (
            <p>{quoteError}</p>
          ) : !proposal ? (
            <p className="text-muted-foreground">
              Completá fechas, tipo y personas para ver el precio de tarifa.
            </p>
          ) : (
            <div className="space-y-1">
              <p className="flex flex-wrap items-center gap-2">
                <span>
                  {proposal.nights} {proposal.nights === 1 ? "noche" : "noches"}
                  . Libres de ese tipo:{" "}
                  <strong className="tabular-nums">{proposal.unitsFree}</strong>
                </span>
                <ConfidenceBadge
                  level={proposal.verified ? "verified" : "proxy"}
                />
              </p>
              {proposal.totalCents !== null && (
                <p className="flex flex-wrap items-center gap-2">
                  <span>
                    Precio de tarifa:{" "}
                    <strong className="tabular-nums">
                      {formatMoney(proposal.totalCents, currency)}
                    </strong>
                  </span>
                  <ConfidenceBadge level="verified" />
                </p>
              )}
              {proposal.warning && (
                <p className="border-l-4 border-warning pl-2 font-medium">
                  Ojo: {proposal.warning} Igual podés cargarla si ya está
                  vendida.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-total`}>
              Total ({currency === "USD" ? "US$" : "$"})
            </Label>
            <Input
              id={`${uid}-total`}
              inputMode="decimal"
              value={total}
              placeholder="150.000"
              onChange={(e) => {
                setTotal(e.target.value);
                setTotalTouched(true);
              }}
              aria-invalid={totalCents === null}
              data-testid="res-total"
            />
            {totalTouched && proposal?.totalCents != null && (
              <button
                type="button"
                className="text-xs underline-offset-2 hover:underline"
                onClick={() => {
                  setTotal(centsToInput(proposal.totalCents ?? 0));
                  setTotalTouched(false);
                }}
              >
                Volver al precio de tarifa
              </button>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-paid`}>Pagado hasta hoy</Label>
            <Input
              id={`${uid}-paid`}
              inputMode="decimal"
              value={paid}
              placeholder="0"
              onChange={(e) => setPaid(e.target.value)}
              aria-invalid={paidCents === null}
              data-testid="res-paid"
            />
            {depositSuggested !== null && (
              <p className="text-xs text-muted-foreground">
                Seña del plan: {formatMoney(depositSuggested, currency)}
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-status`}>Estado</Label>
            <NativeSelect
              id={`${uid}-status`}
              className="w-full"
              value={hasPayment ? "confirmed" : status}
              disabled={hasPayment}
              onChange={(e) =>
                setStatus(e.target.value as "tentative" | "confirmed")
              }
              data-testid="res-status"
            >
              <NativeSelectOption value="tentative">
                Sin seña todavía
              </NativeSelectOption>
              <NativeSelectOption value="confirmed">
                Confirmada (seña o garantía)
              </NativeSelectOption>
            </NativeSelect>
            {hasPayment && (
              <p className="text-xs text-muted-foreground">
                Queda confirmada porque ya hay un pago.
              </p>
            )}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${uid}-notes`}>Notas y pedidos</Label>
          <textarea
            id={`${uid}-notes`}
            maxLength={1000}
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ej. llegan tarde, piden cuna"
            className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
            data-testid="res-notes"
          />
        </div>
      </section>

      {error && (
        <p
          role="alert"
          data-testid="res-error"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2 text-sm"
        >
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <Button
          type="submit"
          size="lg"
          className="w-full sm:w-auto"
          disabled={pending}
          data-testid="res-submit"
        >
          {pending ? "Guardando..." : "Crear reserva"}
        </Button>
      </div>
    </form>
  );
}
