    const API_BASE = "https://api.buildskil.com/api";

    const TOKEN_KEY =
        "cb_token";
    const ADMIN_DOB_TOKEN_KEY =
        "cb_admin_dob_token";

    function getAdminDobToken() {
        try {
            return sessionStorage.getItem(ADMIN_DOB_TOKEN_KEY) || "";
        } catch {
            return "";
        }
    }


    /* =====================================================
       ELEMENTS
    ====================================================== */

    const loadingState =
        document.getElementById(
            "loadingState"
        );

    const errorState =
        document.getElementById(
            "errorState"
        );

    const errorMessage =
        document.getElementById(
            "errorMessage"
        );

    const adminContent =
        document.getElementById(
            "adminContent"
        );

    let cachedUsers = [];
    let currentUserRangeDays = 30;


    /* =====================================================
       HELPERS
    ====================================================== */

    function escapeHTML(value) {

        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }


    function formatDate(value) {

        if (!value) {
            return "-";
        }


        const date =
            new Date(value);


        if (
            Number.isNaN(
                date.getTime()
            )
        ) {
            return "-";
        }


        return date.toLocaleString(
            undefined,
            {
                dateStyle: "medium",
                timeStyle: "short"
            }
        );
    }


    function getToken() {

        return localStorage.getItem(
            TOKEN_KEY
        );
    }


    function showLoading() {

        loadingState.hidden = false;
        errorState.hidden = true;
        adminContent.hidden = true;
    }


    function showError(message) {

        loadingState.hidden = true;
        adminContent.hidden = true;
        errorState.hidden = false;

        errorMessage.textContent =
            message ||
            "Unable to load admin data.";
    }


    function showContent() {

        loadingState.hidden = true;
        errorState.hidden = true;
        adminContent.hidden = false;
    }


    /* =====================================================
       LOAD ADMIN DATA
    ====================================================== */

    async function loadAdminDashboard() {

        showLoading();


        const token =
            getToken();


        if (!token) {

            showError(
                "Your BuildSkil login session is missing. Please log in again."
            );

            return;
        }

        const adminDobToken =
            getAdminDobToken();

        if (!adminDobToken) {
            showError(
                "Admin Date of Birth verification required. Please return to your Account screen and verify first."
            );
            return;
        }


        try {

            const response =
                await fetch(
                    `${API_BASE}/admin/dashboard`,
                    {
                        method: "GET",

                        headers: {
                            Authorization:
                                `Bearer ${token}`,
                            "x-admin-dob-token":
                                adminDobToken
                        }
                    }
                );


            let data = null;


            try {
                data =
                    await response.json();
            } catch {
                data = null;
            }


            if (!response.ok) {

                if (
                    response.status === 401
                ) {

                    showError(
                        "Your login session is invalid or expired."
                    );

                } else if (
                    response.status === 403
                ) {
                    if (data?.code === "ADMIN_DOB_REQUIRED") {
                        try {
                            sessionStorage.removeItem(ADMIN_DOB_TOKEN_KEY);
                        } catch {}
                        showError(
                            data?.message ||
                            "Admin Date of Birth verification expired. Please return to your Account screen and verify again."
                        );
                    } else {
                        showError(
                            "Your account does not have admin access."
                        );
                    }

                } else {

                    showError(
                        data?.message ||
                        "Unable to load admin data."
                    );
                }

                return;
            }


            renderDashboard(data);

            showContent();
            loadAdminMaintenance();


        } catch (error) {

            console.error(
                "Admin dashboard error:",
                error
            );


            showError(
                "Unable to connect to the BuildSkil server."
            );
        }
    }


    /* =====================================================
       RENDER DASHBOARD
    ====================================================== */

    function renderDashboard(data) {

        const users =
            Array.isArray(data?.users)
                ? data.users
                : [];

        const accounts =
        Array.isArray(data?.accounts)
            ? data.accounts
            : [];

        const profiles =
            Array.isArray(data?.profiles)
                ? data.profiles
                : [];


        const projects =
            Array.isArray(data?.projects)
                ? data.projects
                : [];


        const counts =
            data?.counts || {};


        document.getElementById(
            "userCount"
        ).textContent =
            Number.isFinite(
                Number(counts.users)
            )
                ? Number(counts.users)
                : users.length;

                document.getElementById(
                   "accountCount"
                ).textContent =
                counts.accounts ?? accounts.length;

        document.getElementById(
            "profileCount"
        ).textContent =
            Number.isFinite(
                Number(counts.profiles)
            )
                ? Number(counts.profiles)
                : profiles.length;


        document.getElementById(
            "projectCount"
        ).textContent =
            Number.isFinite(
                Number(counts.projects)
            )
                ? Number(counts.projects)
                : projects.length;


        document.getElementById(
            "usersSectionCount"
        ).textContent =
            users.length;


        document.getElementById(
            "profilesSectionCount"
        ).textContent =
            profiles.length;


        document.getElementById(
            "projectsSectionCount"
        ).textContent =
            projects.length;


        cachedUsers = users;

        renderUserAnalytics(users, currentUserRangeDays);
        renderUsers(users);
         renderAccounts(accounts);
        renderProfiles(profiles);

        renderProjects(projects);
    }


    /* =====================================================
       USER ACTIVITY ANALYTICS & GRAPH
    ====================================================== */

    function parseUserDate(value) {
        if (!value) {
            return null;
        }
        const ts = new Date(value).getTime();
        return Number.isFinite(ts) ? ts : null;
    }

    function formatShortDate(timestamp) {
        return new Date(timestamp).toLocaleDateString(
            undefined,
            {
                month: "short",
                day: "numeric"
            }
        );
    }

    function getUserStatsForWindow(users, rangeDays, nowMs) {
        const windowMs = rangeDays * 24 * 60 * 60 * 1000;
        const cutoffMs = nowMs - windowMs;

        let active = 0;
        let inactive = 0;

        users.forEach(user => {
            const lastSeenMs = parseUserDate(
                user?.lastActive || user?.updatedAt || user?.createdAt
            );

            if (lastSeenMs !== null && lastSeenMs >= cutoffMs) {
                active += 1;
            } else {
                inactive += 1;
            }
        });

        const total = users.length;
        const activePct = total > 0 ? Math.round((active / total) * 100) : 0;
        const inactivePct = total > 0 ? 100 - activePct : 0;

        return {
            total,
            active,
            inactive,
            activePct,
            inactivePct
        };
    }

    function buildUserTrendSeries(users, rangeDays, nowMs) {
        const dayMs = 24 * 60 * 60 * 1000;
        const windowMs = rangeDays * dayMs;
        const pointCount = 7;
        const stepMs = windowMs / (pointCount - 1);

        const normalizedUsers = users.map(user => ({
            createdMs: parseUserDate(user?.createdAt) ?? 0,
            lastSeenMs: parseUserDate(
                user?.lastActive || user?.updatedAt || user?.createdAt
            )
        }));

        const points = [];

        for (let i = 0; i < pointCount; i++) {
            const ts = i === pointCount - 1
                ? nowMs
                : nowMs - windowMs + i * stepMs;
            const cutoffMs = ts - windowMs;

            let total = 0;
            let active = 0;

            normalizedUsers.forEach(u => {
                if (u.createdMs <= ts) {
                    total += 1;
                    if (u.lastSeenMs !== null && u.lastSeenMs >= cutoffMs) {
                        active += 1;
                    }
                }
            });

            const inactive = Math.max(0, total - active);

            points.push({
                label: i === pointCount - 1 ? "Today" : formatShortDate(ts),
                total,
                active,
                inactive
            });
        }

        return points;
    }

    function renderUserTrendChart(points) {
        const wrap = document.getElementById("userTrendChartWrap");
        const tooltip = document.getElementById("userChartTooltip");

        if (!wrap) {
            return;
        }

        if (tooltip) {
            tooltip.hidden = true;
        }

        if (!points.length || points.every(p => p.total === 0)) {
            wrap.innerHTML = `<div class="chart-empty">No user data available yet.</div>`;
            return;
        }

        const width = 680;
        const height = 250;
        const padLeft = 42;
        const padRight = 22;
        const padTop = 18;
        const padBottom = 34;

        const plotW = width - padLeft - padRight;
        const plotH = height - padTop - padBottom;

        const maxVal = Math.max(
            4,
            ...points.map(p => Math.max(p.total, p.active, p.inactive))
        );
        const yMax = Math.ceil(maxVal / 4) * 4;

        const xAt = idx =>
            points.length === 1
                ? padLeft + plotW / 2
                : padLeft + (idx / (points.length - 1)) * plotW;

        const yAt = val =>
            padTop + plotH - (val / yMax) * plotH;

        const gridSteps = 4;
        const gridLines = [];
        for (let i = 0; i <= gridSteps; i++) {
            const val = Math.round((yMax / gridSteps) * i);
            const y = yAt(val);
            gridLines.push(`
                <line class="chart-grid-line" x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" />
                <text class="chart-axis-label" x="${padLeft - 8}" y="${y + 4}" text-anchor="end">${val}</text>
            `);
        }

        const buildPath = key =>
            points
                .map((p, idx) => `${idx === 0 ? "M" : "L"}${xAt(idx).toFixed(1)},${yAt(p[key]).toFixed(1)}`)
                .join(" ");

        const totalLine = buildPath("total");
        const activeLine = buildPath("active");
        const inactiveLine = buildPath("inactive");

        const totalArea = `${totalLine} L${xAt(points.length - 1).toFixed(1)},${(padTop + plotH).toFixed(1)} L${xAt(0).toFixed(1)},${(padTop + plotH).toFixed(1)} Z`;

        const xLabels = points
            .map((p, idx) => `
                <text class="chart-axis-label" x="${xAt(idx).toFixed(1)}" y="${height - 10}" text-anchor="middle">${escapeHTML(p.label)}</text>
            `)
            .join("");

        const dots = points
            .map((p, idx) => {
                const x = xAt(idx).toFixed(1);
                return `
                    <circle cx="${x}" cy="${yAt(p.total).toFixed(1)}" r="4" fill="#2563eb" stroke="#fff" stroke-width="2" />
                    <circle cx="${x}" cy="${yAt(p.active).toFixed(1)}" r="4" fill="#16a34a" stroke="#fff" stroke-width="2" />
                    <circle cx="${x}" cy="${yAt(p.inactive).toFixed(1)}" r="4" fill="#dc2626" stroke="#fff" stroke-width="2" />
                `;
            })
            .join("");

        const stepW = points.length > 1 ? plotW / (points.length - 1) : plotW;
        const hoverBands = points
            .map((p, idx) => {
                const startX = idx === 0
                    ? padLeft - 12
                    : xAt(idx) - stepW / 2;
                const endX = idx === points.length - 1
                    ? padLeft + plotW + 12
                    : xAt(idx) + stepW / 2;
                return `
                    <rect
                        class="chart-hover-band"
                        data-idx="${idx}"
                        x="${startX.toFixed(1)}"
                        y="${padTop}"
                        width="${Math.max(10, endX - startX).toFixed(1)}"
                        height="${plotH}"
                    />
                `;
            })
            .join("");

        wrap.innerHTML = `
            <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="User activity trend graph">
                <defs>
                    <linearGradient id="totalUsersGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stop-color="#2563eb" stop-opacity="0.2" />
                        <stop offset="100%" stop-color="#2563eb" stop-opacity="0.01" />
                    </linearGradient>
                </defs>
                ${gridLines.join("")}
                <path d="${totalArea}" fill="url(#totalUsersGrad)" />
                <path d="${totalLine}" fill="none" stroke="#2563eb" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
                <path d="${activeLine}" fill="none" stroke="#16a34a" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
                <path d="${inactiveLine}" fill="none" stroke="#dc2626" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
                ${dots}
                ${xLabels}
                ${hoverBands}
            </svg>
        `;

        if (tooltip) {
            const card = wrap.closest(".chart-card");
            wrap.querySelectorAll(".chart-hover-band").forEach(band => {
                band.addEventListener("mouseenter", event => {
                    const idx = Number(band.dataset.idx);
                    const p = points[idx];
                    if (!p || !card) {
                        return;
                    }

                    tooltip.innerHTML = `
                        <div class="chart-tooltip-date">${escapeHTML(p.label)}</div>
                        <div class="chart-tooltip-row">
                            <span><i style="background:#2563eb"></i>Total</span>
                            <strong>${p.total}</strong>
                        </div>
                        <div class="chart-tooltip-row">
                            <span><i style="background:#16a34a"></i>Active</span>
                            <strong>${p.active}</strong>
                        </div>
                        <div class="chart-tooltip-row">
                            <span><i style="background:#dc2626"></i>Inactive</span>
                            <strong>${p.inactive}</strong>
                        </div>
                    `;

                    const cardRect = card.getBoundingClientRect();
                    tooltip.style.left = `${event.clientX - cardRect.left}px`;
                    tooltip.style.top = `${event.clientY - cardRect.top - 10}px`;
                    tooltip.hidden = false;
                });

                band.addEventListener("mousemove", event => {
                    if (!card) {
                        return;
                    }
                    const cardRect = card.getBoundingClientRect();
                    tooltip.style.left = `${event.clientX - cardRect.left}px`;
                    tooltip.style.top = `${event.clientY - cardRect.top - 10}px`;
                });

                band.addEventListener("mouseleave", () => {
                    tooltip.hidden = true;
                });
            });
        }
    }

    function renderUserDonutChart(stats) {
        const wrap = document.getElementById("userDonutChartWrap");
        if (!wrap) {
            return;
        }

        const radius = 68;
        const circumference = 2 * Math.PI * radius;

        const activeFrac = stats.total > 0 ? stats.active / stats.total : 0;
        const inactiveFrac = stats.total > 0 ? stats.inactive / stats.total : 0;

        const activeLen = activeFrac * circumference;
        const inactiveLen = inactiveFrac * circumference;

        wrap.innerHTML = `
            <svg viewBox="0 0 180 180" role="img" aria-label="Active versus inactive users breakdown">
                <circle
                    cx="90"
                    cy="90"
                    r="${radius}"
                    fill="none"
                    stroke="#f3f4f6"
                    stroke-width="20"
                />
                ${
                    stats.inactive > 0
                        ? `<circle
                            cx="90"
                            cy="90"
                            r="${radius}"
                            fill="none"
                            stroke="#dc2626"
                            stroke-width="20"
                            stroke-dasharray="${inactiveLen.toFixed(2)} ${circumference.toFixed(2)}"
                            stroke-dashoffset="${(-activeLen).toFixed(2)}"
                            transform="rotate(-90 90 90)"
                        />`
                        : ""
                }
                ${
                    stats.active > 0
                        ? `<circle
                            cx="90"
                            cy="90"
                            r="${radius}"
                            fill="none"
                            stroke="#16a34a"
                            stroke-width="20"
                            stroke-dasharray="${activeLen.toFixed(2)} ${circumference.toFixed(2)}"
                            stroke-dashoffset="0"
                            transform="rotate(-90 90 90)"
                        />`
                        : ""
                }
                <text class="donut-center-value" x="90" y="88" text-anchor="middle">${stats.total}</text>
                <text class="donut-center-label" x="90" y="108" text-anchor="middle">Total Users</text>
            </svg>
        `;

        const donutActive = document.getElementById("donutActiveLabel");
        const donutInactive = document.getElementById("donutInactiveLabel");
        const donutTotal = document.getElementById("donutTotalLabel");

        if (donutActive) {
            donutActive.textContent = `${stats.active} (${stats.activePct}%)`;
        }
        if (donutInactive) {
            donutInactive.textContent = `${stats.inactive} (${stats.inactivePct}%)`;
        }
        if (donutTotal) {
            donutTotal.textContent = String(stats.total);
        }
    }

    function renderUserAnalytics(users, rangeDays = 30) {
        const nowMs = Date.now();
        const stats = getUserStatsForWindow(users, rangeDays, nowMs);
        const subtitle = document.getElementById("userAnalyticsSubtitle");

        if (subtitle) {
            subtitle.textContent =
                `Total, active, and inactive users based on last active date (last ${rangeDays} days)`;
        }

        const totalEl = document.getElementById("analyticsTotalUsers");
        const activeEl = document.getElementById("analyticsActiveUsers");
        const inactiveEl = document.getElementById("analyticsInactiveUsers");
        const activePctEl = document.getElementById("analyticsActivePct");
        const inactivePctEl = document.getElementById("analyticsInactivePct");

        if (totalEl) {
            totalEl.textContent = String(stats.total);
        }
        if (activeEl) {
            activeEl.textContent = String(stats.active);
        }
        if (inactiveEl) {
            inactiveEl.textContent = String(stats.inactive);
        }
        if (activePctEl) {
            activePctEl.textContent = `${stats.activePct}%`;
        }
        if (inactivePctEl) {
            inactivePctEl.textContent = `${stats.inactivePct}%`;
        }

        const trendPoints = buildUserTrendSeries(users, rangeDays, nowMs);
        renderUserTrendChart(trendPoints);
        renderUserDonutChart(stats);
    }


    /* =====================================================
       USERS
    ====================================================== */

    function renderUsers(users) {

        const body =
            document.getElementById(
                "usersTable"
            );


        if (!users.length) {

            body.innerHTML = `
                <tr class="empty-row">
                    <td colspan="7">
                        No users found.
                    </td>
                </tr>
            `;

            return;
        }


        body.innerHTML =
            users.map(user => {
                const userId = String(user._id || user.id || "");
                const status = String(user.accountStatus || "active").toLowerCase();
                const displayName = user.name || user.username || user.phone || "-";
                const statusLabel =
                    status === "blocked"
                        ? "Blocked"
                        : status === "suspended"
                        ? "Suspended"
                        : "Active";
                const reason =
                    status === "blocked"
                        ? user.blockedReason || ""
                        : status === "suspended"
                        ? user.suspendedReason || ""
                        : "";

                const actionButtons = [];
                if (status === "active") {
                    actionButtons.push(`
                        <button type="button" class="user-act-btn suspend" data-action="suspend" data-user-id="${escapeHTML(userId)}" data-user-label="${escapeHTML(user.phone || displayName)}">
                            Suspend
                        </button>
                    `);
                    actionButtons.push(`
                        <button type="button" class="user-act-btn block" data-action="block" data-user-id="${escapeHTML(userId)}" data-user-label="${escapeHTML(user.phone || displayName)}">
                            Block
                        </button>
                    `);
                } else if (status === "suspended") {
                    actionButtons.push(`
                        <button type="button" class="user-act-btn restore" data-action="restore" data-user-id="${escapeHTML(userId)}" data-user-label="${escapeHTML(user.phone || displayName)}">
                            Unsuspend
                        </button>
                    `);
                    actionButtons.push(`
                        <button type="button" class="user-act-btn block" data-action="block" data-user-id="${escapeHTML(userId)}" data-user-label="${escapeHTML(user.phone || displayName)}">
                            Block
                        </button>
                    `);
                } else if (status === "blocked") {
                    actionButtons.push(`
                        <button type="button" class="user-act-btn restore" data-action="restore" data-user-id="${escapeHTML(userId)}" data-user-label="${escapeHTML(user.phone || displayName)}">
                            Unblock
                        </button>
                    `);
                }

                actionButtons.push(`
                    <button type="button" class="user-act-btn remove" data-action="remove" data-user-id="${escapeHTML(userId)}" data-user-label="${escapeHTML(user.phone || displayName)}">
                        Remove
                    </button>
                `);

                return `
                <tr>

                    <td class="name-cell">
                        ${escapeHTML(
                            user.name ||
                            user.username ||
                            "-"
                        )}
                    </td>

                    <td class="phone">
                        ${escapeHTML(
                            user.phone ||
                            "-"
                        )}
                    </td>

                    <td>
                        ${escapeHTML(
                            user.email ||
                            "-"
                        )}
                    </td>

                    <td>
                        <span class="badge">
                            ${escapeHTML(
                                user.role ||
                                "-"
                            )}
                        </span>
                    </td>

                    <td>
                        ${escapeHTML(
                            formatDate(
                                user.createdAt
                            )
                        )}
                    </td>

                    <td>
                        <span class="user-status-pill ${escapeHTML(status)}">
                            ${escapeHTML(statusLabel)}
                        </span>
                        ${
                            reason
                                ? `<div class="user-status-reason">${escapeHTML(reason)}</div>`
                                : ""
                        }
                    </td>

                    <td>
                        <div class="user-actions-cell">
                            ${actionButtons.join("")}
                        </div>
                    </td>

                </tr>
            `;
            }).join("");
    }

    //function rendeer account 
    function renderAccounts(accounts) {

    const body =
        document.getElementById(
            "accountsTable"
        );

    const count =
        document.getElementById(
            "accountsSectionCount"
        );


    if (count) {
        count.textContent =
            accounts.length;
    }


    if (!accounts.length) {

        body.innerHTML = `
            <tr class="empty-row">

                <td colspan="5">
                    No account details found.
                </td>

            </tr>
        `;

        return;
    }


    body.innerHTML =
        accounts.map(account => `

            <tr>

                <td class="id-text">
                    ${escapeHTML(
                        account.userId || "-"
                    )}
                </td>

                <td class="phone">
                    ${escapeHTML(
                        account.phone || "-"
                    )}
                </td>

                <td>

                    <span class="badge">

                        ${
                            account.emailVerified
                                ? "Verified"
                                : "Not Verified"
                        }

                    </span>

                </td>

                <td>

                    <span class="badge">

                        ${escapeHTML(
                            account.role || "-"
                        )}

                    </span>

                </td>

                <td>
                    ${escapeHTML(
                        formatDate(
                            account.createdAt
                        )
                    )}
                </td>

            </tr>

        `).join("");
}

    /* =====================================================
       PROFILES
    ====================================================== */

