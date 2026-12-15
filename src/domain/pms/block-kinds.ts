// Tipos de bloqueo que se cargan a mano desde el calendario (los de iCal y Pxsol llegan solos).
export const BLOCK_SOURCES = ["maintenance", "owner_use", "manual"] as const;
export type BlockSource = (typeof BLOCK_SOURCES)[number];

export const BLOCK_SOURCE_LABEL: Record<string, string> = {
  maintenance: "Mantenimiento",
  owner_use: "Uso propio",
  manual: "Bloqueo manual",
  ical: "Calendario externo",
  pxsol: "Pxsol",
  channel_buffer: "Reservado para venta directa",
  web_hold: "Pagando en la web",
};
