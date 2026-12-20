// Páginas del huésped: sin login, sin buscadores y sin mandar el link (que es su llave) a otros sitios.
import type { Metadata } from "next";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function GuestLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto min-h-dvh w-full max-w-lg space-y-5 px-4 py-8">
      {children}
    </main>
  );
}
