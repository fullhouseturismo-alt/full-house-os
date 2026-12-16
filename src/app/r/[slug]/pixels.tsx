"use client";
// Píxeles del hotel en la web de reservas: Meta, TikTok y GA4. Cada uno se carga solo si el hotel puso
// su ID. Los eventos de Meta y TikTok llevan el mismo id que sale del servidor, así cuentan uno solo.
// GA4 acá anota solo la visita: no une repetidos de navegador y servidor, por eso las conversiones
// de GA4 salen únicamente del servidor.
import { useEffect } from "react";
import { MAPPING } from "@/domain/conversions/mapping";

export type PixelEvent = {
  event: "booking_started" | "deposit_paid";
  id: string;
  value: number;
  currency: string;
};

type Queue = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[];
  push?: unknown;
  loaded?: boolean;
  version?: string;
};
type Ttq = unknown[] & {
  track: (name: string, data: object, opts: object) => void;
  page: () => void;
  _i?: Record<string, unknown>;
  _t?: Record<string, number>;
  _o?: Record<string, unknown>;
};
declare global {
  interface Window {
    fbq?: Queue;
    _fbq?: Queue;
    ttq?: Ttq;
    TiktokAnalyticsObject?: string;
    dataLayer?: unknown[];
  }
}

function load(src: string) {
  const s = document.createElement("script");
  s.async = true;
  s.src = src;
  document.head.appendChild(s);
}

function meta(id: string) {
  if (window.fbq) return window.fbq;
  const q: Queue = Object.assign(
    (...args: unknown[]) => {
      if (q.callMethod) q.callMethod(...args);
      else q.queue.push(args);
    },
    { queue: [] as unknown[], loaded: true, version: "2.0" },
  );
  q.push = q;
  window.fbq = q;
  window._fbq ??= q;
  load("https://connect.facebook.net/en_US/fbevents.js");
  q("init", id);
  q("track", "PageView");
  return q;
}

function tiktok(code: string) {
  if (window.ttq) return window.ttq;
  // La cola que pide TikTok: guarda cada llamada hasta que carga su script.
  const q = [] as unknown as Ttq;
  const later =
    (name: string) =>
    (...args: unknown[]) =>
      void q.push([name, ...args]);
  q.track = later("track");
  q.page = later("page");
  const src = "https://analytics.tiktok.com/i18n/pixel/events.js";
  q._i = { [code]: Object.assign([], { _u: src }) };
  q._t = { [code]: Date.now() };
  q._o = { [code]: {} };
  window.TiktokAnalyticsObject = "ttq";
  window.ttq = q;
  load(`${src}?sdkid=${code}&lib=ttq`);
  q.page();
  return q;
}

function ga4(id: string) {
  if (window.dataLayer) return;
  window.dataLayer = [];
  // gtag exige el objeto `arguments`, no una lista común.
  function gtag(..._args: unknown[]) {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  }
  gtag("js", new Date());
  gtag("config", id);
  load(`https://www.googletagmanager.com/gtag/js?id=${id}`);
}

export function Pixels({
  meta: metaId,
  tiktok: tiktokCode,
  ga4: ga4Id,
  event,
}: {
  meta: string;
  tiktok: string;
  ga4: string;
  event?: PixelEvent;
}) {
  useEffect(() => {
    if (metaId) meta(metaId);
    if (tiktokCode) tiktok(tiktokCode);
    if (ga4Id) ga4(ga4Id);
  }, [metaId, tiktokCode, ga4Id]);

  const { event: name, id, value, currency } = event ?? {};
  useEffect(() => {
    if (!name || !id) return;
    const data = { value, currency };
    if (metaId) meta(metaId)("track", MAPPING[name].metaWeb, data, { eventID: id });
    if (tiktokCode)
      tiktok(tiktokCode).track(MAPPING[name].tiktok, data, { event_id: id });
  }, [metaId, tiktokCode, name, id, value, currency]);
  return null;
}