function renderProfiles(profiles) {

    const body =
        document.getElementById(
            "profilesTable"
        );

    if (!body) {
        return;
    }

    if (!profiles.length) {

        body.innerHTML = `
            <tr class="empty-row">
                <td colspan="6">
                    No profiles found.
                </td>
            </tr>
        `;

        return;
    }

    body.innerHTML =
        profiles.map(profile => {

            const verified =
                profile.verified === true;

            const profileId =
                profile._id || "";

            return `
                <tr>

                    <!-- NAME -->
                    <td class="name-cell">
                        ${escapeHTML(
                            profile.name ||
                            profile.userName ||
                            "-"
                        )}
                    </td>

                    <!-- PHONE -->
                    <td class="phone">
                        ${escapeHTML(
                            profile.phone ||
                            "-"
                        )}
                    </td>

                    <!-- ROLE -->
                    <td>
                        <span class="badge">
                            ${escapeHTML(
                                profile.role ||
                                "-"
                            )}
                        </span>
                    </td>

                    <!-- PROFILE ID -->
                    <td class="id-text">
                        ${escapeHTML(
                            profileId ||
                            "-"
                        )}
                    </td>

                    <!-- VERIFIED -->
                    <td>
                        <button
                            type="button"
                            class="profile-verified-toggle ${
                                verified
                                    ? "is-verified"
                                    : "is-unverified"
                            }"
                            data-profile-id="${escapeHTML(
                                profileId
                            )}"
                            data-verified="${verified}"
                            onclick="toggleProfileVerified(
                                '${profileId}',
                                ${verified}
                            )"
                        >
                            <i class="fa-solid ${
                                verified
                                    ? "fa-circle-check"
                                    : "fa-circle-xmark"
                            }"></i>

                            <span>
                                ${
                                    verified
                                        ? "Verified"
                                        : "Not Verified"
                                }
                            </span>
                        </button>
                    </td>

                    <!-- CREATED -->
                    <td>
                        ${escapeHTML(
                            formatDate(
                                profile.createdAt
                            )
                        )}
                    </td>

                </tr>
            `;

        }).join("");
}

