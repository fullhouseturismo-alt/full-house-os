// Igualaciones de precio con Booking: qué se igualó, cuánto se descontó y qué capturas pasaron a una
// persona, con la captura que mandó el huésped. Acá sí se ve el límite: es para el dueño.
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatMoney } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";

const OUTCOME: Record<string, string> = {
  matched: "Igualado",
  below_limit: "Debajo del límite",
  no_fees: "Faltan las comisiones",
  rule: "Elegiste no igualar",
  mismatch: "La captura no coincide",
  unreadable: "La captura no se lee",
};

const shortDate = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
};

export async function PriceMatches({ propertyId }: { propertyId: string }) {
  const db = await createClient();
  const { data, error } = await db
    .from("price_matches")
    .select(
      "id, check_in, check_out, currency, outcome, normal_cents, booking_cents, limit_cents, discount_cents, detail, conversation_id, unit_types(name), messages(media_path)",
    )
    .eq("property_id", propertyId)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw new Error(`igualaciones: ${error.message}`);
  if (!data.length) return null;
  const paths = data.flatMap((r) => r.messages?.media_path ?? []);
  const { data: signed } = paths.length
    ? await db.storage.from("media").createSignedUrls(paths, 3600)
    : { data: [] };
  const url = new Map(
    (signed ?? []).flatMap((s) => (s.signedUrl ? [[s.path, s.signedUrl]] : [])),
  );
  return (
    <Card
      id="igualaciones"
      className="scroll-mt-20"
      data-testid="price-matches"
    >
      <CardHeader>
        <CardTitle>Precios igualados a Booking</CardTitle>
        <CardDescription>
          Las últimas 20 capturas que revisó el vendedor. Cada igualación cuenta
          como un descuento.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border">
          {data.map((r) => {
            const money = (cents: number) =>
              formatMoney(cents, r.currency === "USD" ? "USD" : "ARS");
            const capture = url.get(r.messages?.media_path ?? "");
            return (
              <li
                key={r.id}
                data-testid="price-match"
                className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3 text-sm"
              >
                <div className="min-w-0 flex-1 basis-56 space-y-1">
                  <p className="font-medium">
                    {r.unit_types?.name ?? "Unidad"}, del{" "}
                    {shortDate(r.check_in)} al {shortDate(r.check_out)}
                  </p>
                  <p className="text-muted-foreground tabular-nums">
                    Tu precio {money(r.normal_cents)}
                    {r.booking_cents !== null &&
                      `, Booking ${money(r.booking_cents)}`}
                    {r.outcome === "matched" &&
                      `, descuento ${money(r.discount_cents)}`}
                    {r.outcome === "below_limit" &&
                      r.limit_cents !== null &&
                      `, límite ${money(r.limit_cents)}`}
                  </p>
                  {r.detail && (
                    <p className="text-xs text-muted-foreground">
                      Motivo: {r.detail}.
                    </p>
                  )}
                </div>
                <Badge
                  variant={r.outcome === "matched" ? "default" : "outline"}
                >
                  {OUTCOME[r.outcome] ?? r.outcome}
                </Badge>
                <div className="flex gap-3">
                  {capture && (
                    <a
                      href={capture}
                      target="_blank"
                      rel="noreferrer"
                      className="underline underline-offset-4"
                    >
                      Ver captura
                    </a>
                  )}
                  {r.conversation_id && (
                    <Link
                      href={`/bandeja?c=${r.conversation_id}`}
                      className="underline underline-offset-4"
                    >
                      Ver charla
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
