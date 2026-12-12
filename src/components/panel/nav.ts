// Módulos del panel (docs/PRD.md). Los que todavía no existen se muestran deshabilitados.
import {
  BarChart3,
  BedDouble,
  Bell,
  CalendarDays,
  CircleDollarSign,
  ConciergeBell,
  Building2,
  Globe,
  HandCoins,
  Home,
  Inbox,
  KanbanSquare,
  Mail,
  Megaphone,
  MessageSquareText,
  Plug,
  Receipt,
  Route,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  Tags,
  Users,
  Wallet,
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
      { label: "Canales", href: "/canales", icon: Route, day: 8 },
      { label: "Recepción", href: "/recepcion", icon: ConciergeBell, day: 9 },
      { label: "Caja y facturación", href: "/caja", icon: Receipt, day: 9 },
      {
        label: "Limpieza y mantenimiento",
        href: "/operaciones",
        icon: Wrench,
        day: 9,
      },
      { label: "Reservas web", href: "/motor-reservas", icon: Globe, day: 10 },
    ],
  },
  {
    label: "Marketing",
    items: [
      { label: "Pauta", href: "/pauta", icon: Megaphone, day: 12 },
      { label: "Conversiones", href: "/conversiones", icon: Send, day: 11 },
      { label: "Email", href: "/email", icon: Mail, day: 13 },
      { label: "Contacto y viaje", href: "/contacto", icon: Bell, day: 14 },
      {
        label: "Conserje y ofertas",
        href: "/conserje",
        icon: Sparkles,
        day: 15,
      },
      { label: "Satisfacción", href: "/satisfaccion", icon: Star, day: 16 },
    ],
  },
  {
    label: "Números",
    items: [
      {
        label: "Revenue y finanzas",
        href: "/revenue",
        icon: CircleDollarSign,
        day: 17,
      },
      { label: "Informes", href: "/informes", icon: BarChart3, day: 17 },
    ],
  },
  {
    label: "Configuración",
    items: [
      { label: "Alojamientos", href: "/alojamientos", icon: Building2 },
      { label: "Integraciones", href: "/integraciones", icon: Plug, day: 4 },
      { label: "Equipo", href: "/equipo", icon: Wallet, day: 19 },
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
