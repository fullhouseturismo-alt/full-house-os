"use client";
// Reserva de grupo: mismas fechas y contacto, varias unidades. Se crean en orden y, si alguna no
// entra por el candado, las demás quedan hechas y se muestra cuáles fallaron.
import Link from "next/link";
import { useId, useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  createGroupAction,
  quoteStayAction,
  type GroupResult,
} from "@/app/(panel)/reservas/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { addDays } from "@/domain/pms/calendar";
import type { Database } from "@/lib/supabase/database.types";
import { centsToInput, parseMoneyToCents, type Currency } from "@/lib/money";
import { GuestPicker, guestPayload, type GuestValue } from "./guest-picker";
import {
  ChannelSelect,
  type FormRatePlan,
  type FormUnitType,
} from "./reservation-form";
import { attempt } from "@/lib/load-error";
import { QuoteError } from "@/components/quote-error";

type Channel = Database["public"]["Enums"]["booking_channel"];

type Line = {
  key: number;
  unitTypeId: string;
  unitId: string;
  adults: number;
  children: number;
  total: string;
};

export function GroupForm({
  propertyId,
  currency,
  unitTypes,
  ratePlans,
  today,
}: {
  propertyId: string;
  currency: Currency;
  unitTypes: FormUnitType[];
  ratePlans: FormRatePlan[];
  today: string;
}) {
  const uid = useId();
  const firstType = unitTypes[0]?.id ?? "";
  const newLine = (key: number): Line => ({
    key,
    unitTypeId: firstType,
    unitId: "",
    adults: 2,
    children: 0,
    total: "",
  });
  const [name, setName] = useState("");
  const [guest, setGuest] = useState<GuestValue>({
    kind: "new",
    name: "",
    phone: "",
    email: "",
  });
  const [checkIn, setCheckIn] = useState(today);
  const [checkOut, setCheckOut] = useState(addDays(today, 2));
  const [channel, setChannel] = useState<Channel>("direct_phone");
  const [planId, setPlanId] = useState(ratePlans[0]?.id ?? "");
  const [status, setStatus] = useState<"tentative" | "confirmed">("tentative");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>([newLine(1), newLine(2)]);
  const [error, setError] = useState<string | null>(null);
  const [quoteFailed, setQuoteFailed] = useState(false);
  const [result, setResult] = useState<GroupResult | null>(null);
  const [pending, start] = useTransition();

  const update = (key: number, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  function quoteAll() {
    setError(null);
    start(async () => {
      const totals = new Map<number, string>();
      for (const l of lines) {
        const r = await attempt(() =>
          quoteStayAction({
            propertyId,
            unitTypeId: l.unitTypeId,
            ratePlanId: planId || null,
            checkIn,
            checkOut,
            adults: l.adults,
            children: l.children,
            childrenAges: [],
          }),
        );
        // Si falla una lectura no se carga ningún precio: ni siquiera los que ya se calcularon.
        if (!r.ok && "failed" in r) return setQuoteFailed(true);
        if (r.ok && r.value.totalCents !== null)
          totals.set(l.key, centsToInput(r.value.totalCents));
        else if (!r.ok) setError(r.message);
      }
      setQuoteFailed(false);
      for (const [key, total] of totals) update(key, { total });
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const items = lines.map((l) => ({
      unitTypeId: l.unitTypeId,
      unitId: l.unitId || null,
      adults: l.adults,
      children: l.children,
      totalCents: l.total.trim() ? parseMoneyToCents(l.total) : 0n,
    }));
    if (quoteFailed && lines.some((l) => !l.total.trim()))
      return setError(
        "No se pudo calcular el precio. Tocá Reintentar o cargá los totales a mano.",
      );
    if (items.some((i) => i.totalCents === null || i.totalCents < 0n))
      return setError(
        "Hay un total que no es un monto válido. Ejemplo: 150.000",
      );
    start(async () => {
      const r = await attempt(() =>
        createGroupAction({
          propertyId,
          name,
          guest: guestPayload(guest),
          ratePlanId: planId || null,
          checkIn,
          checkOut,
          channel,
          status,
          notes: notes.trim() || undefined,
          items: items.map((i) => ({ ...i, totalCents: Number(i.totalCents) })),
        }),
      );
      if (r.ok) setResult(r.value);
      else setError(r.message);
    });
  }

  if (result) {
    return (
      <div className="mt-6 space-y-4" data-testid="group-result">
        <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
          <h2 className="font-heading text-lg font-semibold">
            {result.failed.length === 0
              ? `Listo: entraron las ${result.created.length} reservas del grupo.`
              : `Entraron ${result.created.length} de ${lines.length} reservas.`}
          </h2>
          <ul className="mt-3 divide-y divide-border text-sm">
            {lines.map((l, index) => {
              const ok = result.created.find((c) => c.index === index);
              const ko = result.failed.find((f) => f.index === index);
              const type = unitTypes.find((t) => t.id === l.unitTypeId);
              const unit = type?.units.find((u) => u.id === l.unitId);
              return (
                <li
                  key={l.key}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <span>
                    {index + 1}.{" "}
                    {unit?.name ??
                      `${type?.name ?? "Unidad"} (la primera libre)`}
                  </span>
                  {ok ? (
                    <Link
                      href={`/reservas/${ok.reservationId}`}
                      className="text-success underline-offset-2 hover:underline"
                    >
                      Entró. Ver reserva
                    </Link>
                  ) : (
                    <span
                      className="text-destructive"
                      data-testid="group-failed"
                    >
                      No entró: {ko?.message}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {result.failed.length > 0 && (
            <p className="mt-3 text-sm text-muted-foreground">
              Las que no entraron no se guardaron. Cargalas en otra unidad o en
              otras fechas desde Nueva reserva.
            </p>
          )}
        </section>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => {
              setResult(null);
              setLines([newLine(1), newLine(2)]);
            }}
          >
            Cargar otro grupo
          </Button>
          <Link
            href="/calendario"
            className="inline-flex h-8 items-center px-2 text-sm underline-offset-2 hover:underline"
          >
            Ver en el calendario
          </Link>
        </div>
      </div>
    );
  }

  const section =
    "space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5";
  return (
    <form onSubmit={submit} className="mt-6 space-y-5" data-testid="group-form">
      <section className={section}>
        <div className="space-y-1.5">
          <Label htmlFor={`${uid}-name`}>Nombre del grupo</Label>
          <Input
            id={`${uid}-name`}
            required
            minLength={2}
            maxLength={120}
            placeholder="Ej. Casamiento Gómez"
            value={name}
            onChange={(e) => setName(e.target.value)}
            data-testid="group-name"
          />
        </div>
        <GuestPicker
          propertyId={propertyId}
          value={guest}
          onChange={setGuest}
          label="Contacto del grupo"
        />
      </section>

      <section className={section}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-in`}>Llegada</Label>
            <Input
              id={`${uid}-in`}
              type="date"
              required
              value={checkIn}
              onChange={(e) => {
                setCheckIn(e.target.value);
                if (e.target.value && checkOut <= e.target.value)
                  setCheckOut(addDays(e.target.value, 1));
              }}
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
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-channel`}>Canal</Label>
            <ChannelSelect
              id={`${uid}-channel`}
              value={channel}
              onChange={setChannel}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-status`}>Estado</Label>
            <NativeSelect
              id={`${uid}-status`}
              className="w-full"
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as "tentative" | "confirmed")
              }
            >
              <NativeSelectOption value="tentative">
                Sin seña todavía
              </NativeSelectOption>
              <NativeSelectOption value="confirmed">
                Confirmada
              </NativeSelectOption>
            </NativeSelect>
          </div>
        </div>
        {ratePlans.length > 0 && (
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-plan`}>Plan de tarifa</Label>
            <NativeSelect
              id={`${uid}-plan`}
              className="w-full sm:w-80"
              value={planId}
              onChange={(e) => setPlanId(e.target.value)}
            >
              {ratePlans.map((p) => (
                <NativeSelectOption key={p.id} value={p.id}>
                  {p.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        )}
      </section>

      <section className={section} aria-labelledby={`${uid}-units`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id={`${uid}-units`} className="font-medium">
            Unidades ({lines.length})
          </h2>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={quoteAll}
            disabled={pending}
          >
            Calcular precios de tarifa
          </Button>
        </div>
        {quoteFailed && (
          <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm">
            <QuoteError pending={pending} retry={quoteAll} />
          </div>
        )}
        <ol className="space-y-3">
          {lines.map((l, i) => {
            const type = unitTypes.find((t) => t.id === l.unitTypeId);
            return (
              <li
                key={l.key}
                className="grid grid-cols-2 items-end gap-3 rounded-lg border border-border p-3 sm:grid-cols-[1fr_1fr_5rem_5rem_8rem_auto]"
                data-testid="group-line"
              >
                <div className="space-y-1.5">
                  <Label htmlFor={`${uid}-t-${l.key}`}>Tipo {i + 1}</Label>
                  <NativeSelect
                    id={`${uid}-t-${l.key}`}
                    className="w-full"
                    value={l.unitTypeId}
                    onChange={(e) =>
                      update(l.key, { unitTypeId: e.target.value, unitId: "" })
                    }
                  >
                    {unitTypes.map((t) => (
                      <NativeSelectOption key={t.id} value={t.id}>
                        {t.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`${uid}-u-${l.key}`}>Unidad</Label>
                  <NativeSelect
                    id={`${uid}-u-${l.key}`}
                    className="w-full"
                    value={l.unitId}
                    onChange={(e) => update(l.key, { unitId: e.target.value })}
                  >
                    <NativeSelectOption value="">
                      La primera libre
                    </NativeSelectOption>
                    {type?.units.map((u) => (
                      <NativeSelectOption key={u.id} value={u.id}>
                        {u.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`${uid}-a-${l.key}`}>Adultos</Label>
                  <Input
                    id={`${uid}-a-${l.key}`}
                    type="number"
                    min={1}
                    max={30}
                    value={l.adults}
                    onChange={(e) =>
                      update(l.key, {
                        adults: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`${uid}-c-${l.key}`}>Chicos</Label>
                  <Input
                    id={`${uid}-c-${l.key}`}
                    type="number"
                    min={0}
                    max={20}
                    value={l.children}
                    onChange={(e) =>
                      update(l.key, {
                        children: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`${uid}-p-${l.key}`}>
                    Total ({currency === "USD" ? "US$" : "$"})
                  </Label>
                  <Input
                    id={`${uid}-p-${l.key}`}
                    inputMode="decimal"
                    placeholder="150.000"
                    value={l.total}
                    onChange={(e) => update(l.key, { total: e.target.value })}
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Sacar la unidad ${i + 1}`}
                  disabled={lines.length <= 2}
                  onClick={() =>
                    setLines((ls) => ls.filter((x) => x.key !== l.key))
                  }
                >
                  <Trash2 />
                </Button>
              </li>
            );
          })}
        </ol>
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            setLines((ls) => [
              ...ls,
              newLine(Math.max(...ls.map((x) => x.key)) + 1),
            ])
          }
          disabled={lines.length >= 30}
          data-testid="group-add-line"
        >
          <Plus /> Sumar unidad
        </Button>
        <div className="space-y-1.5">
          <Label htmlFor={`${uid}-notes`}>Notas del grupo</Label>
          <textarea
            id={`${uid}-notes`}
            maxLength={1000}
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
          />
        </div>
      </section>

      {error && (
        <p
          role="alert"
          data-testid="group-error"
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
          data-testid="group-submit"
        >
          {pending ? "Guardando..." : `Crear ${lines.length} reservas`}
        </Button>
      </div>
    </form>
  );
}
