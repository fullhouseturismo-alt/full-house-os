// Aviso de datos de demostración (is_demo = true). La caja no miente: se ve siempre.
export function DemoBanner({ text }: { text?: string }) {
  return (
    <div
      role="note"
      className="border-b border-warning/40 bg-warning/15 px-4 py-2 text-center text-sm text-foreground"
    >
      {text ?? "Estás viendo datos de demostración. Nada de esto es real."}
    </div>
  );
}
