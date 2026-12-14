// Disponibilidad propia de los próximos días por tipo de unidad, en grilla de 7 columnas para que
// entre en el celular sin scroll horizontal. Si hay dato de lo que informó el channel manager, se
// marca la diferencia.
import { cn } from "@/lib/utils";

export type AvailabilityCell = {
  date: string;
  weekday: string;
  day: string;
  own: number;
  reported: number | null;
};

export type AvailabilityRow = {
  typeId: string;
  typeName: string;
  cells: AvailabilityCell[];
};

export function AvailabilityGrid({ rows }: { rows: AvailabilityRow[] }) {
  return (
    <div className="space-y-4">
      {rows.map((r) => (
        <div
          key={r.typeId}
          className="min-w-0"
          data-testid={`availability-${r.typeId}`}
        >
          <p className="text-sm font-medium break-words">{r.typeName}</p>
          <ul className="mt-1.5 grid grid-cols-7 gap-1">
            {r.cells.map((c) => {
              const diff = c.reported !== null && c.reported !== c.own;
              return (
                <li
                  key={c.date}
                  className={cn(
                    "flex flex-col items-center rounded-md border px-0.5 py-1 text-center",
                    diff
                      ? "border-destructive bg-destructive/10"
                      : "border-border",
                    c.own === 0 && !diff && "bg-muted",
                  )}
                  title={
                    diff
                      ? `${c.date}: acá ${c.own} libres, en el canal ${c.reported}`
                      : `${c.date}: ${c.own} libres`
                  }
                >
                  <span className="text-[10px] leading-tight text-muted-foreground">
                    {c.weekday} {c.day}
                  </span>
                  <span className="text-sm font-semibold tabular-nums">
                    {c.own}
                  </span>
                  {c.reported !== null && (
                    <span
                      className={cn(
                        "text-[10px] tabular-nums",
                        diff ? "text-destructive" : "text-muted-foreground",
                      )}
                    >
                      {diff ? `canal ${c.reported}` : "igual"}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
