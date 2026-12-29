(function () {
  if (window.__buildskilMaintenanceLoaded) {
    return;
  }
  window.__buildskilMaintenanceLoaded = true;

  var API_URL = "https://api.buildskil.com/api/maintenance/status";

  var currentData = null;
  var serverOffsetMs = 0;
  var bannerDismissed = false;
  var countdownTimer = null;
  var styleInjected = false;
  var isChecking = false;
  var lastState = "off";

  var path = String(window.location.pathname || "").toLowerCase();
  var isBypassPage =
    path.indexOf("/common/hedon.html") !== -1 ||
    path.indexOf("/screen/account.html") !== -1 ||
    path.indexOf("/login.html") !== -1;

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function formatCountdown(totalSec) {
    var sec = Math.max(0, Math.floor(totalSec));
    var days = Math.floor(sec / 86400);
    var hrs = Math.floor((sec % 86400) / 3600);
    var mins = Math.floor((sec % 3600) / 60);
    var rem = sec % 60;
    if (days > 0) {
      return days + "d " + pad(hrs) + "h " + pad(mins) + "m " + pad(rem) + "s";
    }
    return pad(hrs) + "h " + pad(mins) + "m " + pad(rem) + "s";
  }

  function formatDateTime(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  }

  function escapeHTML(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function injectStyles() {
    if (styleInjected || !document.head) return;
    styleInjected = true;
    var style = document.createElement("style");
    style.id = "buildskil-maintenance-styles";
    style.textContent = [
      ".bs-maint-banner{position:fixed;top:0;left:0;right:0;z-index:2147483000;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 16px;background:linear-gradient(90deg,#92400e,#b45309);color:#fff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;font-size:13px;line-height:1.35;box-shadow:0 4px 16px rgba(15,23,42,.24);}",
      ".bs-maint-banner.active{background:linear-gradient(90deg,#991b1b,#dc2626);}",
      ".bs-maint-banner-left{display:flex;align-items:center;gap:10px;flex:1;min-width:220px;}",
      ".bs-maint-pill{background:rgba(255,255,255,.2);border:1px solid rgba(255,255,255,.32);border-radius:999px;padding:3px 9px;font-size:10px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;white-space:nowrap;}",
      ".bs-maint-banner-right{display:flex;align-items:center;gap:10px;}",
      ".bs-maint-timer{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-weight:800;font-size:13px;background:rgba(0,0,0,.22);padding:4px 9px;border-radius:7px;white-space:nowrap;}",
      ".bs-maint-close{background:transparent;border:0;color:#fff;font-size:18px;line-height:1;cursor:pointer;padding:2px 6px;opacity:.85;}",
      ".bs-maint-close:hover{opacity:1;}",
      ".bs-maint-overlay{position:fixed;inset:0;z-index:2147483647;background:radial-gradient(circle at top,#1e293b,#0f172a 70%);color:#f8fafc;display:flex;align-items:center;justify-content:center;padding:20px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;}",
      ".bs-maint-card{width:100%;max-width:490px;background:#ffffff;color:#0f172a;border-radius:22px;padding:34px 28px;text-align:center;box-shadow:0 30px 70px rgba(0,0,0,.45);}",
      ".bs-maint-icon{width:64px;height:64px;margin:0 auto 16px;border-radius:18px;background:#fef3c7;color:#b45309;display:flex;align-items:center;justify-content:center;}",
      ".bs-maint-tag{display:inline-block;padding:5px 12px;border-radius:999px;background:#fee2e2;color:#991b1b;font-size:11px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;margin-bottom:10px;}",
      ".bs-maint-card h1{margin:0 0 10px;font-size:24px;font-weight:800;line-height:1.25;color:#0f172a;}",
      ".bs-maint-msg{margin:0 0 18px;font-size:14.5px;line-height:1.6;color:#475569;}",
      ".bs-maint-countdown{background:#0f172a;color:#fff;border-radius:14px;padding:16px;margin-bottom:16px;}",
      ".bs-maint-countdown-label{font-size:11px;font-weight:700;color:#cbd5e1;text-transform:uppercase;letter-spacing:.6px;margin-bottom:4px;}",
      ".bs-maint-countdown-value{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:28px;font-weight:800;letter-spacing:1px;}",
      ".bs-maint-window{background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:12px 14px;font-size:13px;color:#334155;margin-bottom:18px;text-align:left;}",
      ".bs-maint-window div{display:flex;justify-content:space-between;gap:10px;padding:3px 0;}",
      ".bs-maint-window strong{color:#0f172a;}",
      ".bs-maint-btn{border:0;border-radius:11px;background:#2563eb;color:#fff;font-size:14px;font-weight:700;padding:12px 22px;cursor:pointer;width:100%;}",
      ".bs-maint-btn:hover{background:#1d4ed8;}",
      ".bs-maint-foot{margin:14px 0 0;font-size:12px;color:#64748b;}",
      "@media(max-width:600px){.bs-maint-card{padding:26px 20px;}.bs-maint-countdown-value{font-size:22px;}}",
    ].join("");
    document.head.appendChild(style);
  }

  function removeBanner() {
    var existing = document.getElementById("bsMaintBanner");
    if (existing) existing.remove();
  }

  function removeOverlay() {
    var existing = document.getElementById("bsMaintOverlay");
    if (existing) existing.remove();
  }

  function getServerNowMs() {
    return Date.now() + serverOffsetMs;
  }

  function computeLocalState() {
    if (!currentData || !currentData.enabled) {
      return { state: "off", remainingSec: 0 };
    }
    var nowMs = getServerNowMs();
    var startMs = currentData.startTime ? new Date(currentData.startTime).getTime() : null;
    var endMs = currentData.endTime ? new Date(currentData.endTime).getTime() : null;

    if (startMs && endMs && endMs > startMs) {
      if (nowMs < startMs) {
        return { state: "upcoming", remainingSec: (startMs - nowMs) / 1000 };
      }
      if (nowMs >= startMs && nowMs < endMs) {
        return { state: "active", remainingSec: (endMs - nowMs) / 1000 };
      }
      return { state: "ended", remainingSec: 0 };
    }
    return { state: currentData.state || "off", remainingSec: 0 };
  }

  function renderUI() {
    if (!document.body) return;
    injectStyles();

    var info = computeLocalState();

    if (info.state === "off" || info.state === "ended") {
      removeBanner();
      removeOverlay();
      return;
    }

    if (info.state === "upcoming") {
      removeOverlay();
      if (bannerDismissed) {
        removeBanner();
        return;
      }

      var banner = document.getElementById("bsMaintBanner");
      if (!banner) {
        banner = document.createElement("div");
        banner.id = "bsMaintBanner";
        banner.className = "bs-maint-banner";
        banner.setAttribute("role", "status");
        banner.innerHTML =
          '<div class="bs-maint-banner-left">' +
          '<span class="bs-maint-pill">Maintenance Notice</span>' +
          '<span><strong>Scheduled update:</strong> Please save and close your work before ' +
          escapeHTML(formatDateTime(currentData.startTime)) +
          ".</span>" +
          "</div>" +
          '<div class="bs-maint-banner-right">' +
          '<span class="bs-maint-timer" id="bsMaintBannerTimer">Starts in ' +
          formatCountdown(info.remainingSec) +
          "</span>" +
          '<button type="button" class="bs-maint-close" id="bsMaintDismissBtn" aria-label="Dismiss notice">&times;</button>' +
          "</div>";
        document.body.appendChild(banner);
        var closeBtn = document.getElementById("bsMaintDismissBtn");
        if (closeBtn) {
          closeBtn.addEventListener("click", function () {
            bannerDismissed = true;
            removeBanner();
          });
        }
      } else {
        var timerEl = document.getElementById("bsMaintBannerTimer");
        if (timerEl) {
          timerEl.textContent = "Starts in " + formatCountdown(info.remainingSec);
        }
      }
      return;
    }

    // ACTIVE MAINTENANCE
    if (isBypassPage) {
      removeOverlay();
      var activeBanner = document.getElementById("bsMaintBanner");
      if (!activeBanner) {
        activeBanner = document.createElement("div");
        activeBanner.id = "bsMaintBanner";
        activeBanner.className = "bs-maint-banner active";
        activeBanner.innerHTML =
          '<div class="bs-maint-banner-left">' +
          '<span class="bs-maint-pill">Active Maintenance</span>' +
          "<span>Maintenance mode is currently ON for users.</span>" +
          "</div>" +
          '<div class="bs-maint-banner-right">' +
          '<span class="bs-maint-timer" id="bsMaintBannerTimer">Ends in ' +
          formatCountdown(info.remainingSec) +
          "</span>" +
          "</div>";
        document.body.appendChild(activeBanner);
      } else {
        activeBanner.className = "bs-maint-banner active";
        var activeTimer = document.getElementById("bsMaintBannerTimer");
        if (activeTimer) {
          activeTimer.textContent = "Ends in " + formatCountdown(info.remainingSec);
        }
      }
      return;
    }

    removeBanner();
    var overlay = document.getElementById("bsMaintOverlay");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "bsMaintOverlay";
      overlay.className = "bs-maint-overlay";
      overlay.setAttribute("role", "alertdialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.innerHTML =
        '<div class="bs-maint-card">' +
        '<div class="bs-maint-icon" aria-hidden="true">' +
        '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>' +
        "</svg>" +
        "</div>" +
        '<span class="bs-maint-tag">Scheduled Maintenance</span>' +
        "<h1>" +
        escapeHTML(currentData.title || "We'll Be Back Soon") +
        "</h1>" +
        '<p class="bs-maint-msg">' +
        escapeHTML(
          currentData.message ||
            "BuildSkil is currently undergoing a scheduled update. Please come back after maintenance is complete. Thank you for your patience."
        ) +
        "</p>" +
        '<div class="bs-maint-countdown">' +
        '<div class="bs-maint-countdown-label">Back online in</div>' +
        '<div class="bs-maint-countdown-value" id="bsMaintOverlayTimer">' +
        formatCountdown(info.remainingSec) +
        "</div>" +
        "</div>" +
        (currentData.startTime || currentData.endTime
          ? '<div class="bs-maint-window">' +
            "<div><span>Start</span><strong>" +
            escapeHTML(formatDateTime(currentData.startTime)) +
            "</strong></div>" +
            "<div><span>Expected End</span><strong>" +
            escapeHTML(formatDateTime(currentData.endTime)) +
            "</strong></div>" +
            "</div>"
          : "") +
        '<button type="button" class="bs-maint-btn" id="bsMaintRetryBtn">Check Status Again</button>' +
        '<p class="bs-maint-foot">Please check back after the maintenance update is complete.</p>' +
        "</div>";
      document.body.appendChild(overlay);
      var retryBtn = document.getElementById("bsMaintRetryBtn");
      if (retryBtn) {
        retryBtn.addEventListener("click", checkStatus);
      }
    } else {
      var overlayTimer = document.getElementById("bsMaintOverlayTimer");
      if (overlayTimer) {
        overlayTimer.textContent = formatCountdown(info.remainingSec);
      }
    }
  }

  function stopCountdownLoop() {
    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
  }

  function syncCountdownLoop() {
    var info = computeLocalState();
    if (info.state === "upcoming" || info.state === "active") {
      if (!countdownTimer) {
        countdownTimer = setInterval(function () {
          var current = computeLocalState();
          renderUI();
          if (current.state === "ended" && lastState !== "ended") {
            lastState = "ended";
            stopCountdownLoop();
            checkStatus();
          } else if (current.state !== lastState) {
            lastState = current.state;
            if (current.state === "off") {
              stopCountdownLoop();
            }
          }
        }, 1000);
      }
    } else {
      stopCountdownLoop();
    }
  }

  function checkStatus() {
    if (isChecking) return;
    isChecking = true;

    var retryBtn = document.getElementById("bsMaintRetryBtn");
    if (retryBtn) {
      retryBtn.disabled = true;
      retryBtn.textContent = "Checking...";
    }

    var controller =
      typeof AbortController !== "undefined" ? new AbortController() : null;
    var timeoutId = controller
      ? setTimeout(function () {
          controller.abort();
        }, 10000)
      : null;

    var fetchOpts = { cache: "no-store" };
    if (controller) fetchOpts.signal = controller.signal;

    var request = window.__buildskilNativeFetch
      ? window.__buildskilNativeFetch(API_URL, fetchOpts)
      : window.fetch(API_URL, fetchOpts);

    request
      .then(function (res) {
        return res.ok ? res.json() : null;
      })
      .then(function (data) {
        if (!data) return;
        currentData = data;
        if (data.serverTime) {
          var serverMs = new Date(data.serverTime).getTime();
          if (!Number.isNaN(serverMs)) {
            serverOffsetMs = serverMs - Date.now();
          }
        }
        var nextState = computeLocalState().state;
        lastState = nextState;
        renderUI();
        syncCountdownLoop();
      })
      .catch(function () {
        // Never block app if status check fails offline
      })
      .then(function () {
        if (timeoutId) clearTimeout(timeoutId);
        isChecking = false;
        var btn = document.getElementById("bsMaintRetryBtn");
        if (btn) {
          btn.disabled = false;
          btn.textContent = "Check Status Again";
        }
      });
  }

  function init() {
    // Check once on page load only — no continuous background polling.
    // While upcoming/active, local countdown runs without calling the API
    // and re-checks once when the scheduled window ends.
    checkStatus();
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && (lastState === "upcoming" || lastState === "active")) {
        checkStatus();
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
