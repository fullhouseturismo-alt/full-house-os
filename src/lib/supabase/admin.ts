// Cliente con la clave secreta dentro de Next.js: saltea RLS. Solo para webhooks y el alta
// inicial del login, siempre filtrando por org_id explícito. Nunca llega al navegador.
import "server-only";
import { createServiceClient } from "./service";

export const createAdminClient = createServiceClient;
