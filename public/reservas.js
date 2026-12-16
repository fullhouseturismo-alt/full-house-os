/* Full House OS: web de reservas o formulario de novedades adentro de la página del hotel. Sin dependencias.
   Uso: <div data-fhos-reservas="slug-del-alojamiento"></div>
   o    <div data-fhos-novedades="slug-del-alojamiento"></div>
        <script src="https://APP/reservas.js" async></script>
   Opcional: data-lang="en" o "pt". Si la página también carga t.js, pasa la visita y el anuncio. */
(function () {
  var s = document.currentScript;
  if (!s) return;
  var APP = new URL(s.src).origin;
  var frames = [];

  function build(el) {
    if (el.getAttribute("data-fhos-listo")) return;
    var news = el.getAttribute("data-fhos-novedades");
    var slug = news || el.getAttribute("data-fhos-reservas");
    if (!/^[a-z0-9-]{2,80}$/.test(slug || "")) return;
    el.setAttribute("data-fhos-listo", "1");
    var u = new URL(APP + "/r/" + slug + (news ? "/novedades" : ""));
    u.searchParams.set("marco", "1");
    var lang = el.getAttribute("data-lang");
    if (lang) u.searchParams.set("lang", lang);
    var here = new URLSearchParams(location.search);
    ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid", "gclid", "ttclid"].forEach(function (k) {
      if (here.get(k)) u.searchParams.set(k, here.get(k));
    });
    var f = document.createElement("iframe");
    f.src = window.FHOS && window.FHOS.carry ? window.FHOS.carry(u.toString()) : u.toString();
    f.title = news ? "Novedades" : "Reservas";
    f.style.cssText = "width:100%;border:0;display:block;min-height:420px";
    el.appendChild(f);
    frames.push(f);
  }

  window.addEventListener("message", function (e) {
    if (e.origin !== APP || !e.data || e.data.type !== "fhos-alto") return;
    var h = Number(e.data.height);
    for (var i = 0; i < frames.length; i++)
      if (frames[i].contentWindow === e.source && h > 0 && h < 20000) frames[i].style.height = Math.ceil(h) + "px";
  });

  function start() {
    var els = document.querySelectorAll("[data-fhos-reservas], [data-fhos-novedades]");
    for (var i = 0; i < els.length; i++) build(els[i]);
  }
  // Espera un momento a t.js para no perder de qué anuncio vino la visita.
  var tries = 0;
  (function wait() {
    if (window.FHOS || !document.querySelector('script[src*="/t.js"]') || ++tries > 20) return start();
    setTimeout(wait, 100);
  })();
})();
