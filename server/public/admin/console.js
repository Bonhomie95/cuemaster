"use strict";
let token = "",
  editing = null,
  rows = [];
const $ = (id) => document.getElementById(id);
const message = (text) => {
  $("message").textContent = text;
};
function node(tag, text) {
  const n = document.createElement(tag);
  n.textContent = text;
  return n;
}
function button(text, action) {
  const n = node("button", text);
  n.type = "button";
  n.onclick = () => run(action, n);
  return n;
}
async function call(path, method = "GET", body) {
  const controller = new AbortController(),
    timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const r = await fetch("/admin" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    const data =
      r.status === 204
        ? null
        : await r.json().catch(() => ({
            error: "Request could not be completed. Please try again shortly.",
          }));
    if (!r.ok) {
      if (r.status === 401 && path != "/auth/login") signedOut();
      throw Error(data?.error || "Request failed");
    }
    return data;
  } finally {
    clearTimeout(timeout);
  }
}
async function run(action, control) {
  if (control) control.disabled = true;
  message("");
  try {
    await action();
  } catch (e) {
    message(
      e.name === "AbortError"
        ? "Request timed out. Refresh before retrying."
        : e.message,
    );
  } finally {
    if (control) control.disabled = false;
  }
}
function signedOut() {
  token = "";
  $("dashboard").hidden = true;
  $("password").hidden = true;
  $("login").hidden = false;
  $("logout").hidden = true;
}
$("login-form").onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    const form = e.target,
      data = Object.fromEntries(new FormData(form));
    const r = await call("/auth/login", "POST", data);
    token = r.token;
    form.reset();
    $("login").hidden = true;
    $("logout").hidden = false;
    if (r.admin.mustChangePassword) {
      $("password").hidden = false;
      return;
    }
    $("dashboard").hidden = false;
    await dashboard();
    await show("activity");
  }, e.submitter);
};
// Before the first owner exists, the console offers to create one instead of a sign-in.
run(async () => {
  if ((await call("/auth/setup")).needed) {
    $("login").hidden = true;
    $("setup").hidden = false;
  }
});
$("setup-form").onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    const { repeat, ...data } = Object.fromEntries(new FormData(e.target));
    if (data.password !== repeat)
      throw Error("The two passwords are different. Type them again.");
    await call("/auth/setup", "POST", data);
    e.target.reset();
    $("setup").hidden = true;
    $("login").hidden = false;
    $("login-form").elements.namedItem("username").value = data.username;
    message("Owner account created. Sign in with your new password.");
  }, e.submitter);
};
$("password-form").onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    await call(
      "/auth/password",
      "POST",
      Object.fromEntries(new FormData(e.target)),
    );
    e.target.reset();
    signedOut();
    message("Password changed. Sign in with your new password.");
  }, e.submitter);
};
$("logout").onclick = () =>
  run(async () => {
    try {
      await call("/auth/logout", "POST");
    } finally {
      signedOut();
    }
  });
async function dashboard() {
  const d = await call("/overview");
  $("overview").replaceChildren(
    ...[`${d.tournaments} tournaments`, `${d.openReports} open reports`].map(
      (t) => node("article", t),
    ),
  );
  await loadEvents();
}
async function show(page) {
  for (const id of [
    "activity",
    "tournaments",
    "players",
    "reports",
    "staff",
    "audit",
  ])
    $(id).hidden = id !== page;
  if (page === "activity") await loadActivity();
  if (page === "tournaments") await loadEvents();
  if (page === "players") await loadPlayers("");
  if (page === "reports") await loadReports();
  if (page === "staff") await loadStaff();
  if (page === "audit") await loadAudit();
}
for (const b of document.querySelectorAll("[data-page]"))
  b.onclick = () => run(() => show(b.dataset.page));
