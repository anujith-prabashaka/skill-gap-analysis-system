
import { ML_API_BASE } from "./firebase-config.js";

/** POST /extract-cv — upload a PDF file, get back extracted skills. */
export async function extractSkillsFromCV(file) {
  const formData = new FormData();
  formData.append("file", file);
  const res = await fetch(`${ML_API_BASE}/extract-cv`, { method: "POST", body: formData });
  if (!res.ok) throw new Error(`Skill extraction failed (${res.status}). Is the ML backend running?`);
  const data = await res.json();
  return data.skills;
}

/** POST /extract-job — job description text -> extracted required skills. */
export async function extractSkillsFromText(text) {
  const res = await fetch(`${ML_API_BASE}/extract-job`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) throw new Error(`Skill extraction failed (${res.status}). Is the ML backend running?`);
  const data = await res.json();
  return data.skills;
}

/** POST /recommend — ranks internships by TF-IDF/cosine similarity and
    returns each with match_score + skill_gap already computed server-side. */
export async function recommend(studentSkills, internships) {
  const res = await fetch(`${ML_API_BASE}/recommend`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ student_skills: studentSkills, internships }),
  });
  if (!res.ok) throw new Error(`Recommendation request failed (${res.status}). Is the ML backend running?`);
  const data = await res.json();
  return data.ranked;
}

/** GET /adzuna-listings — external internships, already normalised and
    skill-extracted server-side (adzuna.md). Returns [] if unavailable
    rather than breaking the dashboard. */
export async function fetchExternalInternships(what = "software intern") {
  try {
    const res = await fetch(`${ML_API_BASE}/adzuna-listings?what=${encodeURIComponent(what)}`);
    if (!res.ok) return [];
    const data = await res.json();
    return data.jobs || [];
  } catch (_e) {
    return [];
  }
}

export async function isBackendReachable() {
  try {
    const res = await fetch(`${ML_API_BASE}/health`, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch (_e) {
    return false;
  }
}
