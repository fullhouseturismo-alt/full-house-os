// Módulos del panel (docs/PRD.md). Los que todavía no existen se muestran deshabilitados.
import {
  BarChart3,
  BedDouble,
  Bell,
  CalendarDays,
  CircleDollarSign,
  Clapperboard,
  ConciergeBell,
  Building2,
  Globe,
  HandCoins,
  Home,
  Inbox,
  KanbanSquare,
  ListChecks,
  Mail,
  Megaphone,
  MessageCircleQuestion,
  MessageSquareText,
  Plug,
  Receipt,
  Route,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  Tags,
  TriangleAlert,
  UserPlus,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Día del plan en que se construye. Sin día = ya disponible. */
  day?: number;
  agencyOnly?: boolean;
};

export type NavGroup = { label: string; items: NavItem[] };

export const NAV: NavGroup[] = [
  {
    label: "General",
    items: [{ label: "Inicio", href: "/", icon: Home }],
  },
  {
    label: "Ventas",
    items: [
      { label: "Bandeja", href: "/bandeja", icon: Inbox },
      { label: "Pipeline", href: "/pipeline", icon: KanbanSquare },
      {
        label: "Plata en la mesa",
        href: "/plata-en-la-mesa",
        icon: HandCoins,
      },
      { label: "Huéspedes", href: "/huespedes", icon: Users },
      {
        label: "Asistente",
        href: "/asistente",
        icon: MessageSquareText,
      },
    ],
  },
  {
    label: "Hotel",
    items: [
      { label: "Calendario", href: "/calendario", icon: CalendarDays },
      { label: "Reservas", href: "/reservas", icon: BedDouble },
      { label: "Tarifas", href: "/tarifas", icon: Tags },
      { label: "Canales", href: "/canales", icon: Route },
      { label: "Recepción", href: "/recepcion", icon: ConciergeBell },
      { label: "Caja y facturación", href: "/caja", icon: Receipt },
      {
        label: "Limpieza y mantenimiento",
        href: "/operaciones",
        icon: Wrench,
      },
      { label: "Reservas web", href: "/motor-reservas", icon: Globe },
    ],
  },
  {
    label: "Marketing",
    items: [
      { label: "Pauta", href: "/pauta", icon: Megaphone },
      { label: "Creativos", href: "/creativos", icon: Clapperboard },
      { label: "Conversiones", href: "/conversiones", icon: Send },
      { label: "Email", href: "/email", icon: Mail },
      { label: "Contacto y viaje", href: "/contacto", icon: Bell },
      {
        label: "Conserje y ofertas",
        href: "/conserje",
        icon: Sparkles,
      },
      { label: "Satisfacción", href: "/satisfaccion", icon: Star },
    ],
  },
  {
    label: "Números",
    items: [
      {
        label: "Revenue y finanzas",
        href: "/revenue",
        icon: CircleDollarSign,
      },
      { label: "Copiloto", href: "/copiloto", icon: MessageCircleQuestion },
      { label: "Informes", href: "/informes", icon: BarChart3 },
      { label: "Avisos", href: "/avisos", icon: TriangleAlert },
    ],
  },
  {
    label: "Configuración",
    items: [
      {
        label: "Puesta en marcha",
        href: "/alojamientos/puesta-en-marcha",
        icon: ListChecks,
      },
      { label: "Alojamientos", href: "/alojamientos", icon: Building2 },
      { label: "Integraciones", href: "/integraciones", icon: Plug },
      { label: "Equipo", href: "/equipo", icon: UserPlus },
    ],
  },
  {
    label: "Full House",
    items: [
      {
        label: "Consola",
        href: "/consola",
        icon: ShieldCheck,
        agencyOnly: true,
      },
    ],
  },
];
