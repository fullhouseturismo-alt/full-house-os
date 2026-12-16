"use client";
// Bloquear una unidad por mantenimiento, uso propio o a mano. La unidad tiene que estar libre en
// esas fechas; si no, el mensaje dice qué hacer.
import { useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOptGroup,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { createBlockAction } from "@/app/(panel)/calendario/actions";
import {
  BLOCK_SOURCE_LABEL,
  BLOCK_SOURCES,
  type BlockSource,
} from "@/domain/pms/block-kinds";
import { addDays } from "@/domain/pms/calendar";
import type { UnitOption } from "./move-form";
import { attempt } from "@/lib/load-error";

export function BlockForm({
  types,
  unitId,
  startsOn,
  onDone,
}: {
  types: UnitOption[];
  unitId?: string;
  startsOn: string;
  onDone?: () => void;
}) {
  const uid = useId();
  const firstUnit = types.find((t) => t.units.length)?.units[0]?.id ?? "";
  const [unit, setUnit] = useState(unitId ?? firstUnit);
  const [from, setFrom] = useState(startsOn);
  const [to, setTo] = useState(addDays(startsOn, 1));
  const [source, setSource] = useState<BlockSource>("maintenance");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await attempt(() =>
        createBlockAction({
          unitId: unit,
          startsOn: from,
          endsOn: to,
          source,
          reason,
        }),
      );
      if (r.ok) onDone?.();
      else setError(r.message);
    });
  }

  return (
    <form onSubmit={submit} className="space-y-3" data-testid="block-form">
      <div className="space-y-1.5">
        <Label htmlFor={`${uid}-unit`}>Unidad</Label>
        <NativeSelect
          id={`${uid}-unit`}
          className="w-full"
          value={unit}
          required
          onChange={(e) => setUnit(e.target.value)}
          data-testid="block-unit"
        >
          {types.map((t) => (
            <NativeSelectOptGroup key={t.id} label={t.name}>
              {t.units.map((u) => (
                <NativeSelectOption key={u.id} value={u.id}>
                  {u.name}
                </NativeSelectOption>
              ))}
            </NativeSelectOptGroup>
          ))}
        </NativeSelect>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={`${uid}-from`}>Desde</Label>
          <Input
            id={`${uid}-from`}
            type="date"
            required
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              if (e.target.value && to <= e.target.value)
                setTo(addDays(e.target.value, 1));
            }}
            data-testid="block-from"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${uid}-to`}>Disponible otra vez el</Label>
          <Input
            id={`${uid}-to`}
            type="date"
            required
            min={from ? addDays(from, 1) : undefined}
            value={to}
            onChange={(e) => setTo(e.target.value)}
            data-testid="block-to"
          />
        </div>
      </div>
      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium">Tipo de bloqueo</legend>
        <div className="flex flex-wrap gap-3 pt-1">
          {BLOCK_SOURCES.map((s) => (
            <label key={s} className="flex items-center gap-1.5 text-sm">
              <input
                type="radio"
                name={`${uid}-source`}
                value={s}
                checked={source === s}
                onChange={() => setSource(s)}
              />
              {BLOCK_SOURCE_LABEL[s]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="space-y-1.5">
        <Label htmlFor={`${uid}-reason`}>Motivo</Label>
        <Input
          id={`${uid}-reason`}
          maxLength={300}
          placeholder="Ej. arreglo del calefón"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          data-testid="block-reason"
        />
      </div>
      {error && (
        <p
          role="alert"
          data-testid="block-error"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm"
        >
          {error}
        </p>
      )}
      <Button
        type="submit"
        className="w-full"
        disabled={pending || !unit}
        data-testid="block-submit"
      >
        {pending ? "Bloqueando..." : "Bloquear unidad"}
      </Button>
    </form>
  );
}
