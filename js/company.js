
import { requireRole, logoutUser, saveCompany, createInternship, getInternshipsByCompany, getApplications, getAllStudents, updateApplicationStatus } from "../js/data-service.js";
import { extractSkillsFromText, isBackendReachable } from "../js/ml-service.js";

let STATE = { uid: null, profile: {}, myJobs: [], applications: [], students: [], currentAppId: null };
let extractTimer = null;

requireRole("company", async (user) => {
  STATE.uid = user.uid;
  STATE.profile = user; // { uid, email, role, company_name, location, industry }
  document.getElementById("topAvatar").textContent = SB.initials(displayName());
  document.getElementById("sideAvatar").textContent = SB.initials(displayName());
  document.getElementById("sideCompanyName").textContent = displayName();

  // Wire up every button/tab/dialog FIRST — see student.js for why.
  wireNav();
  wireCompanyProfileForm();
  wirePostForm();
  wireApplicantTabs();
  SB.wireDialogBackdrops();
  SB.icons();

  if (!(await isBackendReachable())) {
    SB.toast("The ML backend isn't reachable — start it (uvicorn main:app) to enable skill extraction.", "error");
  }
  try {
    await loadData();
    renderDashboard();
  } catch (err) {
    console.error("Failed to load company data:", err);
    SB.toast("Could not load your data from Firestore: " + err.message, "error");
  }
});

document.getElementById("signOutBtn").addEventListener("click", async () => { await logoutUser(); window.location.href = "../auth.html"; });
function displayName() { return STATE.profile.company_name || STATE.profile.email || "Company"; }
function cap(s) { return String(s).replace(/\b\w/g, (c) => c.toUpperCase()); }

function wireCompanyProfileForm() {
  document.getElementById("companyNameInput").value = STATE.profile.company_name || "";
  document.getElementById("companyLocationInput").value = STATE.profile.location || "";
  document.getElementById("companyIndustryInput").value = STATE.profile.industry || "";
  document.getElementById("companyProfileForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const updated = {
      company_name: document.getElementById("companyNameInput").value.trim(),
      location: document.getElementById("companyLocationInput").value.trim(),
      industry: document.getElementById("companyIndustryInput").value.trim(),
    };
    if (!updated.company_name) { SB.toast("Please enter a company name.", "error"); return; }
    await saveCompany(STATE.uid, updated);
    Object.assign(STATE.profile, updated);
    document.getElementById("sideCompanyName").textContent = displayName();
    document.getElementById("topAvatar").textContent = SB.initials(displayName());
    document.getElementById("sideAvatar").textContent = SB.initials(displayName());
    SB.toast("Company profile saved", "success");
  });
}

/* ---------- Data ---------- */
async function loadData() {
  STATE.myJobs = await getInternshipsByCompany(STATE.uid);
  const allApps = await getApplications();
  const myJobIds = STATE.myJobs.map((j) => j.internship_id);
  STATE.applications = allApps.filter((a) => myJobIds.includes(a.internship_id));
  STATE.students = await getAllStudents();
}
function studentFor(app) { return STATE.students.find((s) => s.uid === app.student_id) || { extracted_skills: [], email: "Unknown" }; }
function jobFor(app) { return STATE.myJobs.find((j) => j.internship_id === app.internship_id) || {}; }
function overlapScore(studentSkills, jobSkills) {
  const have = new Set((studentSkills || []).map((s) => s.toLowerCase()));
  const req = (jobSkills || []).map((s) => s.toLowerCase());
  if (!req.length) return 0;
  return Math.round((req.filter((s) => have.has(s)).length / req.length) * 100);
}

