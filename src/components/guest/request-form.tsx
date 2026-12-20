"use client";
// Pedidos del conserje: se elige qué, se aclara si hace falta y se manda. Cada intento lleva su
// clave: si se corta la conexión y se reintenta, el pedido no se duplica.
import { useState } from "react";
import { ActionForm, type ActionResult } from "@/components/desk/action-form";
import { cn } from "@/lib/utils";

export function RequestForm({
  token,
  options,
  action,
}: {
  token: string;
  options: { key: string; label: string; detail: boolean }[];
  action: (fd: FormData) => Promise<ActionResult>;
}) {
  const [key, setKey] = useState("");
  const chosen = options.find((o) => o.key === key);
  return (
    <ActionForm
      action={async (fd) => {
        const r = await action(fd);
        if (r.ok) setKey("");
        return r;
      }}
      submit="Pedir"
      size="lg"
      hidden={{ token }}
      testId="guest-request"
    >
      <fieldset>
        <legend className="sr-only">Qué necesitás</legend>
        <div className="grid grid-cols-2 gap-2">
          {options.map((o) => (
            <label
              key={o.key}
              className={cn(
                "flex min-h-14 cursor-pointer items-center justify-center rounded-lg border px-3 py-2 text-center text-sm has-focus-visible:ring-2 has-focus-visible:ring-ring",
                key === o.key
                  ? "border-primary bg-primary/10 font-medium"
                  : "border-border",
              )}
            >
              <input
                type="radio"
                name="key"
                value={o.key}
                checked={key === o.key}
                onChange={() => setKey(o.key)}
                required
                className="sr-only"
              />
              {o.label}
            </label>
          ))}
        </div>
      </fieldset>
      {chosen && (
        <div className="space-y-1.5">
          <label htmlFor="req-details" className="text-sm font-medium">
            {chosen.detail
              ? "Contanos qué pasa o qué necesitás"
              : "Alguna aclaración (opcional)"}
          </label>
          <textarea
            id="req-details"
            name="details"
            rows={2}
            maxLength={500}
            required={chosen.detail}
            className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-base"
          />
        </div>
      )}
    </ActionForm>
  );
}
