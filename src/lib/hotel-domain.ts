/** Dominio propio de un hotel: cualquiera que no sea el de la app, Vercel o la compu local. */
export function hotelDomain(host: string): string | null {
  const name = host.split(":")[0]!.toLowerCase();
  const app = process.env.APP_URL ? new URL(process.env.APP_URL).hostname : "";
  if (
    name === app ||
    name === "localhost" ||
    name.endsWith(".localhost") ||
    name.endsWith(".vercel.app") ||
    !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(name)
  )
    return null;
  return name;
}