async function toggleProfileVerified(
    profileId,
    currentVerified
) {

    if (!profileId) {
        alert(
            "Profile ID is missing."
        );

        return;
    }

    const token =
        getToken();

    if (!token) {
        alert(
            "Your BuildSkil login session is missing."
        );

        return;
    }

    /*
     * Toggle:
     *
     * true  -> false
     * false -> true
     */

    const newVerified =
        currentVerified !== true;

    const button =
        document.querySelector(
            `.profile-verified-toggle[data-profile-id="${CSS.escape(
                profileId
            )}"]`
        );

    if (button) {
        button.disabled = true;
        button.classList.add(
            "updating"
        );
    }

    try {

        const response =
            await fetch(
                `${API_BASE}/admin/profiles/${encodeURIComponent(
                    profileId
                )}/verified`,
                {
                    method: "PATCH",

                    headers: {
                        "Content-Type":
                            "application/json",

                        Accept:
                            "application/json",

                        Authorization:
                            `Bearer ${token}`,

                        "x-admin-dob-token":
                            getAdminDobToken()
                    },

                    body: JSON.stringify({
                        verified:
                            newVerified
                    })
                }
            );

        let data = {};

        try {

            data =
                await response.json();

        } catch {
            data = {};
        }

        if (!response.ok) {

            throw new Error(
                data?.message ||
                "Unable to update profile verification."
            );
        }

        /*
         * Update the button immediately
         */

        if (button) {

            button.dataset.verified =
                String(newVerified);

            button.classList.toggle(
                "is-verified",
                newVerified
            );

            button.classList.toggle(
                "is-unverified",
                !newVerified
            );

            button.innerHTML = `
                <i class="fa-solid ${
                    newVerified
                        ? "fa-circle-check"
                        : "fa-circle-xmark"
                }"></i>

                <span>
                    ${
                        newVerified
                            ? "Verified"
                            : "Not Verified"
                    }
                </span>
            `;
        }

       // console.log( "Profile verification updated:", data?.profile );

    } catch (error) {

        console.error(
            "Profile verification update error:",
            error
        );

        alert(
            error?.message ||
            "Unable to update profile verification."
        );

    } finally {

        if (button) {
            button.disabled = false;
            button.classList.remove(
                "updating"
            );
        }
    }
}
    /* =====================================================
       PROJECTS
    ====================================================== */

    function renderProjects(projects) {

        const body =
            document.getElementById(
                "projectsTable"
            );


        if (!projects.length) {

            body.innerHTML = `
                <tr class="empty-row">
                    <td colspan="4">
                        No projects found.
                    </td>
                </tr>
            `;

            return;
        }


        body.innerHTML =
            projects.map(project => `

                <tr>

                    <td class="name-cell">
                        ${escapeHTML(
                            project.name ||
                            project.title ||
                            "-"
                        )}
                    </td>

                    <td>
                        ${escapeHTML(
                            project.location ||
                            "-"
                        )}
                    </td>

                    <td class="id-text">
                        ${escapeHTML(
                            project.owner ||
                            project.createdBy ||
                            project.user ||
                            "-"
                        )}
                    </td>

                    <td>
                        ${escapeHTML(
                            formatDate(
                                project.createdAt
                            )
                        )}
                    </td>

                </tr>

            `).join("");
    }

