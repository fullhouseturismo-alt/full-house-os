"use client";
// Elegir el huésped de una reserva: buscar uno que ya está en la base (por nombre, teléfono o
// email) o cargar uno nuevo. Si el nuevo tiene teléfono o email de alguien existente, el servidor
// usa esa ficha en vez de duplicarla.
import { useEffect, useId, useState } from "react";
import { Search, UserRound, X } from "lucide-react";
import {
  searchGuestsAction,
  type GuestMatch,
} from "@/app/(panel)/reservas/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { LOAD_ERROR } from "@/lib/load-error";

export type GuestValue =
  | { kind: "existing"; guestId: string; name: string }
  | { kind: "new"; name: string; phone: string; email: string };

/** Lo escrito en el buscador, en el campo que corresponde: email, teléfono o nombre. */
function fromSearch(term: string): GuestValue {
  const text = term.trim();
  const empty = { kind: "new" as const, name: "", phone: "", email: "" };
  if (text.includes("@")) return { ...empty, email: text };
  if (/^[\d\s+()-]{6,}$/.test(text)) return { ...empty, phone: text };
  return { ...empty, name: text };
}

export function GuestPicker({
  propertyId,
  value,
  onChange,
  label = "Huésped",
}: {
  propertyId: string;
  value: GuestValue;
  onChange: (v: GuestValue) => void;
  label?: string;
}) {
  const uid = useId();
  const [mode, setMode] = useState<"search" | "new">(
    value.kind === "new" && value.name ? "new" : "search",
  );
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<GuestMatch[]>([]);
  // Para qué texto son los resultados: hasta que coincida con lo escrito, sigue "Buscando...".
  const [searched, setSearched] = useState("");
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (mode !== "search" || term.trim().length < 2) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      const r = await searchGuestsAction(propertyId, term).catch(() => null);
      if (!cancelled) {
        setResults(r ?? []);
        setFailed(!r);
        setSearched(term);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [term, mode, propertyId, tries]);

  const newValue =
    value.kind === "new"
      ? value
      : { kind: "new" as const, name: "", phone: "", email: "" };

  return (
    <fieldset className="space-y-3" data-testid="guest-picker">
      <legend className="text-sm font-medium">{label}</legend>
      <div
        className="inline-flex rounded-lg border border-border p-0.5"
        role="group"
        aria-label="Cómo cargar el huésped"
      >
        {(
          [
            ["search", "Buscar existente"],
            ["new", "Cargar nuevo"],
          ] as const
        ).map(([m, text]) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => {
              setMode(m);
              if (m === "new" && value.kind !== "new") onChange(newValue);
            }}
            className={cn(
              "rounded-md px-3 py-1 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              mode === m ? "bg-foreground text-background" : "hover:bg-muted",
            )}
            data-testid={`guest-mode-${m}`}
          >
            {text}
          </button>
        ))}
      </div>

      {mode === "search" ? (
        value.kind === "existing" ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2">
            <span className="flex min-w-0 items-center gap-2 text-sm">
              <UserRound className="size-4 shrink-0" aria-hidden />
              <span
                className="truncate font-medium"
                data-testid="guest-selected"
              >
                {value.name}
              </span>
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onChange(newValue)}
            >
              <X /> Cambiar
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            <Label htmlFor={`${uid}-q`} className="sr-only">
              Buscar huésped
            </Label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                id={`${uid}-q`}
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder="Nombre, teléfono o email"
                className="pl-8"
                autoComplete="off"
                data-testid="guest-search"
              />
            </div>
            {term.trim().length >= 2 && (
              <ul
                className="divide-y divide-border rounded-lg border border-border"
                aria-live="polite"
              >
                {results.length === 0 && searched !== term ? (
                  <li className="px-3 py-2 text-sm text-muted-foreground">
                    Buscando...
                  </li>
                ) : failed ? (
                  <li
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
                  >
                    {LOAD_ERROR}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSearched("");
                        setTries((n) => n + 1);
                      }}
                    >
                      Reintentar
                    </Button>
                  </li>
                ) : results.length === 0 ? (
                  <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm text-muted-foreground">
                    No encontré a nadie así.
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        onChange(fromSearch(term));
                        setMode("new");
                      }}
                      data-testid="guest-load-new"
                    >
                      Cargar como nuevo
                    </Button>
                  </li>
                ) : (
                  results.map((g) => (
                    <li key={g.id}>
                      <button
                        type="button"
                        className="w-full px-3 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted"
                        onClick={() =>
                          onChange({
                            kind: "existing",
                            guestId: g.id,
                            name: g.name,
                          })
                        }
                      >
                        <span className="font-medium">{g.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {[g.phone, g.email].filter(Boolean).join(" · ") ||
                            "Sin datos de contacto"}
                        </span>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            )}
          </div>
        )
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5 sm:col-span-3">
            <Label htmlFor={`${uid}-name`}>Nombre y apellido</Label>
            <Input
              id={`${uid}-name`}
              required
              maxLength={120}
              value={newValue.name}
              onChange={(e) => onChange({ ...newValue, name: e.target.value })}
              autoComplete="off"
              data-testid="guest-name"
            />
          </div>
          <div className="space-y-1.5 sm:col-span-1">
            <Label htmlFor={`${uid}-phone`}>Teléfono</Label>
            <Input
              id={`${uid}-phone`}
              type="tel"
              inputMode="tel"
              maxLength={40}
              placeholder="351 555 1234"
              value={newValue.phone}
              onChange={(e) => onChange({ ...newValue, phone: e.target.value })}
              data-testid="guest-phone"
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor={`${uid}-email`}>Email</Label>
            <Input
              id={`${uid}-email`}
              type="email"
              maxLength={200}
              value={newValue.email}
              onChange={(e) => onChange({ ...newValue, email: e.target.value })}
              data-testid="guest-email"
            />
          </div>
        </div>
      )}
    </fieldset>
  );
}

/** Lo que espera el servidor a partir de lo elegido. */
export function guestPayload(v: GuestValue) {
  return v.kind === "existing"
    ? { kind: "existing" as const, guestId: v.guestId }
    : {
        kind: "new" as const,
        name: v.name.trim(),
        phone: v.phone.trim() || undefined,
        email: v.email.trim(),
      };
}
