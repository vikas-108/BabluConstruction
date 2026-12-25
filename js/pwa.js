(function () {
  window.__buildskilInstallPrompt = null;

  window.addEventListener("beforeinstallprompt", function (event) {
    // Allow Chrome's native install icon in the address/search bar,
    // and store the event if an in-app button wants to trigger it later.
    window.__buildskilInstallPrompt = event;
  });

  window.addEventListener("appinstalled", function () {
    window.__buildskilInstallPrompt = null;
  });

  if (!("serviceWorker" in navigator)) {
    return;
  }

  var isLocalhost =
    location.hostname === "localhost" ||
    location.hostname === "127.0.0.1" ||
    location.hostname === "[::1]";

  if (location.protocol !== "https:" && !isLocalhost) {
    return;
  }

  // Resolve site root from pwa.min.js location (<base>/dist/js/pwa.min.js)
  // so this works both at "/" (buildskil.com) and "/construction/" (Live Server).
  var scriptEl =
    document.currentScript ||
    document.querySelector('script[src*="pwa.min.js"]');
  var scriptUrl = scriptEl
    ? new URL(scriptEl.src, location.href)
    : new URL("dist/js/pwa.min.js", location.href);
  var baseUrl = new URL("../../", scriptUrl);
  var swUrl = new URL("sw.js", baseUrl).pathname;
  var scope = baseUrl.pathname;

  window.addEventListener("load", function () {
    navigator.serviceWorker
      .register(swUrl, { scope: scope })
      .catch(function (err) {
        console.warn("Service worker registration failed:", err);
      });
  });
})();