/* =====================================================
   ISSUES
====================================================== */

async function loadIssues() {

    const token = getToken();

    if (!token) {
        return;
    }

    const table =
        document.getElementById("issuesTable");

    if (!table) {
        return;
    }

    table.innerHTML = `
        <tr class="empty-row">
            <td colspan="7">
                <i class="fa-solid fa-spinner fa-spin"></i>
                Loading issues...
            </td>
        </tr>
    `;


    try {

        const response = await fetch(
            `${API_BASE}/issues`,
            {
                method: "GET",

                headers: {
                    Accept: "application/json",
                    Authorization:
                        `Bearer ${token}`
                }
            }
        );


        let data = {};

        try {
            data = await response.json();
        } catch {
            data = {};
        }


        if (response.status === 401) {

            throw new Error(
                data.message ||
                "Your login session is invalid or expired."
            );

        }


        if (!response.ok) {

            throw new Error(
                data.message ||
                "Unable to load reported issues."
            );

        }


        const issues =
            Array.isArray(data.issues)
                ? data.issues
                : [];


        renderIssues(issues);

    } catch (error) {

        console.error(
            "Issues load error:",
            error
        );

        table.innerHTML = `
            <tr class="empty-row">
                <td colspan="7">
                    ${escapeHTML(
                        error.message ||
                        "Unable to load issues."
                    )}
                </td>
            </tr>
        `;

    }

}
function renderIssues(issues) {

    const table =
        document.getElementById(
            "issuesTable"
        );

    const count =
        document.getElementById(
            "issuesSectionCount"
        );


    if (!table) {
        return;
    }


    if (count) {
        count.textContent =
            issues.length;
    }


    if (!issues.length) {

        table.innerHTML = `
            <tr class="empty-row">
                <td colspan="7">
                    No reported issues found.
                </td>
            </tr>
        `;

        return;
    }


    table.innerHTML = issues.map(issue => {

        const user =
            issue.user || {};


        const issueTitle =
            issue.issueType === "other" &&
            issue.otherProblem
                ? issue.otherProblem
                : issue.issueType || "-";


        const status =
            issue.status || "open";


        return `

            <tr>

                <td class="name-cell">
                    ${escapeHTML(
                        user.name ||
                        user.username ||
                        "-"
                    )}
                </td>


                <td class="phone">
                    ${escapeHTML(
                        user.phone || "-"
                    )}
                </td>


                <td>
                    ${escapeHTML(
                        issueTitle
                    )}
                </td>


                <td class="issue-description-cell">
                    ${escapeHTML(
                        issue.description || "-"
                    )}
                </td>


                <td>

                    <select
                        class="issue-status-select"
                        data-id="${escapeHTML(issue._id)}"
                        onchange="changeIssueStatus(this)"
                    >

                        <option
                            value="open"
                            ${status === "open" ? "selected" : ""}
                        >
                            Open
                        </option>

                        <option
                            value="in-progress"
                            ${status === "in-progress" ? "selected" : ""}
                        >
                            In Progress
                        </option>

                        <option
                            value="resolved"
                            ${status === "resolved" ? "selected" : ""}
                        >
                            Resolved
                        </option>

                        <option
                            value="closed"
                            ${status === "closed" ? "selected" : ""}
                        >
                            Closed
                        </option>

                    </select>

                    <br>

                    <span
                        class="issue-status ${escapeHTML(status)}"
                    >
                        ${escapeHTML(
                            formatIssueStatus(status)
                        )}
                    </span>

                </td>


                <td>
                    ${escapeHTML(
                        formatDate(
                            issue.createdAt
                        )
                    )}
                </td>


                <td>

                    <div class="issue-action-wrap">

                        <button
                            type="button"
                            class="issue-action-btn"
                            title="Reply"
                            onclick="replyToIssue('${issue._id}')"
                        >
                            <i class="fa-solid fa-comment"></i>
                        </button>


                        <button
                            type="button"
                            class="issue-action-btn delete"
                            title="Delete"
                            onclick="deleteIssue('${issue._id}')"
                        >
                            <i class="fa-solid fa-trash"></i>
                        </button>

                    </div>

                </td>

            </tr>

        `;

    }).join("");

}
function formatIssueStatus(status) {

    switch (status) {

        case "open":
            return "Open";

        case "in-progress":
            return "In Progress";

        case "resolved":
            return "Resolved";

        case "closed":
            return "Closed";

        default:
            return "Open";

    }

}
async function changeIssueStatus(selectElement) {

    const issueId =
        selectElement.dataset.id;

    const status =
        selectElement.value;

    const token =
        getToken();


    if (!issueId || !token) {
        return;
    }


    selectElement.disabled = true;


    try {

        const response =
            await fetch(
                `${API_BASE}/issues/${encodeURIComponent(issueId)}`,
                {
                    method: "PATCH",

                    headers: {
                        "Content-Type":
                            "application/json",

                        Accept:
                            "application/json",

                        Authorization:
                            `Bearer ${token}`,

                        "x-admin-dob-token":
                            getAdminDobToken()
                    },

                    body: JSON.stringify({
                        status: status
                    })
                }
            );


        let data = {};

        try {
            data = await response.json();
        } catch {
            data = {};
        }


        if (!response.ok) {

            throw new Error(
                data.message ||
                "Unable to update issue."
            );

        }


        //console.log(  "Issue updated:",  data.issue);


        await loadIssues();


    } catch (error) {

        console.error(
            "Issue update error:",
            error
        );

        alert(
            error.message ||
            "Unable to update issue."
        );

        await loadIssues();

    } finally {

        selectElement.disabled = false;

    }

}
async function deleteIssue(issueId) {

    if (!issueId) {
        return;
    }


    const confirmed =
        confirm(
            "Are you sure you want to delete this issue?"
        );


    if (!confirmed) {
        return;
    }


    const token =
        getToken();


    if (!token) {

        alert(
            "Your login session is missing."
        );

        return;

    }


    try {

        const response =
            await fetch(
                `${API_BASE}/issues/${encodeURIComponent(issueId)}`,
                {
                    method: "DELETE",

                    headers: {
                        Accept:
                            "application/json",

                        Authorization:
                            `Bearer ${token}`
                    }
                }
            );


        let data = {};

        try {
            data = await response.json();
        } catch {
            data = {};
        }


        if (!response.ok) {

            throw new Error(
                data.message ||
                "Unable to delete issue."
            );

        }


        await loadIssues();


    } catch (error) {

        console.error(
            "Issue delete error:",
            error
        );

        alert(
            error.message ||
            "Unable to delete issue."
        );

    }

}
async function replyToIssue(issueId) {

    if (!issueId) {
        return;
    }


    const comment =
        prompt(
            "Enter admin response:"
        );


    if (comment === null) {
        return;
    }


    const cleanedComment =
        comment.trim();


    if (!cleanedComment) {

        alert(
            "Please enter a response."
        );

        return;

    }


    const token =
        getToken();


    if (!token) {

        alert(
            "Your login session is missing."
        );

        return;

    }


    try {

        const response =
            await fetch(
                `${API_BASE}/issues/${encodeURIComponent(issueId)}`,
                {
                    method: "PATCH",

                    headers: {
                        "Content-Type":
                            "application/json",

                        Accept:
                            "application/json",

                        Authorization:
                            `Bearer ${token}`,

                        "x-admin-dob-token":
                            getAdminDobToken()
                    },

                    body: JSON.stringify({
                        adminComment:
                            cleanedComment
                    })
                }
            );


        let data = {};

        try {
            data = await response.json();
        } catch {
            data = {};
        }


        if (!response.ok) {

            throw new Error(
                data.message ||
                "Unable to send admin response."
            );

        }


        await loadIssues();


    } catch (error) {

        console.error(
            "Issue reply error:",
            error
        );

        alert(
            error.message ||
            "Unable to send response."
        );

    }

}
    /* =====================================================
       BUTTON EVENTS
    ====================================================== */

    document
        .getElementById(
            "backAccountBtn"
        )
        .addEventListener(
            "click",
            function () {

                window.location.href =
                    "../../screen/account.html";
            }
        );


    document
        .getElementById(
            "logoutAdminBtn"
        )
        .addEventListener(
            "click",
            function () {

                /*
                    Only remove the normal BuildSkil
                    login token if you actually want
                    logout to log the user out of the
                    whole application.
                localStorage.removeItem(TOKEN_KEY);*/
                try {
                    sessionStorage.removeItem(ADMIN_DOB_TOKEN_KEY);
                } catch {}
                window.location.href =
                    "../../screen/account.html";
            }
        );


    document
        .getElementById(
            "retryBtn"
        )
        .addEventListener(
            "click",
            function () {

                loadAdminDashboard();
            }
        );


    document
        .querySelectorAll(".chart-range-btn")
        .forEach(button => {
            button.addEventListener("click", function () {
                const days = Number(button.dataset.range);
                if (!Number.isFinite(days) || days <= 0) {
                    return;
                }
                currentUserRangeDays = days;
                document
                    .querySelectorAll(".chart-range-btn")
                    .forEach(btn => btn.classList.toggle("active", btn === button));
                renderUserAnalytics(cachedUsers, currentUserRangeDays);
            });
        });


    /* =====================================================
       START
    ====================================================== */

    loadAdminDashboard();
   loadIssues();


