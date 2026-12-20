"use client";
// Lo que se puede sumar a la estadía: una oferta destacada y, plegadas, las demás. El precio se ve
// siempre antes de confirmar. Cuando la destacada entra en pantalla se avisa que se mostró.
import { useEffect, useRef, useState } from "react";
import { ActionForm, type ActionResult } from "@/components/desk/action-form";
import { Button } from "@/components/ui/button";
import { formatMoney, type Currency } from "@/lib/money";

export type OfferCard = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  imageUrl: string | null;
  /** "para el jueves 24" o vacío si es para hoy. */
  when: string;
  left: number | null;
};
type Act = (fd: FormData) => Promise<ActionResult>;

export function GuestOffers({
  token,
  featured,
  others,
  currency,
  online,
  order,
  seen,
}: {
  token: string;
  featured: OfferCard | null;
  others: OfferCard[];
  currency: Currency;
  /** Se puede pagar con Mercado Pago. */
  online: boolean;
  order: Act;
  seen: (token: string, offerId: string) => Promise<void>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const id = featured?.id;
  useEffect(() => {
    const el = box.current;
    if (!id || !el) return;
    const o = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        o.disconnect();
        void seen(token, id).catch(() => undefined);
      },
      { threshold: 0.5 },
    );
    o.observe(el);
    return () => o.disconnect();
  }, [id, token, seen]);

  const props = { token, currency, online, order };
  return (
    <div className="space-y-3">
      {featured && (
        <div
          ref={box}
          className="overflow-hidden rounded-xl border border-border bg-card"
          data-testid="offer-featured"
        >
          {featured.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={featured.imageUrl}
              alt=""
              className="h-44 w-full object-cover"
            />
          )}
          <div className="p-4">
            <p className="text-sm text-muted-foreground">
              Para sumar a tu estadía
            </p>
            <Offer offer={featured} {...props} />
          </div>
        </div>
      )}
      {others.length > 0 && (
        <details
          className="rounded-xl border border-border bg-card p-4"
          data-testid="offer-list"
          open={!featured}
        >
          <summary className="cursor-pointer font-heading text-lg font-semibold">
            {featured
              ? "Ver qué más podés sumar"
              : "Qué podés sumar a tu estadía"}
          </summary>
          <ul className="mt-3 divide-y divide-border">
            {others.map((o) => (
              <li key={o.id} className="py-3 first:pt-0 last:pb-0">
                <Offer offer={o} {...props} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Offer({
  offer: o,
  token,
  currency,
  online,
  order,
}: {
  offer: OfferCard;
  token: string;
  currency: Currency;
  online: boolean;
  order: Act;
}) {
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const max = Math.min(o.left ?? 10, 10);
  return (
    <div data-testid="offer" data-offer={o.name}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-base font-medium wrap-anywhere">{o.name}</p>
        <p className="shrink-0 font-medium tabular-nums">
          {formatMoney(o.priceCents, currency)}
        </p>
      </div>
      {o.description && (
        <p className="mt-1 text-sm text-muted-foreground">{o.description}</p>
      )}
      {(o.when || (o.left !== null && o.left <= 3)) && (
        <p className="mt-1 text-sm">
          {[
            o.when,
            o.left !== null && o.left <= 3
              ? o.left === 1
                ? "queda 1 lugar"
                : `quedan ${o.left} lugares`
              : "",
          ]
            .filter(Boolean)
            .join(", ")
            .replace(/^./, (c) => c.toUpperCase())}
        </p>
      )}
      {!open ? (
        <Button
          type="button"
          size="lg"
          variant="outline"
          className="mt-3 w-full"
          onClick={() => setOpen(true)}
        >
          Lo quiero
        </Button>
      ) : (
        <div className="mt-3 border-t border-border pt-3">
          <ActionForm
            action={order}
            submit={`Confirmar por ${formatMoney(o.priceCents * quantity, currency)}`}
            size="lg"
            hidden={{ token, offerId: o.id }}
            testId="offer-order"
          >
            {max > 1 && (
              <div className="flex items-center justify-between gap-3">
                <label htmlFor={`q-${o.id}`} className="text-sm font-medium">
                  Cantidad
                </label>
                <select
                  id={`q-${o.id}`}
                  name="quantity"
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value))}
                  className="h-11 rounded-lg border border-input bg-transparent px-3 text-base"
                >
                  {Array.from({ length: max }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="space-y-1.5">
              <label htmlFor={`n-${o.id}`} className="text-sm font-medium">
                Horario o aclaración (opcional)
              </label>
              <textarea
                id={`n-${o.id}`}
                name="note"
                rows={2}
                maxLength={400}
                className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-base"
              />
            </div>
            {online ? (
              <fieldset className="space-y-1">
                <legend className="text-sm font-medium">Cómo lo pagás</legend>
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="payment"
                    value="folio"
                    defaultChecked
                    className="size-4"
                  />
                  Se suma a mi cuenta y pago en recepción
                </label>
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="payment"
                    value="mercadopago"
                    className="size-4"
                  />
                  Pago ahora con Mercado Pago
                </label>
              </fieldset>
            ) : (
              <p className="text-sm text-muted-foreground">
                Se suma a tu cuenta y lo pagás en recepción.
              </p>
            )}
          </ActionForm>
        </div>
      )}
    </div>
  );
}