/* ---------- Navigation ---------- */
function wireNav() {
  document.querySelectorAll("#mainNav .sb-nav-item, [data-view]").forEach((btn) => {
    btn.addEventListener("click", () => { if (btn.dataset.view) showView(btn.dataset.view); });
  });
}
const VIEW_META = {
  dashboard: { title: "Dashboard", subtitle: "Your postings and applicants at a glance." },
  post: { title: "Post an internship", subtitle: "Required skills are extracted by our spaCy NER model automatically." },
  applicants: { title: "Applicants", subtitle: "Pending applications across your postings." },
};
function showView(view) {
  document.querySelectorAll("[data-view-panel]").forEach((p) => { p.hidden = p.dataset.viewPanel !== view; });
  document.querySelectorAll("#mainNav .sb-nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  document.getElementById("viewTitle").textContent = VIEW_META[view].title;
  document.getElementById("viewSubtitle").textContent = VIEW_META[view].subtitle;
  if (view === "applicants") renderApplicants("all");
  SB.icons();
}

/* ---------- Dashboard ---------- */
function renderDashboard() {
  const pending = STATE.applications.filter((a) => a.status === "pending");
  const scored = pending.map((a) => ({ app: a, score: overlapScore(studentFor(a).extracted_skills, jobFor(a).required_skills) }));
  const avgMatch = scored.length ? Math.round(scored.reduce((s, x) => s + x.score, 0) / scored.length) : 0;
  const accepted = STATE.applications.filter((a) => a.status === "accepted").length;

  document.getElementById("dashStats").innerHTML = [
    statCard("megaphone", STATE.myJobs.filter((j) => j.status === "approved").length, "Approved postings", "brand"),
    statCard("users", STATE.applications.length, "Total applicants", "accent"),
    statCard("target", avgMatch + "%", "Avg. pending match", "gold"),
    statCard("check-circle-2", accepted, "Accepted", "brand"),
  ].join("");

  document.getElementById("postingsList").innerHTML = STATE.myJobs.length ? STATE.myJobs.map((p) => {
    const count = STATE.applications.filter((a) => a.internship_id === p.internship_id).length;
    const status = p.status || "pending";
    const tone = status === "approved" ? "success" : status === "rejected" ? "error" : "warning";
    return `
    <div class="posting-row">
      <div style="flex:1;min-width:0;">
        <div style="display:flex;align-items:center;gap:8px;">
          <span style="font-weight:600;font-size:15px;">${SB.esc(p.title)}</span>
          <span class="sb-badge sb-badge-${tone}"><span class="sb-dot"></span>${cap(status)}</span>
        </div>
        <div style="font-size:13px;color:var(--text-muted);margin-top:3px;">${count} applicant${count === 1 ? "" : "s"}</div>
      </div>
      <i data-lucide="chevron-right" style="width:18px;height:18px;color:var(--slate-400)"></i>
    </div>`;
  }).join("") : `<p style="color:var(--text-muted);">No postings yet — create one from the "Post internship" page.</p>`;

  let recs = [];
  STATE.myJobs.forEach((job) => STATE.students.forEach((student) => {
    const score = overlapScore(student.extracted_skills, job.required_skills);
    if (score > 60) recs.push({ student, job, score });
  }));
  recs.sort((a, b) => b.score - a.score);
  recs = recs.slice(0, 5);
  document.getElementById("topApplicantsList").innerHTML = recs.length ? recs.map((r) => `
    <div style="display:flex;align-items:center;gap:12px;">
      <div class="sb-avatar sb-avatar-brand" style="width:40px;height:40px;font-size:14px;">${SB.initials(r.student.name || r.student.email)}</div>
      <div style="flex:1;min-width:0;"><div style="font-weight:600;font-size:14px;">${SB.esc(r.student.name || r.student.email)}</div><div style="font-size:12px;color:var(--text-muted);">for ${SB.esc(r.job.title)}</div></div>
      <div style="font-family:var(--font-mono);font-weight:600;color:var(--brand);font-size:15px;">${r.score}%</div>
    </div>`).join("") : `<p style="color:var(--text-muted);font-size:14px;">No strong matches yet.</p>`;
  SB.icons();
}
function statCard(icon, value, label, tone) {
  return `<div class="sb-card sb-card-raised"><div class="sb-stat">
    <span class="sb-stat-icon sb-stat-icon-${tone}"><i data-lucide="${icon}" style="width:20px;height:20px"></i></span>
    <div class="sb-stat-row"><span class="sb-stat-value">${value}</span></div>
    <span class="sb-stat-label">${SB.esc(label)}</span></div></div>`;
}

/* ---------- Post internship (real /extract-job call) ---------- */
function wirePostForm() {
  const desc = document.getElementById("postDescription");
  desc.addEventListener("input", () => {
    clearTimeout(extractTimer);
    extractTimer = setTimeout(async () => {
      document.getElementById("extractedSkillsBox").innerHTML = `<span style="font-size:12px;color:var(--text-muted);font-family:var(--font-mono);">analyzing…</span>`;
      try {
        const skills = await extractSkillsFromText(desc.value);
        document.getElementById("extractedSkillsBox").innerHTML = skills.length
          ? skills.map((s) => `<span class="sb-tag sb-tag-active">${SB.esc(cap(s))}</span>`).join("")
          : `<span style="font-size:14px;color:var(--text-muted);">No skills detected yet.</span>`;
        document.getElementById("extractHint").textContent = `${skills.length} skill${skills.length === 1 ? "" : "s"} detected by the NER model — applicants will be ranked against these.`;
      } catch (err) {
        document.getElementById("extractedSkillsBox").innerHTML = `<span style="font-size:13px;color:var(--status-error);">${SB.esc(err.message)}</span>`;
      }
    }, 400);
  });

  document.getElementById("postForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = document.getElementById("postTitle").value.trim();
    const location = document.getElementById("postLocation").value.trim();
    const description = document.getElementById("postDescription").value.trim();
    if (!title || !location) { SB.toast("Please fill in the required fields", "error"); return; }
    try {
      const required_skills = await extractSkillsFromText(description);
      await createInternship(STATE.uid, { title, description, location, required_skills });
      SB.toast("Posted! Pending admin approval.", "success");
      document.getElementById("postForm").reset();
      document.getElementById("extractedSkillsBox").innerHTML = `<span style="font-size:14px;color:var(--text-muted);">Start typing a description to detect skills.</span>`;
      await loadData(); renderDashboard();
    } catch (err) {
      SB.toast(err.message, "error");
    }
  });

  document.getElementById("saveDraftBtn").addEventListener("click", () => SB.toast("Draft saving isn't part of this build yet — publish to save your posting."));
}