/* =====================================================
   SCHEDULED MAINTENANCE BREAK CONTROLS
====================================================== */

const maintenanceToggle = document.getElementById("maintenanceToggle");
const maintenanceForm = document.getElementById("maintenanceForm");
const maintenanceStartInput = document.getElementById("maintenanceStartInput");
const maintenanceEndInput = document.getElementById("maintenanceEndInput");
const maintenanceTitleInput = document.getElementById("maintenanceTitleInput");
const maintenanceMessageInput = document.getElementById("maintenanceMessageInput");
const maintenanceStatusPill = document.getElementById("maintenanceStatusPill");
const maintenanceCountdownBox = document.getElementById("maintenanceCountdownBox");
const maintenanceCountdownLabel = document.getElementById("maintenanceCountdownLabel");
const maintenanceCountdownValue = document.getElementById("maintenanceCountdownValue");
const maintenanceFeedback = document.getElementById("maintenanceFeedback");
const saveMaintenanceBtn = document.getElementById("saveMaintenanceBtn");
const disableMaintenanceBtn = document.getElementById("disableMaintenanceBtn");

let adminMaintState = null;
let adminMaintTimer = null;

function toDateTimeLocalValue(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const pad = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatMaintDuration(totalSec) {
    const sec = Math.max(0, Math.floor(totalSec));
    const days = Math.floor(sec / 86400);
    const hrs = Math.floor((sec % 86400) / 3600);
    const mins = Math.floor((sec % 3600) / 60);
    const rem = sec % 60;
    const pad = n => String(n).padStart(2, "0");
    return days > 0
        ? `${days}d ${pad(hrs)}h ${pad(mins)}m ${pad(rem)}s`
        : `${pad(hrs)}h ${pad(mins)}m ${pad(rem)}s`;
}

function showMaintFeedback(text, kind) {
    if (!maintenanceFeedback) return;
    maintenanceFeedback.textContent = text;
    maintenanceFeedback.className = `maint-feedback ${kind || "success"}`;
    maintenanceFeedback.hidden = false;
}

function hideMaintFeedback() {
    if (!maintenanceFeedback) return;
    maintenanceFeedback.hidden = true;
}

function updateAdminMaintCountdown() {
    if (!adminMaintState || !adminMaintState.enabled || !maintenanceCountdownBox) {
        if (maintenanceCountdownBox) maintenanceCountdownBox.hidden = true;
        return;
    }

    const now = Date.now();
    const startMs = adminMaintState.startTime ? new Date(adminMaintState.startTime).getTime() : null;
    const endMs = adminMaintState.endTime ? new Date(adminMaintState.endTime).getTime() : null;

    if (startMs && now < startMs) {
        maintenanceStatusPill.className = "maint-status-pill upcoming";
        maintenanceStatusPill.textContent = "UPCOMING";
        maintenanceCountdownBox.className = "maint-countdown-box";
        maintenanceCountdownBox.hidden = false;
        maintenanceCountdownLabel.textContent = "Maintenance starts in";
        maintenanceCountdownValue.textContent = formatMaintDuration((startMs - now) / 1000);
    } else if (startMs && endMs && now >= startMs && now < endMs) {
        maintenanceStatusPill.className = "maint-status-pill active";
        maintenanceStatusPill.textContent = "ACTIVE NOW";
        maintenanceCountdownBox.className = "maint-countdown-box active";
        maintenanceCountdownBox.hidden = false;
        maintenanceCountdownLabel.textContent = "Maintenance ends in";
        maintenanceCountdownValue.textContent = formatMaintDuration((endMs - now) / 1000);
    } else if (endMs && now >= endMs) {
        maintenanceStatusPill.className = "maint-status-pill ended";
        maintenanceStatusPill.textContent = "ENDED";
        maintenanceCountdownBox.hidden = true;
    } else {
        maintenanceCountdownBox.hidden = true;
    }
}

function renderAdminMaintenance(maint) {
    adminMaintState = maint || null;
    const enabled = Boolean(maint?.enabled);
    const state = maint?.state || "off";

    if (maintenanceToggle) maintenanceToggle.checked = enabled;
    if (maintenanceForm) maintenanceForm.hidden = !enabled;
    if (maintenanceStatusPill) {
        maintenanceStatusPill.className = `maint-status-pill ${state}`;
        maintenanceStatusPill.textContent =
            state === "active"
                ? "ACTIVE NOW"
                : state === "upcoming"
                ? "UPCOMING"
                : state === "ended"
                ? "ENDED"
                : "OFF";
    }

    if (maintenanceStartInput && maint?.startTime) {
        maintenanceStartInput.value = toDateTimeLocalValue(maint.startTime);
    } else if (maintenanceStartInput && !maintenanceStartInput.value) {
        const soon = new Date(Date.now() + 30 * 60 * 1000);
        maintenanceStartInput.value = toDateTimeLocalValue(soon.toISOString());
    }

    if (maintenanceEndInput && maint?.endTime) {
        maintenanceEndInput.value = toDateTimeLocalValue(maint.endTime);
    } else if (maintenanceEndInput && !maintenanceEndInput.value) {
        const later = new Date(Date.now() + 90 * 60 * 1000);
        maintenanceEndInput.value = toDateTimeLocalValue(later.toISOString());
    }

    if (maintenanceTitleInput) {
        maintenanceTitleInput.value = maint?.title || "Scheduled Maintenance Break";
    }
    if (maintenanceMessageInput) {
        maintenanceMessageInput.value =
            maint?.message ||
            "We are performing a scheduled update to improve BuildSkil. Please save and close your work before maintenance begins. Thank you for your patience.";
    }

    if (adminMaintTimer) clearInterval(adminMaintTimer);
    updateAdminMaintCountdown();
    if (enabled) {
        adminMaintTimer = setInterval(updateAdminMaintCountdown, 1000);
    }
}

async function loadAdminMaintenance() {
    const token = getToken();
    const dobToken = getAdminDobToken();
    if (!token || !dobToken) return;

    try {
        const res = await fetch(`${API_BASE}/admin/maintenance`, {
            headers: {
                Authorization: `Bearer ${token}`,
                "x-admin-dob-token": dobToken,
            },
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.maintenance) {
            renderAdminMaintenance(data.maintenance);
        }
    } catch (err) {
        console.error("LOAD MAINTENANCE ERROR:", err);
    }
}

async function saveAdminMaintenance(payload) {
    const token = getToken();
    const dobToken = getAdminDobToken();
    if (!token || !dobToken) {
        showMaintFeedback("Admin verification expired. Please re-verify from Account.", "error");
        return;
    }

    if (saveMaintenanceBtn) saveMaintenanceBtn.disabled = true;
    hideMaintFeedback();

    try {
        const res = await fetch(`${API_BASE}/admin/maintenance`, {
            method: "PUT",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
                "x-admin-dob-token": dobToken,
            },
            body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showMaintFeedback(data?.message || "Failed to save maintenance settings.", "error");
            return;
        }
        renderAdminMaintenance(data.maintenance);
        showMaintFeedback(data?.message || "Maintenance settings saved.", "success");
    } catch (err) {
        console.error("SAVE MAINTENANCE ERROR:", err);
        showMaintFeedback("Unable to connect to server.", "error");
    } finally {
        if (saveMaintenanceBtn) saveMaintenanceBtn.disabled = false;
    }
}

maintenanceToggle?.addEventListener("change", () => {
    hideMaintFeedback();
    if (maintenanceToggle.checked) {
        if (maintenanceForm) maintenanceForm.hidden = false;
        if (!maintenanceStartInput.value) {
            maintenanceStartInput.value = toDateTimeLocalValue(
                new Date(Date.now() + 30 * 60 * 1000).toISOString()
            );
        }
        if (!maintenanceEndInput.value) {
            maintenanceEndInput.value = toDateTimeLocalValue(
                new Date(Date.now() + 90 * 60 * 1000).toISOString()
            );
        }
    } else {
        if (maintenanceForm) maintenanceForm.hidden = true;
        saveAdminMaintenance({
            enabled: false,
            title: maintenanceTitleInput?.value?.trim(),
            message: maintenanceMessageInput?.value?.trim(),
        });
    }
});

maintenanceForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const startVal = maintenanceStartInput?.value;
    const endVal = maintenanceEndInput?.value;
    if (!startVal || !endVal) {
        showMaintFeedback("Please select both start and end date/time.", "error");
        return;
    }
    const startDate = new Date(startVal);
    const endDate = new Date(endVal);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
        showMaintFeedback("Invalid date or time selected.", "error");
        return;
    }
    if (endDate.getTime() <= startDate.getTime()) {
        showMaintFeedback("End time must be after start time.", "error");
        return;
    }

    saveAdminMaintenance({
        enabled: true,
        startTime: startDate.toISOString(),
        endTime: endDate.toISOString(),
        title: maintenanceTitleInput?.value?.trim(),
        message: maintenanceMessageInput?.value?.trim(),
    });
});

