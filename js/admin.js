
import { requireRole, logoutUser, getAllUsers, setUserSuspended, getInternships, updateInternshipStatus, getApplications, getCachedExternalInternships } from "../js/data-service.js";

let STATE = { users: [], jobs: [], applications: [], externalJobs: [] };

requireRole("admin", async () => {
  // Wire up every button/tab FIRST — see student.js for why.
  wireNav();
  wireUserControls();
  wireModTabs();
  try {
    await loadAll();
    renderOverview();
  } catch (err) {
    console.error("Failed to load admin data:", err);
    SB.toast("Could not load platform data from Firestore: " + err.message, "error");
  }
});

document.getElementById("signOutBtn").addEventListener("click", async () => { await logoutUser(); window.location.href = "../auth.html"; });
function cap(s) { return String(s).replace(/\b\w/g, (c) => c.toUpperCase()); }

/* ---------- Data ---------- */
async function loadAll() {
  STATE.users = await getAllUsers();
  STATE.jobs = await getInternships();
  STATE.applications = await getApplications();
  const cached = await getCachedExternalInternships();
  STATE.externalJobs = cached ? cached.jobs : [];
}

/* ---------- Navigation ---------- */
function wireNav() {
  document.querySelectorAll("#mainNav .sb-nav-item").forEach((btn) => btn.addEventListener("click", () => showView(btn.dataset.view)));
}
const VIEW_META = {
  overview: { title: "Platform overview", subtitle: "Students, companies, and activity." },
  users: { title: "Manage users", subtitle: "USERS collection — every registered account." },
  moderation: { title: "Content moderation", subtitle: "Approve or reject internship postings (INTERNSHIP collection)." },
};
function showView(view) {
  document.querySelectorAll("[data-view-panel]").forEach((p) => { p.hidden = p.dataset.viewPanel !== view; });
  document.querySelectorAll("#mainNav .sb-nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  document.getElementById("viewTitle").textContent = VIEW_META[view].title;
  document.getElementById("viewSubtitle").textContent = VIEW_META[view].subtitle;
  if (view === "users") renderUsers("all", "");
  if (view === "moderation") renderModeration("pending");
  SB.icons();
}

/* ---------- Overview ---------- */
function renderOverview() {
  const students = STATE.users.filter((u) => u.role === "student").length;
  const companies = STATE.users.filter((u) => u.role === "company").length;
  const accepted = STATE.applications.filter((a) => a.status === "accepted").length;
  const localCount = STATE.jobs.length;
  const externalCount = STATE.externalJobs.length;
  const totalCount = localCount + externalCount;

  document.getElementById("overviewStats").innerHTML = [
    statCard("graduation-cap", students, "Students", "brand"),
    statCard("building-2", companies, "Companies", "accent"),
    statCard("briefcase", totalCount, "Total postings", "gold"),
    statCard("check-circle-2", accepted, "Accepted applications", "brand"),
  ].join("");

  document.getElementById("activityChart").innerHTML = `
    <div style="display:flex;flex-direction:column;gap:12px;width:100%;">
      <div><div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px;"><span style="font-weight:600;">Locally posted</span><span style="font-family:var(--font-mono);color:var(--text-muted);">${localCount}</span></div>
      ${SB.progressBar({ value: totalCount ? (localCount / totalCount) * 100 : 0 })}</div>
      <div><div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px;"><span style="font-weight:600;">External (JSearch)</span><span style="font-family:var(--font-mono);color:var(--text-muted);">${externalCount}</span></div>
      ${SB.progressBar({ value: totalCount ? (externalCount / totalCount) * 100 : 0, tone: "accent" })}</div>
    </div>`;

  const pending = STATE.jobs.filter((j) => j.status === "pending").slice(0, 5);
  document.getElementById("flagsList").innerHTML = pending.length ? pending.map((j) => `
    <div class="flag-row">
      <span class="flag-icon" style="background:var(--status-warning-bg);color:#b4740a;"><i data-lucide="alert-triangle" style="width:17px;height:17px"></i></span>
      <div style="flex:1;min-width:0;"><div style="font-size:13px;font-weight:600;line-height:1.35;">${SB.esc(j.title)} — awaiting approval</div></div>
    </div>`).join("") : `<p style="color:var(--text-muted);font-size:14px;">Nothing needs attention right now.</p>`;
  SB.icons();
}
function statCard(icon, value, label, tone) {
  return `<div class="sb-card sb-card-raised"><div class="sb-stat">
    <span class="sb-stat-icon sb-stat-icon-${tone}"><i data-lucide="${icon}" style="width:20px;height:20px"></i></span>
    <div class="sb-stat-row"><span class="sb-stat-value">${value}</span></div>
    <span class="sb-stat-label">${SB.esc(label)}</span></div></div>`;
}

/* ---------- Users (instruction.md Phase C, step 1) ---------- */
function wireUserControls() {
  SB.initTabs(document.getElementById("userTabs"), (val) => renderUsers(val, document.getElementById("userSearchInput").value));
  document.getElementById("userSearchInput").addEventListener("input", (e) => {
    renderUsers(document.querySelector("#userTabs .sb-tab-active").dataset.tabValue, e.target.value);
  });
}
function renderUsers(roleFilter, search) {
  const s = search.trim().toLowerCase();
  const rows = STATE.users.filter((u) =>
    (roleFilter === "all" || u.role === roleFilter) &&
    (!s || (u.email || "").toLowerCase().includes(s)));
  const roleTone = { student: "brand", company: "accent", admin: "gold" };
  document.getElementById("usersTableBody").innerHTML = rows.length ? rows.map((u) => {
    const status = u.suspended ? "Suspended" : "Active";
    const statusTone = status === "Active" ? "success" : "error";
    return `
    <div class="user-table-row">
      <div style="display:flex;align-items:center;gap:12px;min-width:0;">
        <div class="sb-avatar sb-avatar-${roleTone[u.role] || "brand"}" style="width:36px;height:36px;font-size:13px;">${SB.initials(u.email || "")}</div>
        <div style="min-width:0;"><div style="font-weight:600;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${SB.esc(u.email || u.uid)}</div></div>
      </div>
      <span><span class="sb-badge sb-badge-${roleTone[u.role] || "neutral"}">${SB.esc(u.role || "—")}</span></span>
      <span style="font-size:13px;color:var(--text-secondary);">USERS/${SB.esc(u.uid.slice(0, 8))}…</span>
      <span><span class="sb-badge sb-badge-${statusTone}"><span class="sb-dot"></span>${status}</span></span>
      <div style="display:flex;gap:6px;justify-content:flex-end;">
        <button class="sb-icon-btn sb-icon-btn-ghost sb-icon-btn-sm" data-toggle-user="${u.uid}" title="${u.suspended ? "Enable" : "Disable"}">
          <i data-lucide="${u.suspended ? "check-circle" : "ban"}" style="width:16px;height:16px"></i></button>
      </div>
    </div>`;
  }).join("") : `<div style="padding:24px;color:var(--text-muted);">No users match this search.</div>`;

  document.querySelectorAll("[data-toggle-user]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const u = STATE.users.find((x) => x.uid === btn.dataset.toggleUser);
      u.suspended = !u.suspended;
      await setUserSuspended(u.uid, u.suspended);
      SB.toast(u.suspended ? `${u.email}'s account disabled` : `${u.email}'s account enabled`, "success");
      renderUsers(document.querySelector("#userTabs .sb-tab-active").dataset.tabValue, document.getElementById("userSearchInput").value);
    });
  });
  SB.icons();
}

