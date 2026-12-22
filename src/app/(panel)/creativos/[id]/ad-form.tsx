"use client";
// Armar el anuncio: conjunto, texto (uno de los cinco o propio) y mensaje de WhatsApp. Sube en pausa.
import { useState } from "react";
import { ActionForm } from "@/components/desk/action-form";
import { Field } from "@/components/desk/parts";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { createAdAction } from "../actions";

const AREA =
  "w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30";

export function AdForm({
  propertyId,
  creativeId,
  sets,
  copies,
  waMessage,
}: {
  propertyId: string;
  creativeId: string;
  sets: { id: string; name: string; campaign: string }[];
  copies: { label: string; headline: string; body: string }[];
  waMessage: string;
}) {
  const [headline, setHeadline] = useState(copies[0]?.headline ?? "");
  const [body, setBody] = useState(copies[0]?.body ?? "");
  return (
    <ActionForm
      action={createAdAction}
      submit="Subir en pausa"
      hidden={{ propertyId, creativeId }}
      testId="armar-anuncio"
      className="space-y-4"
      keep
    >
      <Field
        label="Conjunto de anuncios"
        htmlFor="adSetId"
        hint="El conjunto define a quién se le muestra y con cuánta plata."
      >
        <NativeSelect
          id="adSetId"
          name="adSetId"
          className="w-full"
          defaultValue=""
        >
          <option value="">Elegí uno</option>
          {sets.map((s) => (
            <option key={s.id} value={s.id}>
              {s.campaign} → {s.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {copies.length > 0 && (
        <Field
          label="Texto de base"
          htmlFor="copy"
          hint="Después lo podés retocar acá abajo."
        >
          <NativeSelect
            id="copy"
            className="w-full"
            onChange={(e) => {
              const c = copies[Number(e.target.value)];
              if (!c) return;
              setHeadline(c.headline);
              setBody(c.body);
            }}
          >
            {copies.map((c, i) => (
              <option key={c.label} value={i}>
                {c.label}: {c.headline}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}
      <Field label="Título" htmlFor="headline">
        <Input
          id="headline"
          name="headline"
          maxLength={60}
          value={headline}
          onChange={(e) => setHeadline(e.target.value)}
        />
      </Field>
      <Field
        label="Texto del anuncio"
        htmlFor="body"
        hint="La primera línea le habla a quien querés que venga."
      >
        <textarea
          id="body"
          name="body"
          rows={7}
          maxLength={1500}
          className={AREA}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
      </Field>
      <Field
        label="Mensaje de WhatsApp"
        htmlFor="waMessage"
        hint="Lo que la persona ya encuentra escrito. Le sumamos un código para saber de qué anuncio vino; en la Bandeja no se ve."
      >
        <textarea
          id="waMessage"
          name="waMessage"
          rows={3}
          maxLength={280}
          className={AREA}
          defaultValue={waMessage}
        />
      </Field>
    </ActionForm>
  );
}
