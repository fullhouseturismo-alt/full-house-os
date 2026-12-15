"use client";
// Los números de documento no viajan con la pantalla: se piden con un clic y queda registrado.
import { useState, useTransition } from "react";
import { revealDocumentsAction } from "@/app/(panel)/recepcion/actions";
import { Button } from "@/components/ui/button";

export function RevealDocuments({
  people,
}: {
  people: { id: string; name: string }[];
}) {
  const [docs, setDocs] = useState<Record<string, string> | null>(null);
  const [pending, start] = useTransition();
  if (!docs)
    return (
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        data-testid="reveal-documents"
        onClick={() =>
          start(async () =>
            setDocs(await revealDocumentsAction(people.map((p) => p.id))),
          )
        }
      >
        Ver números de documento
      </Button>
    );
  return (
    <ul className="space-y-1 text-sm" data-testid="documents">
      {people.map((p) => (
        <li key={p.id}>
          {p.name}:{" "}
          <span className="font-medium tabular-nums">
            {docs[p.id] ?? "sin número cargado"}
          </span>
        </li>
      ))}
    </ul>
  );
}