/* ---------- Moderation (instruction.md Phase C, step 2) ---------- */
function wireModTabs() {
  SB.initTabs(document.getElementById("modTabs"), (val) => renderModeration(val));
}
function renderModeration(status) {
  const rows = STATE.jobs.filter((j) => (j.status || "pending") === status && j.source !== "Adzuna API");
  document.getElementById("moderationList").innerHTML = rows.length ? rows.map((j) => `
    <div class="sb-card sb-card-raised">
      <div style="display:flex;gap:14px;align-items:flex-start;">
        <div class="sb-avatar sb-avatar-ink" style="width:46px;height:46px;font-size:16px;">${SB.initials(j.title)}</div>
        <div style="flex:1;min-width:0;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-weight:700;font-size:var(--text-lg);">${SB.esc(j.title)}</span>
            <span class="sb-badge sb-badge-warning"><span class="sb-dot"></span>${cap(j.status || "pending")}</span>
          </div>
          <div style="font-size:13px;color:var(--text-secondary);margin-top:10px;">${SB.esc((j.description || "").slice(0, 160))}${(j.description || "").length > 160 ? "…" : ""}</div>
          <div style="display:flex;gap:7px;flex-wrap:wrap;margin-top:12px;">
            ${(j.required_skills || []).map((s) => `<span class="sb-tag sb-tag-xs">${SB.esc(cap(s))}</span>`).join("")}
          </div>
        </div>
      </div>
      ${status === "pending" ? `
      <div class="mod-card-actions">
        <button class="sb-btn sb-btn-danger sb-btn-sm" data-mod-action="rejected" data-id="${j.internship_id}"><i data-lucide="x" style="width:15px;height:15px"></i>Reject</button>
        <button class="sb-btn sb-btn-primary sb-btn-sm" data-mod-action="approved" data-id="${j.internship_id}"><i data-lucide="check" style="width:15px;height:15px"></i>Approve</button>
      </div>` : ""}
    </div>`).join("") : `<div class="sb-card sb-card-raised"><p style="color:var(--text-muted);margin:0;">Nothing in this queue.</p></div>`;

  document.querySelectorAll("[data-mod-action]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const job = STATE.jobs.find((x) => x.internship_id === btn.dataset.id);
      await updateInternshipStatus(job.internship_id, btn.dataset.modAction);
      job.status = btn.dataset.modAction;
      SB.toast(btn.dataset.modAction === "approved" ? "Posting approved" : "Posting rejected", "success");
      renderModeration(status);
    });
  });
  SB.icons();
}
