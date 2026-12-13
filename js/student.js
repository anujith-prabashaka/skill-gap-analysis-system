
import { requireRole, logoutUser, uploadCV, saveStudent, getInternships, getAllCompanies, createApplication, getApplicationsByStudent, getCachedExternalInternships, saveCachedExternalInternships } from "../js/data-service.js";
import { extractSkillsFromCV, recommend, fetchExternalInternships, isBackendReachable } from "../js/ml-service.js";

const EXTERNAL_CACHE_REFRESH_HOURS = 6; // how often to re-hit the JSearch API

let STATE = { uid: null, profile: {}, internships: [], ranked: [], applications: [] };

requireRole("student", async (user) => {
  STATE.uid = user.uid;
  STATE.profile = user; // { uid, email, role, name, university, extracted_skills, cv_url }
  document.getElementById("topAvatar").textContent = SB.initials(displayName());
  document.getElementById("profAvatar").textContent = SB.initials(displayName());

  // Wire up every button/tab/dialog FIRST, before any data loading, so the
  // page stays fully interactive even if a Firestore/backend call below
  // fails. (Previously these ran after `await loadData()`, so a single
  // failed request there — e.g. Firestore security rules rejecting the
  // new USERS/STUDENT/etc. collections — silently killed every click
  // handler on the page.)
  wireNav();
  wireCvUpload();
  wireGapTabs();
  wireInternshipTabs();
  wireProfileForm();
  SB.wireDialogBackdrops();
  SB.icons();
  renderProfile();

  if (!(await isBackendReachable())) {
    SB.toast("The ML backend isn't reachable — start it (uvicorn main:app) to enable skill extraction and recommendations.", "error");
  }
  try {
    await loadData();
    renderProfile();
    renderDashboard();
  } catch (err) {
    console.error("Failed to load student data:", err);
    SB.toast("Could not load your data from Firestore: " + err.message, "error");
  }
});

document.getElementById("signOutBtn").addEventListener("click", async () => { await logoutUser(); window.location.href = "../auth.html"; });

function displayName() { return STATE.profile.name || STATE.profile.email || "Student"; }
function cap(s) { return String(s).replace(/\b\w/g, (c) => c.toUpperCase()); }

/* ---------- Data loading ---------- */
async function loadData() {
  const localRaw = (await getInternships()).filter((j) => j.status === "approved");
  const companies = await getAllCompanies();
  const companyName = (uid) => (companies.find((c) => c.uid === uid) || {}).company_name || "Company";
  const local = localRaw.map((j) => ({ ...j, company_name: companyName(j.company_id) }));
  const external = await loadExternalInternships();
  STATE.internships = [...local, ...external];
  STATE.applications = await getApplicationsByStudent(STATE.uid);
  await refreshRanking();
}

/* Reads external (JSearch) listings from the Firestore cache. Only fetches
   fresh data from the live API (through the ML backend) when the cache is
   missing or older than EXTERNAL_CACHE_REFRESH_HOURS -- this keeps usage
   well within JSearch's free-tier request limit regardless of how many
   students log in. Newest postings are shown first. */
async function loadExternalInternships() {
  const ONE_HOUR_MS = 60 * 60 * 1000;
  try {
    const cached = await getCachedExternalInternships();
    const isFresh = cached && (Date.now() - cached.fetchedAt) < EXTERNAL_CACHE_REFRESH_HOURS * ONE_HOUR_MS;
    if (isFresh) return sortNewestFirst(cached.jobs);

    const fresh = await fetchExternalInternships("software intern");
    if (fresh.length) {
      await saveCachedExternalInternships(fresh);
      return sortNewestFirst(fresh);
    }
    // Live fetch came back empty (e.g. quota hit or API hiccup) -- fall
    // back to whatever was cached before, even if stale, rather than
    // showing nothing.
    return cached ? sortNewestFirst(cached.jobs) : [];
  } catch (err) {
    console.error("External internships load failed:", err);
    return [];
  }
}

function sortNewestFirst(jobs) {
  return [...jobs].sort((a, b) => (b.posted_at || 0) - (a.posted_at || 0));
}

async function refreshRanking() {
  const skills = STATE.profile.extracted_skills || [];
  if (!skills.length || !STATE.internships.length) {
    STATE.ranked = [];
    document.getElementById("navMatchCount").textContent = "0";
    return;
  }
  try {
    const ranked = await recommend(skills, STATE.internships);
    // ranked items come back with internship_id + match_score + skill_gap already attached (main.py /recommend)
    STATE.ranked = ranked.map((r) => ({
      job: r, matchScore: r.match_score, missingSkills: (r.skill_gap && r.skill_gap.missing) || [],
    }));
  } catch (err) {
    SB.toast(err.message, "error");
    STATE.ranked = [];
  }
  document.getElementById("navMatchCount").textContent = STATE.ranked.length;
}

