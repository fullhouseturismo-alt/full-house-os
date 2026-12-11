"use client";
import { useTransition } from "react";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { selectProperty } from "@/app/(panel)/actions";

export function PropertySwitcher({
  properties,
  currentId,
}: {
  properties: { id: string; name: string }[];
  currentId: string | null;
}) {
  const [pending, startTransition] = useTransition();
  if (properties.length === 0) {
    return (
      <span className="text-sm text-muted-foreground">Sin alojamientos</span>
    );
  }
  return (
    <NativeSelect
      aria-label="Alojamiento"
      value={currentId ?? undefined}
      disabled={pending}
      className="w-full max-w-64"
      onChange={(e) => {
        const id = e.target.value;
        startTransition(() => selectProperty(id));
      }}
    >
      {properties.map((p) => (
        <NativeSelectOption key={p.id} value={p.id}>
          {p.name}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}
