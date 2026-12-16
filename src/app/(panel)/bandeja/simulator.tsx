"use client";
// Simulador de mensajes entrantes: mientras el número sea simulado, permite probar la bandeja
// como si alguien escribiera por WhatsApp o Instagram (texto o audio, con o sin anuncio).
import { useActionState, useRef, useState } from "react";
import { FlaskConical } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { simulateInboundAction, type ActionState } from "./actions";
import { attempt } from "@/lib/load-error";

const initial: ActionState = { ok: false, message: null };
const field =
  "mt-1 h-9 w-full rounded-lg border border-input bg-transparent px-2 text-base md:text-sm";

export function Simulator({
  channels,
}: {
  channels: ("whatsapp" | "instagram")[];
}) {
  const [open, setOpen] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(async (prev: ActionState, data: FormData) => {
    const result = await attempt(() => simulateInboundAction(prev, data));
    const file = form.current?.querySelector<HTMLInputElement>('input[type="file"]');
    if (result.ok && file) file.value = "";
    return result;
  }, initial);
  const [channel, setChannel] = useState<"whatsapp" | "instagram">(channels.includes("whatsapp") ? "whatsapp" : (channels[0] ?? "whatsapp"));

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={
          <Button variant="outline" size="sm">
            <FlaskConical /> Simular mensaje
          </Button>
        }
      />
      <SheetContent
        side="right"
        className="w-full overflow-y-auto p-5 sm:max-w-md"
      >
        <SheetHeader className="p-0">
          <SheetTitle>Simular un mensaje entrante</SheetTitle>
          <SheetDescription>
            El número de este alojamiento está en modo simulado. Lo que mandes
            acá entra a la bandeja por el mismo camino que un WhatsApp real.
          </SheetDescription>
        </SheetHeader>
        <form
          ref={form}
          action={action}
          className="mt-4 space-y-3"
          data-testid="simulator-form"
        >
          {channels.length > 1 && (
            <label className="block text-sm font-medium">
              Canal
              <select
                name="channel"
                value={channel}
                onChange={(e) => setChannel(e.target.value as typeof channel)}
                className={field}
              >
                {channels.map((c) => (
                  <option key={c} value={c}>
                    {c === "whatsapp" ? "WhatsApp" : "Instagram"}
                  </option>
                ))}
              </select>
            </label>
          )}
          {channels.length === 1 && (
            <input type="hidden" name="channel" value={channel} />
          )}
          <label className="block text-sm font-medium">
            Nombre
            <input
              name="name"
              required
              maxLength={80}
              defaultValue="Martina Ríos"
              className={field}
            />
          </label>
          {channel === "whatsapp" && (
            <label className="block text-sm font-medium">
              Teléfono
              <input
                name="phone"
                required
                maxLength={40}
                defaultValue="351 15 555 0101"
                className={field}
              />
            </label>
          )}
          <label className="block text-sm font-medium">
            Mensaje
            <textarea
              name="text"
              rows={3}
              maxLength={2000}
              defaultValue="Hola! Tienen lugar para 2 adultos del 9 al 12 de enero?"
              className="mt-1 w-full rounded-lg border border-input bg-transparent px-2 py-1.5 text-base md:text-sm"
            />
          </label>
          {channel === "whatsapp" && (
            <>
              <label className="block text-sm font-medium">
                Audio (opcional, reemplaza al texto)
                <input
                  name="audio"
                  type="file"
                  accept="audio/*"
                  className="mt-1 block w-full text-sm"
                />
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input name="fromAd" type="checkbox" /> Viene de un anuncio de
                Meta (clic a WhatsApp)
              </label>
            </>
          )}
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Enviando..." : "Mandar a la bandeja"}
          </Button>
          {state.message && (
            <p
              role={state.ok ? "status" : "alert"}
              className={state.ok ? "text-sm" : "text-sm text-destructive"}
            >
              {state.message}
            </p>
          )}
        </form>
      </SheetContent>
    </Sheet>
  );
}