/* ---------- Navigation ---------- */
function wireNav() {
  document.querySelectorAll("#mainNav .sb-nav-item").forEach((btn) => btn.addEventListener("click", () => showView(btn.dataset.view)));
  document.querySelectorAll("[data-nav-link]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); showView(a.dataset.navLink); }));
  document.getElementById("viewGapsBtn").addEventListener("click", () => showView("gaps"));
}
const VIEW_META = {
  dashboard: { title: "Welcome back", subtitle: "Here's where you stand today." },
  cv: { title: "Upload your CV", subtitle: "Extracted by our trained NER model." },
  gaps: { title: "Skill gap analysis", subtitle: "Compared against your matched internships." },
  internships: { title: "Recommended internships", subtitle: "Ranked by TF-IDF / cosine similarity." },
  profile: { title: "Your profile", subtitle: "Keep this sharp to improve matches." },
};
function showView(view) {
  document.querySelectorAll("[data-view-panel]").forEach((p) => { p.hidden = p.dataset.viewPanel !== view; });
  document.querySelectorAll("#mainNav .sb-nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  document.getElementById("viewTitle").textContent = view === "dashboard" ? `Welcome back, ${displayName().split("@")[0]}` : VIEW_META[view].title;
  document.getElementById("viewSubtitle").textContent = VIEW_META[view].subtitle;
  if (view === "gaps") renderSkillGap();
  if (view === "internships") renderInternships();
  SB.icons();
}

/* ---------- Dashboard ---------- */
function renderDashboard() {
  const hasSkills = (STATE.profile.extracted_skills || []).length > 0;
  const readiness = overallReadiness();
  document.getElementById("readinessScore").textContent = hasSkills ? readiness + "%" : "–";
  document.getElementById("dashRing").innerHTML = SB.progressRing({ value: readiness, size: 150, sublabel: "" });
  document.getElementById("dashHeadline").textContent = hasSkills ? `You're ${readiness}% ready for your matched roles.` : "You're getting started.";
  document.getElementById("dashSub").textContent = hasSkills
    ? `${STATE.ranked.length} internship${STATE.ranked.length === 1 ? "" : "s"} scored by TF-IDF/cosine similarity against your extracted skills.`
    : "Upload your CV to see your personalised skill gap and matches.";

  document.getElementById("statMatches").innerHTML = statBlock("briefcase", STATE.ranked.filter((r) => r.matchScore >= 50).length, "Strong matches (≥50%)", "brand");
  document.getElementById("statGaps").innerHTML = statBlock("target", hasSkills ? topMissingSkills().length : "–", "Skill gaps in top matches", "gold");

  document.getElementById("topSkillsBars").innerHTML = hasSkills
    ? (STATE.profile.extracted_skills || []).slice(0, 6).map((s, i) => SB.progressBar({ label: cap(s), value: Math.max(30, 90 - i * 10), showLabel: true, tone: i > 3 ? "warning" : "brand" })).join("")
    : `<p style="color:var(--text-muted);font-size:14px;">No skills yet — upload your CV to get started.</p>`;

  const nextSteps = topMissingSkills().slice(0, 3);
  document.getElementById("recommendedNext").innerHTML = nextSteps.length ? nextSteps.map((s) => `
    <div class="rec-item">
      <span class="rec-icon"><i data-lucide="book-open" style="width:18px;height:18px"></i></span>
      <div style="flex:1;min-width:0;"><div style="font-weight:600;font-size:14px;">Learn ${SB.esc(cap(s))}</div>
      <div style="font-size:12px;color:var(--text-muted);">Closes a gap in your top matches</div></div>
    </div>`).join("") : `<p style="color:var(--text-muted);font-size:14px;">Upload a CV to get personalised suggestions.</p>`;
  SB.icons(); SB.animateRings();
}
function statBlock(icon, value, label, tone) {
  return `<div class="sb-stat"><span class="sb-stat-icon sb-stat-icon-${tone}"><i data-lucide="${icon}" style="width:20px;height:20px"></i></span>
    <div class="sb-stat-row"><span class="sb-stat-value">${value}</span></div><span class="sb-stat-label">${SB.esc(label)}</span></div>`;
}
function overallReadiness() {
  if (!STATE.ranked.length) return 0;
  const top = STATE.ranked.slice(0, 5);
  return Math.round(top.reduce((a, r) => a + r.matchScore, 0) / top.length);
}
function topMissingSkills() {
  const set = new Set();
  STATE.ranked.slice(0, 3).forEach((r) => r.missingSkills.forEach((s) => set.add(s)));
  return Array.from(set);
}

/* ---------- CV Upload (Firebase Storage + real ML backend) ---------- */
function wireCvUpload() {
  const dropZone = document.getElementById("dropZone");
  const fileInput = document.getElementById("cvFileInput");
  const chooseBtn = document.getElementById("chooseFileBtn");
  const extractBtn = document.getElementById("extractBtn");
  let selectedFile = null;

  chooseBtn.addEventListener("click", () => fileInput.click());
  ["dragover", "dragleave", "drop"].forEach((evt) => {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropZone.classList.toggle("drag", evt === "dragover");
      if (evt === "drop" && e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
    });
  });
  fileInput.addEventListener("change", () => { if (fileInput.files[0]) handleFile(fileInput.files[0]); });

  function handleFile(file) {
    if (file.type !== "application/pdf") { SB.toast("Please upload a PDF file.", "error"); return; }
    selectedFile = file;
    extractBtn.disabled = false;
    document.getElementById("cvFileRow").innerHTML = `
      <div class="sb-cv-file-row">
        <i data-lucide="file-text" style="width:22px;height:22px;color:var(--brand)"></i>
        <div style="flex:1;min-width:0;">
          <div style="font-weight:600;font-size:14px;">${SB.esc(file.name)}</div>
          <div style="font-size:12px;color:var(--text-muted);">${Math.round(file.size / 1024)} KB</div>
        </div>
      </div>`;
    SB.icons();
  }

  extractBtn.addEventListener("click", async () => {
    if (!selectedFile) return;
    extractBtn.disabled = true;
    document.getElementById("extractBtnLabel").textContent = "Extracting…";
    document.getElementById("extractResult").innerHTML = `
      <div style="padding:30px 0;">${SB.progressBar({ value: 60, showLabel: true, label: "Reading your CV…" })}
      <div style="margin-top:14px;font-family:var(--font-mono);font-size:12px;color:var(--text-muted);">PDF text extraction → NER skill extraction…</div></div>`;
    try {
      // NOTE: Firebase Storage upload was removed here (requires the Blaze
      // billing plan). We only send the file to the ML backend for skill
      // extraction and keep the filename as a reference — the actual PDF
      // is not stored in the cloud. Re-enable uploadCV(...) later once
      // Storage is set up, if you want the actual file kept.
      const cvUrl = selectedFile.name;
      const skills = await extractSkillsFromCV(selectedFile);           // Phase A, step 3 (real /extract-cv call)
      STATE.profile.extracted_skills = skills;
      STATE.profile.cv_url = cvUrl;
      await saveStudent(STATE.uid, { extracted_skills: skills, cv_url: cvUrl }); // Phase A, step 4
      await refreshRanking();

      document.getElementById("extractResult").innerHTML = skills.length ? `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:18px;">
          ${skills.map((s) => `<span class="sb-tag sb-tag-active">${SB.esc(cap(s))}</span>`).join("")}
        </div>
        <button class="sb-btn sb-btn-primary sb-btn-full" id="saveMatchesBtn">See my matches <i data-lucide="arrow-right" style="width:16px;height:16px"></i></button>`
        : `<p style="color:var(--text-muted);font-size:14px;">No recognised skills found in this document.</p>`;
      if (skills.length) document.getElementById("saveMatchesBtn").addEventListener("click", () => showView("internships"));
      renderDashboard(); renderProfile();
    } catch (err) {
      document.getElementById("extractResult").innerHTML = `<p style="color:var(--status-error);font-size:14px;">${SB.esc(err.message)}</p>`;
    }
    extractBtn.disabled = false;
    document.getElementById("extractBtnLabel").textContent = "Re-scan CV";
    SB.icons();
  });
}

/* ---------- Skill gap view ---------- */
function wireGapTabs() {
  SB.initTabs(document.getElementById("gapTabs"), (val) => {
    document.querySelectorAll("[data-gap-panel]").forEach((p) => { p.style.display = p.dataset.gapPanel === val ? "" : "none"; });
  });
}
function renderSkillGap() {
  const withGaps = STATE.ranked.filter((r) => r.missingSkills.length > 0);
  document.getElementById("gapCountBadge").textContent = withGaps.length;
  document.getElementById("gapsList").innerHTML = withGaps.length ? withGaps.map((r) => `
    <div class="sb-card sb-card-raised">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin-bottom:14px;">
        <div>
          <div style="display:flex;align-items:center;gap:10px;">
            <h3 style="font-size:var(--text-lg);font-weight:700;">${SB.esc(r.job.title)}</h3>
            <span class="sb-badge sb-badge-warning"><span class="sb-dot"></span>${r.missingSkills.length} skill${r.missingSkills.length > 1 ? "s" : ""} to close</span>
            ${String(r.job.internship_id || "").startsWith("jsearch_") ? '<span class="sb-badge sb-badge-neutral">External</span>' : ""}
          </div>
          <p style="margin:6px 0 0;color:var(--text-muted);font-size:14px;">${r.matchScore}% match</p>
        </div>
      </div>
      ${SB.progressBar({ value: r.matchScore, tone: r.matchScore < 50 ? "warning" : "brand", height: 12 })}
      <div style="display:flex;gap:8px;margin-top:16px;flex-wrap:wrap;">
        ${r.missingSkills.map((s) => `<span class="sb-tag sb-tag-dashed"><i data-lucide="graduation-cap" style="width:14px;height:14px"></i>${SB.esc(cap(s))}</span>`).join("")}
      </div>
    </div>`).join("") : `<div class="sb-card sb-card-raised"><p style="color:var(--text-muted);margin:0;">No gaps to show yet — upload your CV first.</p></div>`;

  const strong = STATE.profile.extracted_skills || [];
  document.getElementById("strongCountBadge").textContent = strong.length;
  document.getElementById("strongSkillsTags").innerHTML = strong.length
    ? strong.map((s) => `<span class="sb-tag sb-tag-active"><i data-lucide="check" style="width:14px;height:14px"></i>${SB.esc(cap(s))}</span>`).join("")
    : `<p style="color:var(--text-muted);font-size:14px;">Upload your CV to see your strengths.</p>`;

  const plan = topMissingSkills().slice(0, 6);
  document.getElementById("learningPlan").innerHTML = plan.length ? plan.map((s, i) => `
    <div class="learning-step" style="padding-bottom:${i < plan.length - 1 ? "18px" : "0"};">
      <div style="display:flex;flex-direction:column;align-items:center;">
        <div class="learning-dot" style="background:${i === 0 ? "var(--brand)" : "var(--surface-sunken)"};color:${i === 0 ? "#fff" : "var(--text-muted)"};">${i + 1}</div>
        ${i < plan.length - 1 ? '<div style="width:2px;flex:1;background:var(--border-default);margin-top:4px;"></div>' : ""}
      </div>
      <div style="padding-top:4px;"><div style="font-weight:600;font-size:15px;">Week ${i + 1} · Learn ${SB.esc(cap(s))}</div>
      <div style="font-size:13px;color:var(--text-muted);margin-top:2px;">${i === 0 ? "In progress" : "Upcoming"} · ~5 hrs</div></div>
    </div>`).join("") : `<p style="color:var(--text-muted);">Your skill gaps will populate this once you upload a CV.</p>`;
  SB.icons();
}

/* ---------- Internships view ---------- */
function wireInternshipTabs() {
  SB.initTabs(document.getElementById("internshipTabs"), () => renderInternships());
}
function renderInternships() {
  document.getElementById("internshipCount").textContent = STATE.ranked.length;
  document.getElementById("internshipsGrid").innerHTML = STATE.ranked.length ? STATE.ranked.map((r, idx) => {
    const applied = STATE.applications.find((a) => a.internship_id === r.job.internship_id);
    const isExternal = String(r.job.internship_id || "").startsWith("jsearch_");
    return `
    <div class="sb-card sb-card-raised sb-card-interactive job-card">
      ${idx === 0 ? '<div style="position:absolute;top:16px;right:16px;"><span class="sb-badge sb-badge-gold sb-badge-solid">★ Top pick</span></div>' : ""}
      <div class="job-head">
        <div class="sb-avatar sb-avatar-ink" style="width:46px;height:46px;font-size:16px;">${SB.initials(r.job.company_name || r.job.title)}</div>
        <div>
          <div style="font-weight:700;font-size:var(--text-lg);display:flex;align-items:center;gap:6px;">${SB.esc(r.job.title)}${isExternal ? '<span class="sb-badge sb-badge-neutral" style="height:18px;font-size:10px;">External</span>' : ""}</div>
          <div style="color:var(--text-muted);font-size:13px;">${SB.esc(r.job.company_name || "")} · ${SB.esc(r.job.location || "")}</div>
        </div>
      </div>
      <div class="job-match-row">
        <div class="job-match-num">${r.matchScore}%</div>
        <div style="flex:1;">${SB.progressBar({ value: r.matchScore, height: 8 })}<div style="font-size:12px;color:var(--text-muted);margin-top:4px;">TF-IDF / cosine match</div></div>
      </div>
      <div style="display:flex;gap:7px;flex-wrap:wrap;margin-bottom:8px;">
        ${(r.job.required_skills || []).map((s) => {
          const have = (STATE.profile.extracted_skills || []).map((x) => x.toLowerCase()).includes(s.toLowerCase());
          return `<span class="sb-tag ${have ? "sb-tag-active" : "sb-tag-dashed"} sb-tag-sm">${have ? "" : "+ "}${SB.esc(cap(s))}</span>`;
        }).join("")}
      </div>
      <div style="display:flex;gap:10px;margin-top:14px;">
        ${applied
          ? `<button class="sb-btn sb-btn-secondary sb-btn-sm sb-btn-full" disabled>Applied · ${cap(applied.status)}</button>`
          : `<button class="sb-btn sb-btn-primary sb-btn-sm sb-btn-full" data-apply="${r.job.internship_id}">${isExternal ? "Apply on job site" : "Apply now"}</button>`}
      </div>
    </div>`;
  }).join("") : `<div class="sb-card sb-card-raised"><p style="color:var(--text-muted);margin:0;">No internships available yet.</p></div>`;

  document.querySelectorAll("[data-apply]").forEach((btn) => btn.addEventListener("click", () => handleApply(btn.dataset.apply)));
  SB.icons();
}

async function handleApply(internshipId) {
  const r = STATE.ranked.find((x) => x.job.internship_id === internshipId);
  if (!r) return;
  if (String(r.job.internship_id || "").startsWith("jsearch_")) {
    // External (JSearch-sourced) listing — applying happens on the real
    // job site, not inside SkillBridge. Open the original posting.
    if (r.job.apply_link) {
      window.open(r.job.apply_link, "_blank", "noopener");
    } else {
      SB.toast("No direct application link was provided for this listing.", "error");
    }
    return;
  }
  document.getElementById("applyDialogTitle").textContent = `Apply to ${r.job.company_name || r.job.title}`;
  document.getElementById("applyDialogDesc").textContent = `Your ${r.matchScore}% skill match will be shared for the ${r.job.title} role.`;
  document.getElementById("sendApplicationBtn").onclick = async () => {
    await createApplication(STATE.uid, r.job.internship_id);
    STATE.applications = await getApplicationsByStudent(STATE.uid);
    SB.toast("Application submitted", "success");
    SB.closeDialog("applyDialog");
    renderInternships();
  };
  SB.openDialog("applyDialog");
}

/* ---------- Profile view ---------- */
function renderProfile() {
  document.getElementById("profName").textContent = displayName();
  document.getElementById("profSub").textContent = STATE.profile.university || "Student";
  document.getElementById("profRing").innerHTML = SB.progressRing({ value: overallReadiness(), size: 116, sublabel: "Match score" });
  document.getElementById("profNameInput").value = STATE.profile.name || "";
  document.getElementById("profEmailInput").value = STATE.profile.email || "";
  document.getElementById("profEducationInput").value = STATE.profile.university || "";
  document.getElementById("profileSkillTags").innerHTML = (STATE.profile.extracted_skills || []).length
    ? STATE.profile.extracted_skills.map((s) => `<span class="sb-tag">${SB.esc(cap(s))}</span>`).join("")
    : `<p style="color:var(--text-muted);font-size:14px;">No skills yet.</p>`;
  SB.animateRings();
}
function wireProfileForm() {
  document.getElementById("profileForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const updated = {
      name: document.getElementById("profNameInput").value.trim(),
      university: document.getElementById("profEducationInput").value.trim(),
    };
    await saveStudent(STATE.uid, updated);
    Object.assign(STATE.profile, updated);
    SB.toast("Saved!", "success");
    renderProfile(); renderDashboard();
  });
  document.getElementById("exportReportBtn").addEventListener("click", () => SB.toast("Skill report export coming soon"));
}
