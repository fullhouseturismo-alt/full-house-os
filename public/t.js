/* Full House OS: rastreo para la web del hotel. Sin dependencias.
   Uso: <script src="https://APP/t.js" data-property="slug-del-alojamiento" async></script>
   Con data-chat="1" suma el chat web (/chat.js).
   Expone window.FHOS.track(nombre, datos) y window.FHOS.identify({name, phone, email, marketing_email}). */
(function () {
  var s = document.currentScript;
  if (!s || window.FHOS) return;
  var P = s.getAttribute("data-property");
  var API = new URL(s.src).origin + "/api/track";
  var AGE = 90 * 86400;
  var KEYS = [
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_content",
    "utm_term",
    "fbclid",
    "gclid",
    "gbraid",
    "wbraid",
    "ttclid",
  ];

  function gc(n) {
    var m = document.cookie.match("(?:^|; )" + n + "=([^;]*)");
    return m ? decodeURIComponent(m[1]) : null;
  }
  function sc(n, v) {
    document.cookie =
      n +
      "=" +
      encodeURIComponent(v) +
      "; path=/; max-age=" +
      AGE +
      "; SameSite=Lax" +
      (location.protocol === "https:" ? "; Secure" : "");
  }
  function rnd(n) {
    var a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789",
      b = new Uint8Array(n),
      o = "";
    crypto.getRandomValues(b);
    for (var i = 0; i < n; i++) o += a[b[i] % a.length];
    return o;
  }
  function uid() {
    return crypto.randomUUID
      ? crypto.randomUUID()
      : rnd(8) + "-" + rnd(4) + "-" + rnd(4) + "-" + rnd(12);
  }

  var q = new URLSearchParams(location.search);
  // Si viene desde la web del hotel hacia la de reservas, sigue siendo la misma visita.
  var from = q.get("fhos_aid") || "";
  var aid = (/^[A-Za-z0-9-]{8,64}$/.test(from) && from) || gc("fhos_aid") || uid();
  sc("fhos_aid", aid);
  var rc = gc("fhos_rc") || rnd(6);
  sc("fhos_rc", rc);

  // Origen: si la visita trae UTM o ID de clic, reemplaza al anterior (último toque).
  var at = {};
  try {
    at = JSON.parse(gc("fhos_attr") || "{}");
  } catch {
    at = {};
  }
  if (
    KEYS.some(function (k) {
      return q.get(k);
    })
  ) {
    var prev = at;
    at = {};
    KEYS.forEach(function (k) {
      if (q.get(k)) at[k] = q.get(k).slice(0, 500);
    });
    at.fbc = at.fbclid ? (prev.fbclid === at.fbclid && prev.fbc ? prev.fbc : "fb.1." + Date.now() + "." + at.fbclid) : undefined;
  }
  sc("fhos_attr", JSON.stringify(at));

  function utm() {
    var o = {};
    KEYS.slice(0, 5).forEach(function (k) {
      if (at[k]) o[k] = at[k];
    });
    return o;
  }
  function clk() {
    var ga = gc("_ga"),
      o = {
        fbclid: at.fbclid,
        gclid: at.gclid,
        gbraid: at.gbraid,
        wbraid: at.wbraid,
        ttclid: at.ttclid,
        ttp: gc("_ttp"),
        fbp: gc("_fbp"),
        fbc: gc("_fbc") || at.fbc,
      };
    if (ga) o.ga = ga.split(".").slice(-2).join(".");
    var gs = document.cookie.match(/(?:^|; )_ga_[A-Z0-9]+=GS\d\.\d\.s?(\d{9,})/);
    if (gs) o.ga_session = gs[1];
    for (var k in o) if (!o[k]) delete o[k];
    return o;
  }
  function ev(n, props) {
    return {
      n: n,
      id: uid(),
      url: location.href.slice(0, 2000),
      ref: document.referrer ? document.referrer.slice(0, 2000) : undefined,
      props: props,
    };
  }
  function send(evs, extra) {
    var body = { p: P, aid: aid, utm: utm(), clk: clk(), e: evs };
    for (var k in extra || {}) body[k] = extra[k];
    var data = JSON.stringify(body);
    if (!extra && navigator.sendBeacon && navigator.sendBeacon(API, data))
      return Promise.resolve({ ok: true });
    return fetch(API, {
      method: "POST",
      body: data,
      keepalive: true,
      headers: { "Content-Type": "text/plain" },
    })
      .then(function (r) {
        return r.json();
      })
      .catch(function () {
        return { ok: false };
      });
  }

  // Botones de WhatsApp: suman "ref:XXXX" al texto para reconocer la visita cuando escriba.
  function decorate(root) {
    var links = (root || document).querySelectorAll(
      'a[href*="wa.me/"], a[href*="api.whatsapp.com/send"], a[href^="whatsapp:"]',
    );
    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      if (a.getAttribute("data-fhos")) continue;
      a.setAttribute("data-fhos", "1");
      try {
        var u = new URL(a.href);
        var t = u.searchParams.get("text") || "";
        if (t.indexOf("ref:") === -1) {
          u.searchParams.delete("text");
          var rest = u.search.replace(/^\?/, "");
          u.search = (rest ? rest + "&" : "") + "text=" + encodeURIComponent((t ? t + " " : "") + "ref:" + rc);
        }
        a.href = u.toString();
      } catch {}
      a.addEventListener("click", function () {
        send([ev("whatsapp_click")], { rc: rc });
      });
    }
  }

  // Links a la web de reservas: llevan la visita y el anuncio de origen al otro dominio.
  var APP = new URL(s.src).origin;
  function carry(url) {
    var u = new URL(url, location.href);
    if (u.origin !== APP || u.pathname.indexOf("/r/") !== 0 || APP === location.origin) return url;
    u.searchParams.set("fhos_aid", aid);
    KEYS.forEach(function (k) {
      if (at[k] && !u.searchParams.get(k)) u.searchParams.set(k, at[k]);
    });
    return u.toString();
  }
  function carryLinks() {
    var links = document.querySelectorAll('a[href^="' + APP + '/r/"]');
    for (var i = 0; i < links.length; i++) {
      var next = carry(links[i].href);
      if (next !== links[i].href) links[i].href = next;
    }
  }

  window.FHOS = {
    aid: aid,
    ref: rc,
    carry: carry,
    visit: function () {
      return { aid: aid, utm: utm(), clk: clk(), url: location.href.slice(0, 1000) };
    },
    track: function (n, props) {
      return send([ev(n, props)]);
    },
    identify: function (who, props) {
      return send([ev("form_submit", props)], { who: who });
    },
  };

  if (s.getAttribute("data-chat")) {
    var c = document.createElement("script");
    c.src = new URL(s.src).origin + "/chat.js";
    c.async = true;
    c.setAttribute("data-property", P);
    document.head.appendChild(c);
  }
  send([ev("page_view")]);
  decorate();
  carryLinks();
  if (window.MutationObserver)
    new MutationObserver(function () {
      decorate();
      carryLinks();
    }).observe(document.documentElement, { childList: true, subtree: true });
})();
