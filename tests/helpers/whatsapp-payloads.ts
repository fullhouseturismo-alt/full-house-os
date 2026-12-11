// Cuerpos de webhook de WhatsApp con la forma que manda Meta (grabados de la documentación).
type Referral = {
  source_id?: string;
  source_type?: string;
  headline?: string;
  ctwa_clid?: string;
};

function envelope(pid: string, value: Record<string, unknown>) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "WABA_ID",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: {
                display_phone_number: "5493546550000",
                phone_number_id: pid,
              },
              ...value,
            } as { messages?: unknown[]; statuses?: unknown[] } & Record<
              string,
              unknown
            >,
          },
        ],
      },
    ],
  };
}

const ts = (d = new Date()) => String(Math.floor(d.getTime() / 1000));

export function textPayload(o: {
  pid: string;
  wamid: string;
  from: string;
  text: string;
  name?: string;
  referral?: Referral;
  at?: Date;
}) {
  return envelope(o.pid, {
    contacts: [{ profile: { name: o.name ?? "Huésped" }, wa_id: o.from }],
    messages: [
      {
        from: o.from,
        id: o.wamid,
        timestamp: ts(o.at),
        type: "text",
        text: { body: o.text },
        ...(o.referral
          ? {
              referral: {
                source_type: "ad",
                source_url: "https://fb.me/x",
                ...o.referral,
              },
            }
          : {}),
      },
    ],
  });
}

export function audioPayload(o: {
  pid: string;
  wamid: string;
  from: string;
  mediaId: string;
  name?: string;
}) {
  return envelope(o.pid, {
    contacts: [{ profile: { name: o.name ?? "Huésped" }, wa_id: o.from }],
    messages: [
      {
        from: o.from,
        id: o.wamid,
        timestamp: ts(),
        type: "audio",
        audio: {
          id: o.mediaId,
          mime_type: "audio/ogg; codecs=opus",
          voice: true,
        },
      },
    ],
  });
}

export function statusPayload(o: {
  pid: string;
  wamid: string;
  status: string;
  errorCode?: number;
}) {
  return envelope(o.pid, {
    statuses: [
      {
        id: o.wamid,
        status: o.status,
        timestamp: ts(),
        recipient_id: "5493511234567",
        ...(o.errorCode
          ? { errors: [{ code: o.errorCode, title: "Error de prueba" }] }
          : {}),
        pricing: { billable: true, pricing_model: "PMP", category: "service" },
      },
    ],
  });
}
