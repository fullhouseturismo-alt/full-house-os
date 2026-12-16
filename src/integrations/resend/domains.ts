// Dominio de email de cada hotel en Resend: lo da de alta, trae los registros que hay que pegar en el
// DNS y controla cómo quedaron. DMARC no lo maneja Resend: se mira directo en el DNS. Sin
// RESEND_MODE=live devuelve registros de ejemplo y nunca da un dominio por verificado.
import { resolveTxt } from "node:dns/promises";
import { z } from "zod";
import { isResendLive } from "./index";

export const DnsRecord = z.object({
  /** DKIM, SPF, DMARC. */
  record: z.string(),
  name: z.string(),
  type: z.string(),
  value: z.string(),
  priority: z.number().nullish(),
  ok: z.boolean(),
});
export type DnsRecord = z.infer<typeof DnsRecord>;

export type DomainState = {
  resendId: string;
  status: "pending" | "verified" | "failed";
  records: DnsRecord[];
  spf: boolean;
  dkim: boolean;
  dmarc: boolean;
  simulated: boolean;
};

const Remote = z.object({
  id: z.string(),
  status: z.string(),
  records: z
    .array(
      z.object({
        record: z.string(),
        name: z.string(),
        type: z.string(),
        value: z.string(),
        status: z.string().default(""),
        priority: z.number().nullish(),
      }),
    )
    .default([]),
});

async function api(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<unknown> {
  const res = await fetch(`https://api.resend.com${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as { message?: string };
  if (!res.ok)
    throw new Error(json.message ?? `Resend respondió ${res.status}`);
  return json;
}

/** Hay una política DMARC en el dominio o en el principal (mail.hotel.com hereda de hotel.com). */
export async function hasDmarc(
  domain: string,
  lookup: (name: string) => Promise<string[][]> = resolveTxt,
): Promise<boolean> {
  const parts = domain.split(".");
  for (let i = 0; i <= parts.length - 2; i++) {
    try {
      const txt = await lookup(`_dmarc.${parts.slice(i).join(".")}`);
      if (txt.some((t) => /^v=DMARC1\s*;/i.test(t.join("")))) return true;
    } catch {
      // Sin registro en ese nivel: se mira el de arriba.
    }
  }
  return false;
}

const dmarcRecord = (domain: string, ok: boolean): DnsRecord => ({
  record: "DMARC",
  name: `_dmarc.${domain}`,
  type: "TXT",
  value: "v=DMARC1; p=none;",
  ok,
});

async function toState(domain: string, raw: unknown): Promise<DomainState> {
  const r = Remote.parse(raw);
  const records: DnsRecord[] = r.records
    .filter((x) => x.record === "DKIM" || x.record === "SPF")
    .map((x) => ({
      record: x.record,
      name: x.name,
      type: x.type,
      value: x.value.replace(/^"|"$/g, ""),
      priority: x.priority ?? null,
      ok: x.status === "verified",
    }));
  const all = (kind: string) => {
    const list = records.filter((x) => x.record === kind);
    return list.length > 0 && list.every((x) => x.ok);
  };
  const dmarc = await hasDmarc(domain);
  return {
    resendId: r.id,
    status:
      r.status === "verified"
        ? "verified"
        : /fail/.test(r.status)
          ? "failed"
          : "pending",
    records: [...records, dmarcRecord(domain, dmarc)],
    spf: all("SPF"),
    dkim: all("DKIM"),
    dmarc,
    simulated: false,
  };
}

function example(domain: string): DomainState {
  const sub = domain.split(".").slice(0, -2).join(".");
  const at = (name: string) => (sub ? `${name}.${sub}` : name);
  return {
    resendId: `simulado-${domain}`,
    status: "pending",
    records: [
      {
        record: "DKIM",
        name: at("resend._domainkey"),
        type: "TXT",
        value: "p=EJEMPLO",
        ok: false,
      },
      {
        record: "SPF",
        name: at("send"),
        type: "MX",
        value: "feedback-smtp.ejemplo.amazonses.com",
        priority: 10,
        ok: false,
      },
      {
        record: "SPF",
        name: at("send"),
        type: "TXT",
        value: "v=spf1 include:amazonses.com ~all",
        ok: false,
      },
      dmarcRecord(domain, false),
    ],
    spf: false,
    dkim: false,
    dmarc: false,
    simulated: true,
  };
}

/** Da de alta el dominio. Los clics los cuenta nuestro propio link; Resend mide solo las aperturas. */
export async function createDomain(
  domain: string,
  simulate = false,
): Promise<DomainState> {
  if (simulate || !isResendLive()) return example(domain);
  return toState(
    domain,
    await api("POST", "/domains", {
      name: domain,
      open_tracking: true,
      click_tracking: false,
    }),
  );
}

/** Pide que se vuelva a mirar el DNS y devuelve cómo está ahora. */
export async function checkDomain(
  domain: string,
  resendId: string,
  simulate = false,
): Promise<DomainState> {
  if (simulate || !isResendLive() || resendId.startsWith("simulado-"))
    return example(domain);
  const path = `/domains/${encodeURIComponent(resendId)}`;
  const before = Remote.parse(await api("GET", path));
  if (before.status === "verified") return toState(domain, before);
  await api("POST", `${path}/verify`);
  return toState(domain, await api("GET", path));
}