const who = (p) => p.name + (p.house ? " (house)" : "");
function ago(at) {
  const min = Math.round((Date.now() - new Date(at)) / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  if (min < 1440) return `${Math.round(min / 60)} h ago`;
  return new Date(at).toLocaleDateString();
}
function lines(id, texts, empty) {
  $(id).replaceChildren(
    ...(texts.length ? texts : [empty]).map((t) => node("li", t)),
  );
}
async function loadActivity() {
  const { players: p, live, recent } = await call("/activity");
  $("activity-cards").replaceChildren(
    ...[
      [p.total, "players"],
      [p.newToday, "new in the last 24 hours"],
      [p.activeToday, "active in the last 24 hours"],
      [p.activeWeek, "active in the last 7 days"],
      [live.tables.length, "tables in play"],
      [live.searching, "searching for an opponent"],
    ].map(([n, label]) => {
      const card = node("article", "");
      card.append(node("b", n.toLocaleString()), node("span", label));
      return card;
    }),
  );
  $("live-summary").textContent =
    `${live.connected} connected to online play · ${live.waitingRooms} friend ${live.waitingRooms === 1 ? "code" : "codes"} waiting`;
  lines(
    "live-list",
    live.tables.map(
      (t) =>
        `${t.players.map(who).join(" vs ")} · ${t.venue} · ${t.private ? "friends' table" : "online"}`,
    ),
    "Nobody is at a table right now.",
  );
  lines(
    "recent-list",
    recent.map((m) => {
      const won = m.players.find((x) => x.id === m.winner),
        lost = m.players.find((x) => x.id !== m.winner);
      const how = won
        ? `${who(won)} beat ${who(lost)}` +
          ({
            resign: ` (${who(lost)} resigned)`,
            idle: ` (${who(lost)} ran out of time)`,
            disconnect: ` (${who(lost)} left)`,
          }[m.reason] || "")
        : `${m.players.map(who).join(" vs ")}: no winner, both left`;
      return [how, m.venue, m.private && "friends' table", ago(m.endedAt)]
        .filter(Boolean)
        .join(" · ");
    }),
    "No finished matches yet.",
  );
  $("activity-time").textContent =
    `Updated ${new Date().toLocaleTimeString()}. Refreshes every 20 seconds.`;
}
// Only while Activity is on screen: a signed-out or background tab sends nothing.
setInterval(() => {
  if (
    token &&
    !$("dashboard").hidden &&
    !$("activity").hidden &&
    !document.hidden
  )
    run(loadActivity);
}, 20000);
function edit(event) {
  editing = event || null;
  const f = $("event-form");
  f.reset();
  $("event-title").textContent = event ? "Edit draft" : "New draft";
  if (event)
    for (const [key, value] of Object.entries(event)) {
      const field = f.elements.namedItem(key);
      if (!field) continue;
      field.value =
        key === "rules"
          ? value.join("\n")
          : key === "placements"
            ? (value || [])
                .map((p) => `${p.position}:${p.amount}:${p.rubies || 0}`)
                .join("\n")
            : ["startsAt", "endsAt"].includes(key)
              ? new Date(
                  new Date(value) - new Date(value).getTimezoneOffset() * 60000,
                )
                  .toISOString()
                  .slice(0, 16)
              : String(value);
    }
  f.hidden = false;
  f.scrollIntoView({ behavior: "smooth" });
}
$("new-event").onclick = () => edit(null);
$("cancel-edit").onclick = () => {
  $("event-form").hidden = true;
  editing = null;
};
async function loadEvents() {
  rows = await call("/tournaments");
  $("event-list").replaceChildren(
    ...rows.map((event) => {
      const card = node("article", "");
      card.append(
        node("h3", event.name),
        node(
          "p",
          `${event.status.toUpperCase()}${event.locked ? " · LOCKED" : ""} · level ${event.level} · ${event.registered}/${event.maxPlayers || "∞"} players`,
        ),
        node("p", event.prize),
        ...(event.startsAt && event.endsAt
          ? [
              node(
                "p",
                new Date(event.startsAt).toLocaleString() +
                  " – " +
                  new Date(event.endsAt).toLocaleString(),
              ),
            ]
          : []),
      );
      const actions = node("div", "");
      actions.className = "actions";
      if (event.status === "draft" || event.status === "announced")
        actions.append(button("Edit", () => edit(event)));
      if (event.status === "open")
        actions.append(
          button(event.locked ? "Unlock entries" : "Lock entries", async () => {
            const reason = prompt("Reason (at least 5 characters)");
            if (!reason) return;
            await call(`/tournaments/${event.id}/lock`, "POST", {
              locked: !event.locked,
              version: event.version,
              reason,
            });
            await loadEvents();
          }),
        );
      for (const status of event.status === "closed"
        ? []
        : event.status === "open"
          ? ["closed"]
          : ["announced", "open", "closed"])
        actions.append(
          button(
            status === "open"
              ? Date.parse(event.startsAt) > Date.now()
                ? "Publish schedule"
                : "Open registration"
              : status === "announced"
                ? "Announce"
                : "Close event",
            async () => {
              if (!confirm(`Set ${event.name} to ${status}?`)) return;
              await call(`/tournaments/${event.id}/status`, "POST", {
                status,
                version: event.version,
              });
              await loadEvents();
            },
          ),
        );
      actions.append(
        button("Audit history", async () => {
          const history = await call(`/tournaments/${event.id}/audit`);
          message(
            history
              .map((h) => `${h.at} · ${h.action} · ${h.actor}`)
              .join("\n") || "No changes recorded.",
          );
        }),
      );
      if (event.status === "closed" && event.placements?.length) {
        actions.append(
          button("Retry missing awards", async () => {
            const result = await call(
              "/tournaments/" + event.id + "/settle",
              "POST",
              {},
            );
            message("New awards credited: " + result.paid.length);
          }),
        );
      }
      if (event.status !== "open") {
        const remove = button("Delete", async () => {
          if (
            !confirm(
              `Permanently delete "${event.name}"? The deletion is recorded in the audit log.`,
            )
          )
            return;
          const reason = prompt("Reason for deleting (at least 5 characters)");
          if (!reason) return;
          await call(`/tournaments/${event.id}`, "DELETE", {
            version: event.version,
            reason,
          });
          await dashboard();
          message("Tournament deleted.");
        });
        remove.className = "danger";
        actions.append(remove);
      }
      card.append(actions);
      return card;
    }),
  );
}
$("event-form").onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    const d = Object.fromEntries(new FormData(e.target));
    const data = {
      ...d,
      level: Number(d.level),
      maxPlayers: Number(d.maxPlayers),
      reward: Number(d.reward),
      rules: d.rules
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean),
      placements: d.placements
        .split("\n")
        .filter((s) => s.trim())
        .map((s) => {
          if (!/^\d+:\d+(:\d+)?$/.test(s.trim()))
            throw Error("Enter each award as place:coins:rubies");
          const [position, amount, rubies = 0] = s
            .trim()
            .split(":")
            .map(Number);
          return { position, amount, rubies };
        }),
      startsAt: new Date(d.startsAt).toISOString(),
      endsAt: new Date(d.endsAt).toISOString(),
    };
    if (editing)
      await call("/tournaments/" + editing.id, "PATCH", {
        version: editing.version,
        data,
      });
    else await call("/tournaments", "POST", data);
    $("event-form").hidden = true;
    editing = null;
    await dashboard();
    message("Draft saved.");
  }, e.submitter);
};
$("player-search").onsubmit = (e) => {
  e.preventDefault();
  run(() => loadPlayers(new FormData(e.target).get("q")), e.submitter);
};
/** The newest 50 players, or those matching a name or player ID. */
async function loadPlayers(q) {
  const players = await call("/players?q=" + encodeURIComponent(q));
  $("player-list").replaceChildren(
    ...players.map((p) => {
      const n = node("article", "");
      n.append(
        node("h3", who(p)),
        node(
          "p",
          `${p.id} · joined ${p.createdAt ? new Date(p.createdAt).toLocaleDateString() : "unknown"} · last seen ${p.lastSeenAt ? ago(p.lastSeenAt) : "unknown"} · ${p.xp} XP · ${p.coins} coins · ${p.banned ? "Banned" : p.suspended ? "Suspended" : "Active"}`,
        ),
      );
      const patch = async (fields, done) => {
        const reason = prompt("Reason (at least 5 characters)");
        if (!reason) return;
        await call("/players/" + p.id, "PATCH", { ...fields, reason });
        message(done || "Player updated. Search again to refresh.");
      };
      if (!p.banned)
        n.append(
          button(p.suspended ? "Unsuspend" : "Suspend", () =>
            patch({ suspended: !p.suspended }),
          ),
        );
      n.append(
        button(p.banned ? "Unban" : "Ban", () => {
          if (
            p.banned ||
            confirm(
              `Ban ${p.name}? This is permanent until an administrator unbans them.`,
            )
          )
            void patch({ banned: !p.banned });
        }),
        button("Set coins / XP", () => {
          const coins = prompt("Coins", p.coins);
          if (coins === null) return;
          const xp = prompt("XP", p.xp);
          if (xp === null) return;
          void patch({ coins: Number(coins), xp: Number(xp) });
        }),
      );
      const remove = button("Delete account", async () => {
        if (!confirm(`Permanently delete ${p.name}? This cannot be undone.`))
          return;
        const reason = prompt("Reason (at least 5 characters)");
        if (!reason) return;
        await call("/players/" + p.id, "DELETE", { reason });
        n.remove();
        message("Player deleted.");
      });
      remove.className = "danger";
      n.append(
        remove,
        button("Change reported name", async () => {
          const name = prompt("Replacement name");
          if (!name) return;
          const reason = prompt("Moderation reason");
          if (!reason) return;
          await call("/players/" + p.id, "PATCH", { name, reason });
          message("Name updated.");
        }),
      );
      return n;
    }),
  );
}
async function loadReports() {
  const reports = await call("/reports");
  $("report-list").replaceChildren(
    ...reports.map((r) => {
      const n = node("article", "");
      n.append(
        node("h3", r.reason),
        node("p", `Player ${r.playerId} · ${r.details}`),
        button("Resolve report", async () => {
          const note = prompt("Resolution note");
          if (!note) return;
          await call("/reports/" + r._id + "/resolve", "POST", { note });
          await loadReports();
        }),
      );
      return n;
    }),
  );
  if (!reports.length) $("report-list").textContent = "No open reports.";
}
async function loadStaff() {
  const staff = await call("/staff");
  $("staff-list").replaceChildren(
    ...staff.map((a) => {
      const n = node("article", "");
      n.append(
        node("h3", a.name),
        node(
          "p",
          `${a.username} · ${a.role} · ${a.email || "Email not configured"} · ${a.disabled ? "Disabled" : "Active"}`,
        ),
      );
      if (a.role !== "owner")
        n.append(
          button(a.disabled ? "Enable staff" : "Disable staff", async () => {
            const reason = prompt(
              "Reason for access change (at least 5 characters)",
            );
            if (!reason) return;
            await call("/staff/" + a._id, "PATCH", {
              disabled: !a.disabled,
              reason,
            });
            await loadStaff();
          }),
        );
      return n;
    }),
  );
}

$("staff-form").onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    const result = await call(
      "/staff",
      "POST",
      Object.fromEntries(new FormData(e.target)),
    );
    e.target.reset();
    await loadStaff();
    message(
      `Temporary password (shown once): ${result.temporaryPassword}\n${result.message}`,
    );
  }, e.submitter);
};

async function loadAudit() {
  const rows = await call("/audit");
  $("audit-list").replaceChildren(
    ...rows.map((r) => {
      const n = node("article", "");
      n.append(
        node("h3", `${r.action} · ${r.event?.name || ""}`),
        node(
          "p",
          `${new Date(r.at).toLocaleString()} · ${r.actorName || r.actor}`,
        ),
        node("p", r.reason || ""),
      );
      return n;
    }),
  );
  if (!rows.length) $("audit-list").textContent = "No recorded deletions.";
}
