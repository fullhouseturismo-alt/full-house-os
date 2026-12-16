"use client";
// Tablero del pipeline: arrastrar una tarjeta a otra columna cambia la etapa. En el celular (o
// con teclado) cada tarjeta tiene "Mover a". Pasar a "Perdida" pide el motivo.
import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { Megaphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { LOST_REASONS, OPPORTUNITY_STAGE } from "@/lib/labels";
import type { Database } from "@/lib/supabase/database.types";
import { cn } from "@/lib/utils";
import { moveOpportunityAction } from "./actions";
import { attempt } from "@/lib/load-error";

type Stage = Database["public"]["Enums"]["opportunity_stage"];

export type Card = {
  id: string;
  stage: Stage;
  name: string;
  channel: string;
  dates: string | null;
  value: string | null;
  age: string;
  fromAd: boolean;
  lostReason: string | null;
  conversationId: string | null;
};

export function Board({
  stages,
  cards,
  totals,
}: {
  stages: Stage[];
  cards: Card[];
  totals: Record<string, number>;
}) {
  const [optimistic, applyMove] = useOptimistic(
    cards,
    (state, move: { id: string; stage: Stage; lostReason?: string }) =>
      state.map((c) =>
        c.id === move.id
          ? { ...c, stage: move.stage, lostReason: move.lostReason ?? null }
          : c,
      ),
  );
  const [, startTransition] = useTransition();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
  const [pendingLost, setPendingLost] = useState<Card | null>(null);
  const [reason, setReason] = useState<string>(LOST_REASONS[0]);
  const [other, setOther] = useState("");
  const [error, setError] = useState<string | null>(null);

  function move(card: Card, stage: Stage, lostReason?: string) {
    if (card.stage === stage) return;
    if (stage === "lost" && !lostReason) {
      setPendingLost(card);
      return;
    }
    setError(null);
    startTransition(async () => {
      applyMove({ id: card.id, stage, lostReason });
      const result = await attempt(() => moveOpportunityAction({
        opportunityId: card.id,
        stage,
        lostReason,
      }));
      if (!result.ok) setError(result.message);
    });
  }

  return (
    <>
      {error && (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2 text-sm"
        >
          {error}
        </p>
      )}
      <div
        className="relative mt-4 flex gap-3 overflow-x-auto pb-3"
        data-testid="pipeline-board"
      >
        {stages.map((stage) => {
          const column = optimistic.filter((c) => c.stage === stage);
          return (
            <section
              key={stage}
              aria-label={OPPORTUNITY_STAGE[stage]}
              data-stage={stage}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(stage);
              }}
              onDragLeave={() => setOver((s) => (s === stage ? null : s))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                const card = optimistic.find(
                  (c) =>
                    c.id === (dragging ?? e.dataTransfer.getData("text/plain")),
                );
                if (card) move(card, stage);
                setDragging(null);
              }}
              className={cn(
                "flex w-64 shrink-0 flex-col rounded-xl border border-border bg-muted/40 p-2",
                over === stage && "border-primary bg-primary/5",
              )}
            >
              <h2 className="flex items-center justify-between px-1 py-1 text-sm font-medium">
                {OPPORTUNITY_STAGE[stage]}
                <span
                  className="text-xs text-muted-foreground"
                  data-testid={`count-${stage}`}
                >
                  {(totals[stage] ?? 0) -
                    cards.filter((c) => c.stage === stage).length +
                    column.length}
                </span>
              </h2>
              <ul className="mt-1 flex max-h-[65vh] flex-col gap-2 overflow-y-auto">
                {column.map((card) => (
                  <li
                    key={card.id}
                    draggable
                    onDragStart={(e) => {
                      setDragging(card.id);
                      e.dataTransfer.setData("text/plain", card.id);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={() => setDragging(null)}
                    className={cn(
                      "cursor-grab rounded-lg border border-border bg-card p-3 text-sm shadow-xs",
                      dragging === card.id && "opacity-50",
                    )}
                    data-testid="pipeline-card"
                  >
                    <div className="flex items-start justify-between gap-2">
                      {card.conversationId ? (
                        <Link
                          href={`/bandeja?c=${card.conversationId}`}
                          className="font-medium hover:underline"
                        >
                          {card.name}
                        </Link>
                      ) : (
                        <p className="font-medium">{card.name}</p>
                      )}
                      {card.fromAd && (
                        <Megaphone
                          className="size-4 shrink-0 text-muted-foreground"
                          aria-label="Vino de un anuncio"
                        />
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {[card.channel, card.dates, card.value]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {card.lostReason && (
                      <p className="mt-1 text-xs text-destructive">
                        {card.lostReason}
                      </p>
                    )}
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-muted-foreground">
                        {card.age}
                      </span>
                      <label className="text-[11px]">
                        <span className="sr-only">Mover {card.name} a</span>
                        <select
                          value={card.stage}
                          onChange={(e) => move(card, e.target.value as Stage)}
                          className="h-7 rounded-md border border-input bg-transparent px-1 text-xs"
                        >
                          {stages.map((s) => (
                            <option key={s} value={s}>
                              {OPPORTUNITY_STAGE[s]}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      <Sheet
        open={pendingLost !== null}
        onOpenChange={(open) => !open && setPendingLost(null)}
      >
        <SheetContent
          side="bottom"
          className="mx-auto max-w-lg rounded-t-xl p-5"
        >
          <SheetHeader className="p-0">
            <SheetTitle>¿Por qué se perdió?</SheetTitle>
            <SheetDescription>
              {pendingLost?.name}. El motivo es obligatorio: con esto se ve qué
              ajustar.
            </SheetDescription>
          </SheetHeader>
          <form
            className="mt-3 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              const final = reason === "otro" ? other.trim() : reason;
              if (!pendingLost || !final) return;
              move(pendingLost, "lost", final);
              setPendingLost(null);
              setOther("");
            }}
          >
            {[...LOST_REASONS, "otro"].map((r) => (
              <label key={r} className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="reason"
                  value={r}
                  checked={reason === r}
                  onChange={() => setReason(r)}
                />
                {r === "otro" ? "Otro motivo" : r}
              </label>
            ))}
            {reason === "otro" && (
              <input
                aria-label="Otro motivo"
                required
                maxLength={300}
                value={other}
                onChange={(e) => setOther(e.target.value)}
                className="h-9 w-full rounded-lg border border-input bg-transparent px-2 text-base md:text-sm"
              />
            )}
            <Button type="submit" className="w-full">
              Marcar como perdida
            </Button>
          </form>
        </SheetContent>
      </Sheet>
    </>
  );
}
