// Información útil del alojamiento. El wifi va aparte: solo se muestra dentro de una estadía.
import { Section } from "@/components/desk/parts";
import type { ConciergeSettings, Place } from "@/domain/concierge/settings";
import type { ReceptionSettings } from "@/domain/pms/reception-settings";

const LINK = "text-sm font-medium underline underline-offset-2";

export function GuestWifi({ concierge: c }: { concierge: ConciergeSettings }) {
  if (!c.wifi_name) return null;
  return (
    <Section title="Wifi" testId="info-wifi">
      <dl className="space-y-1 text-sm">
        <Row label="Red" value={c.wifi_name} />
        {c.wifi_password && <Row label="Clave" value={c.wifi_password} />}
      </dl>
    </Section>
  );
}

export function GuestInfo({
  concierge: c,
  reception: r,
  whatsapp,
  kids,
}: {
  concierge: ConciergeSettings;
  reception: ReceptionSettings;
  whatsapp: string;
  /** Viajan con chicos: se muestran aparte las actividades para ellos. */
  kids: boolean;
}) {
  const forKids = kids ? c.places.filter((p) => p.kids) : [];
  const places = c.places.filter((p) => !forKids.includes(p));
  return (
    <>
      <Section title="Horarios" testId="info-hours">
        <dl className="space-y-1 text-sm">
          <Row label="Entrada" value={`desde las ${r.check_in_time}`} />
          <Row label="Salida" value={`hasta las ${r.check_out_time}`} />
        </dl>
        {c.hours && (
          <p className="mt-2 text-sm whitespace-pre-line">{c.hours}</p>
        )}
      </Section>
      {(c.directions || c.map_url || whatsapp) && (
        <Section
          title={c.directions || c.map_url ? "Cómo llegar" : "Contacto"}
          testId="info-directions"
        >
          {c.directions && (
            <p className="text-sm whitespace-pre-line">{c.directions}</p>
          )}
          <p className="mt-2 flex flex-wrap gap-4">
            {c.map_url && (
              <a
                href={c.map_url}
                target="_blank"
                rel="noreferrer"
                className={LINK}
              >
                Abrir el mapa
              </a>
            )}
            {whatsapp && (
              <a
                href={`https://wa.me/${whatsapp.replace(/\D/g, "")}`}
                target="_blank"
                rel="noreferrer"
                className={LINK}
              >
                WhatsApp del alojamiento
              </a>
            )}
          </p>
        </Section>
      )}
      {forKids.length > 0 && (
        <Section title="Para los chicos" testId="info-kids">
          <Places items={forKids} />
        </Section>
      )}
      {places.length > 0 && (
        <Section title="Recomendados de la zona" testId="info-places">
          <Places items={places} />
        </Section>
      )}
      {r.house_rules && (
        <details className="rounded-xl border border-border bg-card p-4">
          <summary className="cursor-pointer font-heading text-lg font-semibold">
            Normas de la casa
          </summary>
          <p className="mt-3 text-sm whitespace-pre-line">{r.house_rules}</p>
        </details>
      )}
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium break-all">{value}</dd>
    </div>
  );
}

function Places({ items }: { items: Place[] }) {
  return (
    <ul className="space-y-3">
      {items.map((p) => (
        <li key={p.name} className="text-sm">
          <p className="font-medium">{p.name}</p>
          {p.note && <p className="text-muted-foreground">{p.note}</p>}
          {p.url && (
            <a href={p.url} target="_blank" rel="noreferrer" className={LINK}>
              Ver más
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
