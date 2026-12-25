(function () {
  const AUTH_API = "https://api.buildskil.com/api/auth";
  const TOKEN_KEY = "cb_token";
  const LOGIN_KEY = "cb_login_user";

  const activeCountEl = document.getElementById("activeCount");
  const loggedOutCountEl = document.getElementById("loggedOutCount");
  const totalCountEl = document.getElementById("totalCount");
  const logoutAllBtn = document.getElementById("logoutAllBtn");
  const loadingState = document.getElementById("loadingState");
  const errorState = document.getElementById("errorState");
  const errorMessageEl = document.getElementById("errorMessage");
  const emptyState = document.getElementById("emptyState");
  const sessionsList = document.getElementById("sessionsList");
  const toastEl = document.getElementById("toast");

  let allSessions = [];
  let currentFilter = "all";
  let toastTimer = null;

  function escapeHTML(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function formatDateTime(value) {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  }

  function getDeviceIcon(session) {
    const dev = String(session.device || "").toLowerCase();
    const plat = String(session.platform || "").toLowerCase();
    if (plat === "mobile" || dev.includes("mobile") || dev.includes("phone")) {
      return "📱";
    }
    if (dev.includes("tablet") || dev.includes("ipad")) {
      return "📲";
    }
    return "💻";
  }

  function showToast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove("show");
    }, 2800);
  }

  function getToken() {
    try {
      return localStorage.getItem(TOKEN_KEY) || "";
    } catch {
      return "";
    }
  }

  function clearLocalAuthAndRedirect() {
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(LOGIN_KEY);
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith("searchState_")) {
          localStorage.removeItem(key);
        }
      });
    } catch {}
    window.location.href = "../index.html";
  }

  function setView(view, message) {
    loadingState.hidden = view !== "loading";
    errorState.hidden = view !== "error";
    emptyState.hidden = view !== "empty";
    sessionsList.hidden = view !== "list";
    if (view === "error" && errorMessageEl) {
      errorMessageEl.textContent = message || "Unable to load login activity.";
    }
  }

  function updateSummary(sessions, totalActiveOverride) {
    const activeCount = Number.isFinite(Number(totalActiveOverride))
      ? Number(totalActiveOverride)
      : sessions.filter((s) => s.isActive).length;
    const loggedOutCount = sessions.filter((s) => !s.isActive).length;

    if (activeCountEl) activeCountEl.textContent = String(activeCount);
    if (loggedOutCountEl) loggedOutCountEl.textContent = String(loggedOutCount);
    if (totalCountEl) totalCountEl.textContent = String(sessions.length);

    if (logoutAllBtn) {
      logoutAllBtn.disabled = activeCount <= 0;
    }
  }

  function renderSessions() {
    const filtered = allSessions.filter((session) => {
      if (currentFilter === "active") return session.isActive;
      if (currentFilter === "inactive") return !session.isActive;
      return true;
    });

    if (!filtered.length) {
      sessionsList.innerHTML = "";
      setView("empty");
      return;
    }

    sessionsList.innerHTML = filtered
      .map((session) => {
        const icon = getDeviceIcon(session);
        const statusClass = session.isActive ? "active" : "inactive";
        const statusText = session.isActive ? "Active" : "Logged Out";
        const platformLabel =
          session.platform === "mobile"
            ? "Mobile App"
            : session.platform === "web"
            ? "Web Browser"
            : "Other";

        const detailsParts = [];
        if (session.ip) detailsParts.push(`IP: ${session.ip}`);
        if (session.os) detailsParts.push(`OS: ${session.os}`);
        if (session.userAgent) detailsParts.push(session.userAgent);

        return `
          <article class="session-card ${session.isCurrent ? "is-current" : ""}">
            <div class="session-top">
              <div class="session-identity">
                <div class="device-icon" aria-hidden="true">${icon}</div>
                <div class="session-title-wrap">
                  <h3 class="session-device">${escapeHTML(
                    session.deviceName || session.device || "Unknown Device"
                  )}</h3>
                  <p class="session-subtitle">${escapeHTML(
                    session.browser || "Unknown Browser"
                  )} · ${escapeHTML(platformLabel)}</p>
                </div>
              </div>
              <div class="session-badges">
                ${
                  session.isCurrent
                    ? `<span class="pill current">This Device</span>`
                    : ""
                }
                <span class="pill ${statusClass}">${statusText}</span>
              </div>
            </div>

            <div class="session-meta-grid">
              <div class="meta-item">
                <span class="meta-label">Login Time</span>
                <span class="meta-value">${escapeHTML(
                  formatDateTime(session.loginTime)
                )}</span>
              </div>
              <div class="meta-item">
                <span class="meta-label">Logout Time</span>
                <span class="meta-value">${escapeHTML(
                  session.logoutTime
                    ? formatDateTime(session.logoutTime)
                    : session.isActive
                    ? "Still active"
                    : "—"
                )}</span>
              </div>
              <div class="meta-item">
                <span class="meta-label">Device</span>
                <span class="meta-value">${escapeHTML(
                  session.device || "Unknown Device"
                )}</span>
              </div>
              <div class="meta-item">
                <span class="meta-label">Browser</span>
                <span class="meta-value">${escapeHTML(
                  session.browser || "Unknown Browser"
                )}</span>
              </div>
              <div class="meta-item">
                <span class="meta-label">Last Active</span>
                <span class="meta-value">${escapeHTML(
                  formatDateTime(session.lastActive)
                )}</span>
              </div>
              <div class="meta-item">
                <span class="meta-label">IP Address</span>
                <span class="meta-value">${escapeHTML(
                  session.ip || "—"
                )}</span>
              </div>
            </div>

            ${
              detailsParts.length
                ? `<div class="session-others"><strong>Others:</strong> ${escapeHTML(
                    detailsParts.join(" · ")
                  )}</div>`
                : ""
            }

            ${
              session.isActive
                ? `
                  <div class="session-actions">
                    <button
                      type="button"
                      class="session-logout-btn"
                      data-session-id="${escapeHTML(session.id)}"
                      data-is-current="${session.isCurrent ? "true" : "false"}"
                    >
                      ${session.isCurrent ? "Logout This Device" : "Logout"}
                    </button>
                  </div>
                `
                : ""
            }
          </article>
        `;
      })
      .join("");

    sessionsList
      .querySelectorAll(".session-logout-btn")
      .forEach((button) => {
        button.addEventListener("click", () => handleSingleLogout(button));
      });

    setView("list");
  }

  async function loadSessions() {
    const token = getToken();
    if (!token) {
      setView("error", "Please log in to view your login activity.");
      return;
    }

    setView("loading");

    try {
      const response = await fetch(`${AUTH_API}/sessions`, {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await response.json().catch(() => ({}));

      if (response.status === 401) {
        clearLocalAuthAndRedirect();
        return;
      }

      if (!response.ok) {
        throw new Error(data.message || "Failed to load login activity.");
      }

      allSessions = Array.isArray(data.sessions) ? data.sessions : [];
      updateSummary(allSessions, data.totalActive);
      renderSessions();
    } catch (error) {
      console.error("Login activity load error:", error);
      setView("error", error.message || "Unable to connect to server.");
    }
  }

  async function handleSingleLogout(button) {
    const sessionId = button.dataset.sessionId;
    const isCurrent = button.dataset.isCurrent === "true";

    if (!sessionId) return;

    const confirmText = isCurrent
      ? "Log out from this device? You will be redirected to the login page."
      : "Log out from this device?";
    if (!confirm(confirmText)) return;

    const token = getToken();
    if (!token) {
      clearLocalAuthAndRedirect();
      return;
    }

    button.disabled = true;
    button.textContent = "Logging out...";

    try {
      const response = await fetch(
        `${AUTH_API}/sessions/${encodeURIComponent(sessionId)}/logout`,
        {
          method: "POST",
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.message || "Could not log out session.");
      }

      if (isCurrent || data.isCurrent) {
        clearLocalAuthAndRedirect();
        return;
      }

      showToast("Device logged out successfully");
      await loadSessions();
    } catch (error) {
      console.error("Single logout error:", error);
      showToast(error.message || "Failed to log out device");
      button.disabled = false;
      button.textContent = isCurrent ? "Logout This Device" : "Logout";
    }
  }

  async function handleLogoutAll() {
    if (
      !confirm(
        "Log out from ALL active devices, including this one? You will need to log in again."
      )
    ) {
      return;
    }

    const token = getToken();
    if (!token) {
      clearLocalAuthAndRedirect();
      return;
    }

    if (logoutAllBtn) {
      logoutAllBtn.disabled = true;
      logoutAllBtn.textContent = "Logging out all...";
    }

    try {
      const response = await fetch(`${AUTH_API}/sessions/logout-all`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.message || "Could not log out all devices.");
      }

      clearLocalAuthAndRedirect();
    } catch (error) {
      console.error("Logout all error:", error);
      showToast(error.message || "Failed to log out all devices");
      if (logoutAllBtn) {
        logoutAllBtn.disabled = false;
        logoutAllBtn.textContent = "Logout All Devices";
      }
    }
  }

  document.getElementById("backBtn")?.addEventListener("click", () => {
    window.location.href = "./account.html";
  });

  document.getElementById("refreshBtn")?.addEventListener("click", loadSessions);
  document.getElementById("retryBtn")?.addEventListener("click", loadSessions);
  logoutAllBtn?.addEventListener("click", handleLogoutAll);

  document.querySelectorAll(".filter-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      currentFilter = tab.dataset.filter || "all";
      document
        .querySelectorAll(".filter-tab")
        .forEach((btn) => btn.classList.toggle("active", btn === tab));
      renderSessions();
    });
  });

  loadSessions();
})();
