import type { Metadata } from "next";
import { Logo } from "@/components/brand/logo";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar" };

export default function LoginPage() {
  return (
    <main className="dark flex min-h-dvh flex-1 flex-col bg-background text-foreground">
      <div className="flex flex-1 flex-col justify-center px-6 py-12">
        <div className="mx-auto w-full max-w-sm">
          <Logo className="text-3xl text-white" />
          <h1 className="mt-10 text-3xl font-semibold">Entrá con tu email</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Te mandamos un link para entrar. No hace falta contraseña.
          </p>
          <LoginForm />
        </div>
      </div>
      <p className="px-6 pb-6 text-center text-xs text-muted-foreground">
        Full House · Revenue para alojamientos turísticos
      </p>
    </main>
  );
}
