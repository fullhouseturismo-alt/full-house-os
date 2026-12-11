"use client";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createOtpClient } from "@/lib/supabase/client";

const emailSchema = z.email();

type Estado =
  | { tipo: "inicial" }
  | { tipo: "enviando" }
  | { tipo: "enviado"; email: string }
  | { tipo: "error"; mensaje: string };

function mensajeDeError(status: number | undefined): string {
  if (status === 429) {
    return "Pediste varios links seguidos. Esperá unos minutos y probá de nuevo.";
  }
  return "No pudimos mandar el link. Revisá el email y probá de nuevo.";
}

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [estado, setEstado] = useState<Estado>({ tipo: "inicial" });

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const parsed = emailSchema.safeParse(email.trim().toLowerCase());
    if (!parsed.success) {
      setEstado({ tipo: "error", mensaje: "Ese email no parece válido." });
      return;
    }
    setEstado({ tipo: "enviando" });
    const supabase = createOtpClient();
    const { error } = await supabase.auth.signInWithOtp({
      email: parsed.data,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) {
      setEstado({ tipo: "error", mensaje: mensajeDeError(error.status) });
      return;
    }
    setEstado({ tipo: "enviado", email: parsed.data });
  }

  if (estado.tipo === "enviado") {
    return (
      <div className="mt-8 rounded-lg border border-border p-4" role="status">
        <p className="font-medium">Revisá tu email</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Te mandamos un link a <strong>{estado.email}</strong>. Abrilo desde
          este dispositivo o desde el celular. Si no llega en un par de minutos,
          mirá en spam.
        </p>
        <Button
          variant="link"
          className="mt-2 px-0"
          onClick={() => setEstado({ tipo: "inicial" })}
        >
          Usar otro email
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={enviar} className="mt-8 space-y-4" noValidate>
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="vos@tuhotel.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="h-11"
          required
        />
      </div>
      {estado.tipo === "error" && (
        <p className="text-sm text-destructive" role="alert">
          {estado.mensaje}
        </p>
      )}
      <Button
        type="submit"
        className="h-11 w-full text-base"
        disabled={estado.tipo === "enviando"}
      >
        {estado.tipo === "enviando" ? "Mandando..." : "Mandame el link"}
      </Button>
    </form>
  );
}
