/* Full House OS: chat web del hotel. Lo carga /t.js cuando el script tiene data-chat="1".
   Los mensajes entran a la bandeja del panel (canal "Chat web") y las respuestas vuelven acá.
   Sin dependencias; estilos aislados con Shadow DOM. */
(function () {
  var s = document.currentScript;
  if (!s || window.FHOS_CHAT) return;
  window.FHOS_CHAT = true;
  var P = s.getAttribute("data-property");
  var API = new URL(s.src).origin + "/api/webchat";
  var COLOR = s.getAttribute("data-color") || "#e8622c";
  var timer = null;
  var open = false;
  var shown = {};

  function aid() {
    return window.FHOS && window.FHOS.aid;
  }
  function rid() {
    var a = new Uint8Array(12);
    crypto.getRandomValues(a);
    return Array.prototype.map
      .call(a, function (b) {
        return ("0" + b.toString(16)).slice(-2);
      })
      .join("");
  }

  var host = document.createElement("div");
  host.setAttribute("data-fhos-chat", "");
  var root = host.attachShadow({ mode: "open" });
  root.innerHTML =
    "<style>" +
    ":host{all:initial}*{box-sizing:border-box;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}" +
    ".b{position:fixed;right:16px;bottom:16px;z-index:2147483000;border:0;border-radius:999px;padding:12px 18px;background:" +
    COLOR +
    ";color:#fff;font-size:15px;font-weight:600;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.2)}" +
    ".p{position:fixed;right:16px;bottom:72px;z-index:2147483000;width:min(360px,calc(100vw - 32px));height:min(480px,calc(100dvh - 96px));display:none;flex-direction:column;background:#fff;color:#1c1917;border-radius:16px;box-shadow:0 8px 32px rgba(0,0,0,.25);overflow:hidden}" +
    ".p.o{display:flex}.h{padding:12px 16px;background:" +
    COLOR +
    ";color:#fff;font-weight:600;display:flex;justify-content:space-between;align-items:center}" +
    ".x{background:none;border:0;color:#fff;font-size:20px;cursor:pointer;line-height:1}" +
    ".l{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px;background:#fafaf9}" +
    ".m{max-width:85%;padding:8px 12px;border-radius:14px;font-size:14px;line-height:1.4;white-space:pre-wrap;word-wrap:break-word}" +
    ".g{align-self:flex-end;background:" +
    COLOR +
    ";color:#fff}.t{align-self:flex-start;background:#e7e5e4}" +
    ".e{font-size:13px;color:#57534e;text-align:center;margin:auto 8px}" +
    "form{display:flex;gap:8px;padding:10px;border-top:1px solid #e7e5e4}" +
    "textarea{flex:1;resize:none;height:42px;border:1px solid #d6d3d1;border-radius:10px;padding:10px;font-size:16px}" +
    ".s{border:0;border-radius:10px;padding:0 14px;background:" +
    COLOR +
    ";color:#fff;font-weight:600;cursor:pointer}" +
    ".c{font-size:11px;color:#78716c;padding:0 12px 8px}" +
    "</style>" +
    '<button class="b" type="button" aria-expanded="false">Escribinos</button>' +
    '<div class="p" role="dialog" aria-label="Chat con el alojamiento">' +
    '<div class="h"><span>Escribinos</span><button class="x" type="button" aria-label="Cerrar">×</button></div>' +
    '<div class="l" aria-live="polite"><p class="e">Contanos fechas y cuántas personas son, y te respondemos por acá.</p></div>' +
    '<form><textarea aria-label="Tu mensaje" placeholder="Escribí tu mensaje..." maxlength="2000"></textarea><button class="s" type="submit">Enviar</button></form>' +
    '<p class="c">Al escribir aceptás que usemos tus datos para responder tu consulta.</p>' +
    "</div>";

  var btn = root.querySelector(".b");
  var panel = root.querySelector(".p");
  var list = root.querySelector(".l");
  var form = root.querySelector("form");
  var input = root.querySelector("textarea");

  function add(id, from, text) {
    if (shown[id]) return;
    shown[id] = 1;
    var empty = list.querySelector(".e");
    if (empty) empty.remove();
    var m = document.createElement("div");
    m.className = "m " + (from === "guest" ? "g" : "t");
    m.textContent = text;
    list.appendChild(m);
    list.scrollTop = list.scrollHeight;
  }

  function poll() {
    if (!aid()) return;
    fetch(
      API + "?p=" + encodeURIComponent(P) + "&aid=" + encodeURIComponent(aid()),
      { cache: "no-store" },
    )
      .then(function (r) {
        return r.ok ? r.json() : { messages: [] };
      })
      .then(function (d) {
        (d.messages || []).forEach(function (m) {
          // Lo que mandó este navegador ya está en pantalla con su id local.
          if (m.from === "guest" && shown["t:" + m.text]) {
            shown[m.id] = 1;
            delete shown["t:" + m.text];
            return;
          }
          add(m.id, m.from, m.text);
        });
      })
      .catch(function () {});
  }

  function toggle(v) {
    open = v;
    panel.classList.toggle("o", v);
    btn.setAttribute("aria-expanded", String(v));
    clearInterval(timer);
    if (v) {
      poll();
      timer = setInterval(poll, 4000);
      input.focus();
    }
  }

  btn.addEventListener("click", function () {
    toggle(!open);
  });
  root.querySelector(".x").addEventListener("click", function () {
    toggle(false);
  });
  input.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var text = input.value.trim();
    if (!text || !aid()) return;
    input.value = "";
    var id = rid();
    add("local:" + id, "guest", text);
    shown["t:" + text] = 1;
    fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p: P, aid: aid(), id: id, text: text }),
    })
      .then(function (r) {
        if (!r.ok)
          add(
            "err:" + id,
            "hotel",
            "No se pudo enviar. Probá de nuevo en un momento.",
          );
      })
      .catch(function () {
        add(
          "err:" + id,
          "hotel",
          "Sin conexión. Probá de nuevo en un momento.",
        );
      });
  });

  (document.body || document.documentElement).appendChild(host);
})();