disableMaintenanceBtn?.addEventListener("click", () => {
    if (maintenanceToggle) maintenanceToggle.checked = false;
    if (maintenanceForm) maintenanceForm.hidden = true;
    saveAdminMaintenance({
        enabled: false,
        title: maintenanceTitleInput?.value?.trim(),
        message: maintenanceMessageInput?.value?.trim(),
    });
});


/* =====================================================
   ADMIN USER ACTIONS: SUSPEND / BLOCK / RESTORE / REMOVE
====================================================== */

const usersTableBody = document.getElementById("usersTable");
const suspendUserModal = document.getElementById("suspendUserModal");
const suspendUserForm = document.getElementById("suspendUserForm");
const suspendReasonInput = document.getElementById("suspendReasonInput");
const suspendModalUserText = document.getElementById("suspendModalUserText");
const suspendModalError = document.getElementById("suspendModalError");
const suspendModalSubmitBtn = document.getElementById("suspendModalSubmitBtn");
const suspendModalCloseBtn = document.getElementById("suspendModalCloseBtn");
const suspendModalCancelBtn = document.getElementById("suspendModalCancelBtn");

let pendingSuspendUserId = null;

function openSuspendModal(userId, userLabel) {
    pendingSuspendUserId = userId;
    if (suspendModalUserText) {
        suspendModalUserText.textContent = `Provide a reason for suspending ${userLabel || "this account"}. Active login sessions will be signed out immediately.`;
    }
    if (suspendReasonInput) suspendReasonInput.value = "";
    if (suspendModalError) suspendModalError.hidden = true;
    if (suspendUserModal) suspendUserModal.hidden = false;
    setTimeout(() => suspendReasonInput?.focus(), 40);
}

