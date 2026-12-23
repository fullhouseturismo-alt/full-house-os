"use client";
import { ButtonLink } from "@/components/button-link";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { createProperty, type CreatePropertyState } from "../../actions";

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="text-sm text-destructive">{message}</p>;
}

export function NewPropertyForm({ isAgency }: { isAgency: boolean }) {
  const [state, action, pending] = useActionState<
    CreatePropertyState,
    FormData
  >(createProperty, {});

  return (
    <form action={action} className="mt-8 space-y-5">
      <div className="space-y-2">
        <Label htmlFor="name">Nombre del alojamiento</Label>
        <Input
          id="name"
          name="name"
          placeholder="Cabañas La Guarida"
          required
          className="h-10"
        />
        <FieldError message={state.fieldErrors?.name} />
      </div>

      {isAgency && (
        <div className="space-y-2">
          <Label htmlFor="clientName">
            Cliente (razón social o nombre del dueño)
          </Label>
          <Input
            id="clientName"
            name="clientName"
            placeholder="Si lo dejás vacío, usamos el nombre del alojamiento"
            className="h-10"
          />
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="type">Tipo</Label>
        <NativeSelect
          id="type"
          name="type"
          defaultValue="hotel"
          className="w-full"
        >
          <NativeSelectOption value="hotel">Hotel</NativeSelectOption>
          <NativeSelectOption value="cabins">Cabañas</NativeSelectOption>
          <NativeSelectOption value="apart_hotel">
            Apart hotel
          </NativeSelectOption>
          <NativeSelectOption value="boutique">Boutique</NativeSelectOption>
          <NativeSelectOption value="hostel">Hostel</NativeSelectOption>
          <NativeSelectOption value="other">Otro</NativeSelectOption>
        </NativeSelect>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="city">Ciudad</Label>
          <Input
            id="city"
            name="city"
            placeholder="Villa Gesell"
            className="h-10"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="province">Provincia</Label>
          <Input
            id="province"
            name="province"
            placeholder="Buenos Aires"
            className="h-10"
          />
        </div>
      </div>

      {isAgency && (
        <div className="space-y-2">
          <Label htmlFor="accessLevel">Qué ve Full House</Label>
          <NativeSelect
            id="accessLevel"
            name="accessLevel"
            defaultValue="full"
            className="w-full"
          >
            <NativeSelectOption value="full">
              Todo, como el dueño
            </NativeSelectOption>
            <NativeSelectOption value="commercial">
              Solo lo comercial (sin caja ni facturación)
            </NativeSelectOption>
          </NativeSelect>
          <p className="text-xs text-muted-foreground">
            Lo decide el dueño y lo puede cambiar después.
          </p>
        </div>
      )}

      {isAgency && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="isTest" className="mt-0.5 size-5" />
          <span>
            Es para practicar
            <span className="block text-xs text-muted-foreground">
              Permite pagos de prueba y nada sale a huéspedes reales. No lo
              marques en un hotel de verdad.
            </span>
          </span>
        </label>
      )}

      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}

      <div className="flex gap-3">
        <Button type="submit" disabled={pending} className="h-10">
          {pending ? "Creando..." : "Crear alojamiento"}
        </Button>
        <ButtonLink variant="ghost" className="h-10" href="/alojamientos">
          Cancelar
        </ButtonLink>
      </div>
    </form>
  );
}
