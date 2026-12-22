// Piezas de Creativos: pestañas, etiqueta de estado y vista previa de la foto o el video.
import { Clapperboard, ImageIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  isStatus,
  PUBLICATION,
  STATUS,
  type PublicationStatus,
} from "@/domain/creatives/library";
import { cn } from "@/lib/utils";

export const CREATIVE_TABS = [
  { href: "/creativos", label: "Biblioteca" },
  { href: "/creativos/nuevo", label: "Pedir un brief" },
  { href: "/creativos/aprobar", label: "Para aprobar" },
];
export const ADS_TABS = [
  { href: "/pauta", label: "Números" },
  { href: "/pauta/reglas", label: "Reglas" },
];

export const StatusBadge = ({ status }: { status: string }) => (
  <Badge variant={status === "idea" ? "outline" : "secondary"}>
    {isStatus(status) ? STATUS[status] : status}
  </Badge>
);

export const PublicationBadge = ({ status }: { status: string }) => (
  <Badge
    variant={
      status === "failed"
        ? "destructive"
        : status === "active"
          ? "secondary"
          : "outline"
    }
    data-testid="estado-anuncio"
  >
    {PUBLICATION[status as PublicationStatus] ?? status}
  </Badge>
);

export function Preview({
  url,
  kind,
  alt,
  className,
  controls = false,
}: {
  url: string | null;
  kind: string;
  alt: string;
  className?: string;
  controls?: boolean;
}) {
  const box = cn(
    "flex aspect-[4/5] w-full items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground",
    className,
  );
  const Icon = kind === "video" ? Clapperboard : ImageIcon;
  if (!url)
    return (
      <div className={box}>
        <Icon className="size-8" aria-hidden />
        <span className="sr-only">Sin archivo</span>
      </div>
    );
  return (
    <div className={box}>
      {kind === "video" ? (
        <video
          src={`${url}#t=0.1`}
          controls={controls}
          muted={!controls}
          playsInline
          preload="metadata"
          aria-label={alt}
          className="size-full object-contain"
        />
      ) : (
        // El link vence en una hora: no sirve pasarlo por el optimizador de imágenes.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={alt} className="size-full object-contain" />
      )}
    </div>
  );
}
