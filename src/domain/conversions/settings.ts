// Cuentas de cada plataforma por alojamiento. Los ids públicos (píxel, medición) viven en la
// configuración de la web de reservas porque el navegador los necesita; los demás, en `integrations`.
// Las claves van a Vault: de acá solo se sabe si están cargadas.
import { z } from "zod";

const digits = (min: number, max: number) =>
  z
    .string()
    .regex(new RegExp(`^\\d{${min},${max}}$`))
    .or(z.literal(""))
    .catch("")
    .default("");

export const MetaIds = z.object({
  test_event_code: z
    .string()
    .regex(/^[A-Za-z0-9]{3,30}$/)
    .or(z.literal(""))
    .catch("")
    .default(""),
  messaging_dataset_id: digits(5, 20),
});

export const GoogleIds = z.object({
  customer_id: digits(10, 10),
  lead_action_id: digits(3, 20),
  deposit_action_id: digits(3, 20),
});

/** Cuenta administradora, guardada en la organización de Full House. */
export const GoogleManagerIds = z.object({
  login_customer_id: digits(10, 10),
});