function closeSuspendModal() {
    pendingSuspendUserId = null;
    if (suspendUserModal) suspendUserModal.hidden = true;
    if (suspendModalError) suspendModalError.hidden = true;
}

suspendModalCloseBtn?.addEventListener("click", closeSuspendModal);
suspendModalCancelBtn?.addEventListener("click", closeSuspendModal);
suspendUserModal?.addEventListener("click", (e) => {
    if (e.target === suspendUserModal) closeSuspendModal();
});

async function adminUserRequest(path, method, body) {
    const token = getToken();
    const dobToken = getAdminDobToken();

    if (!token || !dobToken) {
        alert("Admin verification expired. Please verify DOB again from Account.");
        return null;
    }

    const res = await fetch(`${API_BASE}${path}`, {
        method,
        headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            Authorization: `Bearer ${token}`,
            "x-admin-dob-token": dobToken,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new Error(data?.message || "Action failed.");
    }
    return data;
}

suspendUserForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!pendingSuspendUserId) return;

    const reason = String(suspendReasonInput?.value || "").trim();
    if (!reason) {
        if (suspendModalError) {
            suspendModalError.textContent = "Please enter a suspension reason.";
            suspendModalError.hidden = false;
        }
        return;
    }

    if (suspendModalSubmitBtn) {
        suspendModalSubmitBtn.disabled = true;
        suspendModalSubmitBtn.textContent = "Suspending...";
    }

    try {
        await adminUserRequest(
            `/admin/users/${encodeURIComponent(pendingSuspendUserId)}/suspend`,
            "PATCH",
            { reason }
        );
        closeSuspendModal();
        await loadAdminDashboard();
    } catch (error) {
        if (suspendModalError) {
            suspendModalError.textContent = error.message || "Could not suspend user.";
            suspendModalError.hidden = false;
        }
    } finally {
        if (suspendModalSubmitBtn) {
            suspendModalSubmitBtn.disabled = false;
            suspendModalSubmitBtn.textContent = "Suspend Account";
        }
    }
});

