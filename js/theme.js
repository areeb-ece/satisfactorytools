/* Light or dark, set before the first paint. A file rather than an inline script, so the
   page's security policy can forbid those.

   The choice lives in the localStorage entry every site at this address shares,
   "design.settings". Only its `theme` field is read or written here: sites that still use
   the shared design read the rest of it, so the other fields are left as they are. An old
   theme's name counts as light or dark by that theme's own colour scheme. With no choice
   saved, the page follows the system, and changes with it. */
(function () {
  var KEY = "design.settings", OLD = "satisfactorytools.theme";
  var LIGHT = ["light", "ink", "sepia", "solar-light", "rose"];
  var DARK = ["dark", "void", "console", "amber", "arctic", "ocean", "forest", "retro", "solar-dark", "synthwave"];
  var HOUSING = { light: "#A3B6A7", dark: "#1F2B25" }; // --housing in css/tokens.css
  var root = document.documentElement;
  var system = matchMedia("(prefers-color-scheme: dark)");

  function entry() {
    try { var v = JSON.parse(localStorage.getItem(KEY)); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch (e) { return null; }
  }
  function saved() {
    var v = entry(), t = v && v.theme;
    // This site's own switch kept its choice here while the shared design was unreachable.
    if (!v) { try { t = localStorage.getItem(OLD); } catch (e) { /* storage blocked */ } }
    return LIGHT.indexOf(t) >= 0 ? "light" : DARK.indexOf(t) >= 0 ? "dark" : null;
  }
  function apply() {
    var scheme = saved() || chosen || (system.matches ? "dark" : "light");
    root.setAttribute("data-scheme", scheme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", HOUSING[scheme]);
    root.dispatchEvent(new Event("schemechange"));
  }
  var chosen = null; // this visit's choice, if storage is blocked
  window.Scheme = {
    get: function () { return root.getAttribute("data-scheme"); },
    set: function (scheme) {
      chosen = scheme;
      var v = entry() || {};
      v.theme = scheme;
      try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* this visit only */ }
      apply();
    },
  };
  system.addEventListener("change", apply);
  addEventListener("storage", function (e) { if (e.key === KEY || e.key === null) apply(); });
  apply();
})();