/* ---------- Applicants ---------- */
function wireApplicantTabs() {
  SB.initTabs(document.getElementById("applicantTabs"), (val) => renderApplicants(val));
}
function renderApplicants(filter) {
  const pending = STATE.applications.filter((a) => a.status === "pending").map((a) => ({
    app: a, student: studentFor(a), job: jobFor(a), score: overlapScore(studentFor(a).extracted_skills, jobFor(a).required_skills),
  }));
  const rows = pending.filter((r) => filter === "all" || (filter === "strong" && r.score >= 70));
  rows.sort((a, b) => b.score - a.score);
  document.getElementById("applicantsFilterLabel").textContent = "Pending applications · ranked by skill overlap";

  document.getElementById("applicantsListEl").innerHTML = rows.length ? rows.map((r) => {
    const missing = (r.job.required_skills || []).filter((s) => !(r.student.extracted_skills || []).map((x) => x.toLowerCase()).includes(s.toLowerCase()));
    return `
    <div class="applicant-row">
      <div class="sb-avatar sb-avatar-brand" style="width:46px;height:46px;font-size:16px;">${SB.initials(r.student.name || r.student.email)}</div>
      <div style="width:220px;flex-shrink:0;">
        <div style="font-weight:700;font-size:15px;">${SB.esc(r.student.name || r.student.email)}</div>
        <div style="font-size:13px;color:var(--text-muted);">applied for ${SB.esc(r.job.title)}</div>
      </div>
      <div style="flex:1;min-width:0;">
        <div style="display:flex;align-items:center;gap:10px;">
          <span style="font-family:var(--font-mono);font-weight:600;color:var(--brand);font-size:16px;width:44px;">${r.score}%</span>
          <div style="flex:1;">${SB.progressBar({ value: r.score, height: 8 })}</div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
          ${(r.student.extracted_skills || []).slice(0, 4).map((s) => `<span class="sb-tag sb-tag-active sb-tag-xs">${SB.esc(cap(s))}</span>`).join("")}
          ${missing.map((s) => `<span class="sb-tag sb-tag-dashed sb-tag-xs">+ ${SB.esc(cap(s))}</span>`).join("")}
        </div>
      </div>
      <button class="sb-btn sb-btn-secondary sb-btn-sm" data-open-applicant="${r.app.application_id}">View</button>
    </div>`;
  }).join("") : `<p style="color:var(--text-muted);">No pending applications right now.</p>`;

  document.querySelectorAll("[data-open-applicant]").forEach((btn) => btn.addEventListener("click", () => openApplicantDialog(btn.dataset.openApplicant)));
  SB.icons();
}

function openApplicantDialog(appId) {
  const app = STATE.applications.find((a) => a.application_id === appId);
  if (!app) return;
  STATE.currentAppId = appId;
  const student = studentFor(app), job = jobFor(app);
  const score = overlapScore(student.extracted_skills, job.required_skills);
  const missing = (job.required_skills || []).filter((s) => !(student.extracted_skills || []).map((x) => x.toLowerCase()).includes(s.toLowerCase()));
  document.getElementById("applicantDialogTitle").textContent = student.name || student.email;
  document.getElementById("applicantDialogDesc").textContent = `${score}% match for ${job.title}`;
  document.getElementById("applicantHaveTags").innerHTML = (student.extracted_skills || []).map((s) => `<span class="sb-tag sb-tag-active">${SB.esc(cap(s))}</span>`).join("") || `<span style="font-size:13px;color:var(--text-muted);">No listed skills.</span>`;
  document.getElementById("applicantMissingTags").innerHTML = missing.length
    ? missing.map((s) => `<span class="sb-tag sb-tag-dashed">${SB.esc(cap(s))}</span>`).join("")
    : `<span style="font-size:13px;color:var(--text-muted);">None — full match.</span>`;
  SB.openDialog("applicantDialog");
}

document.getElementById("shortlistApplicantBtn").addEventListener("click", async () => {
  const app = STATE.applications.find((a) => a.application_id === STATE.currentAppId);
  if (app) {
    await updateApplicationStatus(app.application_id, "accepted");
    app.status = "accepted";
    SB.toast(`${studentFor(app).email} accepted`, "success");
    renderApplicants("all"); renderDashboard();
  }
  SB.closeDialog("applicantDialog");
});
document.getElementById("rejectApplicantBtn").addEventListener("click", async () => {
  const app = STATE.applications.find((a) => a.application_id === STATE.currentAppId);
  if (app) {
    await updateApplicationStatus(app.application_id, "rejected");
    app.status = "rejected";
    SB.toast(`${studentFor(app).email} rejected`);
    renderApplicants("all"); renderDashboard();
  }
  SB.closeDialog("applicantDialog");
});