usersTableBody?.addEventListener("click", async (event) => {
    const btn = event.target.closest(".user-act-btn");
    if (!btn) return;

    const action = btn.dataset.action;
    const userId = btn.dataset.userId;
    const userLabel = btn.dataset.userLabel || "this user";
    if (!action || !userId) return;

    if (action === "suspend") {
        openSuspendModal(userId, userLabel);
        return;
    }

    if (action === "block") {
        const reasonInput = window.prompt(
            `Block ${userLabel}? Enter optional reason:`,
            "Blocked by admin"
        );
        if (reasonInput === null) return;

        btn.disabled = true;
        try {
            await adminUserRequest(
                `/admin/users/${encodeURIComponent(userId)}/block`,
                "PATCH",
                { reason: reasonInput.trim() || "Blocked by admin" }
            );
            await loadAdminDashboard();
        } catch (error) {
            alert(error.message || "Could not block user.");
            btn.disabled = false;
        }
        return;
    }

    if (action === "restore") {
        if (!window.confirm(`Restore ${userLabel} to active status?`)) return;

        btn.disabled = true;
        try {
            await adminUserRequest(
                `/admin/users/${encodeURIComponent(userId)}/restore`,
                "PATCH"
            );
            await loadAdminDashboard();
        } catch (error) {
            alert(error.message || "Could not restore user.");
            btn.disabled = false;
        }
        return;
    }

    if (action === "remove") {
        if (
            !window.confirm(
                `PERMANENTLY remove ${userLabel}? This will delete their login, account, profile, projects, and active sessions.`
            )
        ) {
            return;
        }

        btn.disabled = true;
        try {
            await adminUserRequest(
                `/admin/users/${encodeURIComponent(userId)}`,
                "DELETE"
            );
            await loadAdminDashboard();
        } catch (error) {
            alert(error.message || "Could not remove user.");
            btn.disabled = false;
        }
    }
});
