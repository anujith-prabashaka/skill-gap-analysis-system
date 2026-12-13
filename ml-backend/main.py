"""
SkillBridge — ML Backend (main.py)

 frontend/js/ml-service.js already expects,
matching ML_API_BASE = "http://localhost:8000" in firebase-config.js.

Endpoints (as called by ml-service.js):
  GET  /health                        -> {"status": "ok"}
  POST /extract-cv    (file upload)   -> {"skills": [...]}
  POST /extract-job   ({"text": ...}) -> {"skills": [...]}
  POST /recommend     ({"student_skills": [...], "internships": [...]})
                                       -> {"ranked": [ ...internship, match_score, skill_gap ]}
  GET  /adzuna-listings?what=...      -> {"jobs": [...]}   (safe stub, returns [] until you add Adzuna keys)




    conda activate fyp
    pip install fastapi uvicorn python-multipart pypdf scikit-learn spacy
    uvicorn main:app --reload


"""
import io
import re
import pandas as pd
import spacy
from fastapi import FastAPI, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from pypdf import PdfReader
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

app = FastAPI(title="SkillBridge ML Backend")

# Allow the web app (running in the browser, possibly on a different
# localhost port, or Firebase Hosting) to call this API.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

print("Loading NER skill extraction model...")
nlp = spacy.load("ner_skill_model")
print("Model loaded. ML backend ready.")

# Load the skill taxonomy (same one used in Notebook 03) to validate and
# normalise what the NER model finds. The NER model alone will sometimes
# flag CV headers/names as "skills" (e.g. "Education", "About Me") because
# it was trained on template sentences — checking against this known list
# of real technical skills removes that noise and standardises spelling
# variants (e.g. "reactjs" -> "React").
_skills_master = pd.read_csv("datasets/skills_master.csv")
_alias_to_canonical = {}
for _, row in _skills_master.iterrows():
    canonical = row["skill_name"]
    _alias_to_canonical[canonical.lower()] = canonical
    if pd.notna(row["aliases"]) and row["aliases"] != "":
        for alias in str(row["aliases"]).split(";"):
            _alias_to_canonical[alias.strip().lower()] = canonical
print(f"Loaded {len(_skills_master)} known skills for validation.")


def fix_spaced_text(text: str) -> str:
    """
    Some CV templates (e.g. Canva-designed PDFs) render text with a space
    inserted between every single character, e.g. "T e c h n i c a l". This
    breaks skill extraction completely, so we detect lines that are mostly
    single-character "words" and collapse them back into normal words.
    A double-space is treated as a real word boundary in these lines.
    """
    fixed_lines = []
    for line in text.split("\n"):
        tokens = line.split(" ")
        single_char_tokens = sum(1 for t in tokens if len(t) == 1)
        if tokens and single_char_tokens / len(tokens) > 0.4:
            words = re.split(r"\s{2,}", line)
            words = [w.replace(" ", "") for w in words]
            line = " ".join(words)
        fixed_lines.append(line)
    return "\n".join(fixed_lines)

# GET /health

@app.get("/health")
def health():
    return {"status": "ok"}


# POST /extract-cv  — file upload (PDF), returns extracted skill
@app.post("/extract-cv")
async def extract_cv(file: UploadFile = File(...)):
    raw = await file.read()
    text = ""
    try:
        reader = PdfReader(io.BytesIO(raw))
        for page in reader.pages:
            page_text = page.extract_text() or ""
            text += page_text + "\n"
    except Exception:
        # Not a valid PDF, or a plain text file was uploaded instead — fall
        # back to treating the raw bytes as text so the endpoint never
        # crashes on an unexpected upload.
        text = raw.decode("utf-8", errors="ignore")

    text = fix_spaced_text(text)
    skills = _extract_and_normalise(text)
    return {"skills": skills}



# POST /extract-job — plain text (job description), returns extracted skil
class TextPayload(BaseModel):
    text: str


@app.post("/extract-job")
def extract_job(payload: TextPayload):
    skills = _extract_and_normalise(payload.text)
    return {"skills": skills}


def _extract_and_normalise(text: str):
    """
    Run the NER model, then validate each candidate against the known
    skills taxonomy. Anything the model flagged that ISN'T a recognised
    skill or alias (e.g. a CV section header, a name, a date) is dropped.
    Recognised skills are standardised to their canonical name.
    """
    if not text or not text.strip():
        return []
    doc = nlp(text)
    seen, skills = set(), []
    for ent in doc.ents:
        name = ent.text.strip(" ,.;:()[]{}").strip()
        if not name:
            continue
        canonical = _alias_to_canonical.get(name.lower())
        if not canonical:
            continue  # not in the taxonomy -> treat as noise, discard
        key = canonical.lower()
        if key not in seen:
            seen.add(key)
            skills.append(canonical)
    return skills



# POST /recommend — ranks the internships passed in against student_skills

class RecommendPayload(BaseModel):
    student_skills: list[str]
    internships: list[dict]


@app.post("/recommend")
def recommend(payload: RecommendPayload):
    student_skills = [s.strip().lower() for s in payload.student_skills]
    internships = payload.internships

    if not internships:
        return {"ranked": []}

    # Build a text profile for the student out of their skill list, and one
    # text document per internship (description + required_skills), then
    # compare with TF-IDF + cosine similarity. Fitting fresh here (instead of
    # loading a pre-trained vectorizer) means this always works with whatever
    # real internships are currently in Firestore, not just the training data.
    job_texts = [
        f"{job.get('description', '')} {' '.join(job.get('required_skills', []) or [])}"
        for job in internships
    ]
    student_text = " ".join(payload.student_skills)

    vectorizer = TfidfVectorizer(stop_words="english", ngram_range=(1, 2))
    try:
        job_vectors = vectorizer.fit_transform(job_texts + [student_text])
        cosine_scores = cosine_similarity(job_vectors[-1], job_vectors[:-1])[0]
    except ValueError:
        # Happens if every text field was empty — fall back to zero similarity
        cosine_scores = [0.0] * len(internships)

    ranked = []
    for job, cosine in zip(internships, cosine_scores):
        required = [s.strip() for s in (job.get("required_skills") or [])]
        required_lower = [s.lower() for s in required]
        matched = [s for s in required if s.lower() in student_skills]
        missing = [s for s in required if s.lower() not in student_skills]

        overlap_ratio = len(matched) / len(required) if required else 0.0
        combined = overlap_ratio * 0.7 + float(cosine) * 0.3
        match_score = round(combined * 100)

        ranked.append({
            **job,
            "match_score": match_score,
            "skill_gap": {"matched": matched, "missing": missing},
        })

    ranked.sort(key=lambda r: r["match_score"], reverse=True)
    return {"ranked": ranked}



JSEARCH_API_KEY = "ak_4hlv7rpt22lyd29j2po1mhzbq0jyz6onn4g570rz6d75r7x"  
JSEARCH_HOST = "https://api.openwebninja.com/jsearch/search-v2"  # correct OpenWeb Ninja endpoint


@app.get("/adzuna-listings")
def adzuna_listings(what: str = "IT internship"):
    if not JSEARCH_API_KEY:
        return {"jobs": []}

    import requests
    headers = {"x-api-key": JSEARCH_API_KEY}

  
    # wording choice ("software intern", "IT internship", etc.) 
    candidate_queries = [what, "IT internship", "software engineer internship", "internship"]
    payload = None
    for q in dict.fromkeys(candidate_queries):  # de-duplicate, keep order
        params = {
            "query": f"{q} in Sri Lanka",
            "country": "lk",
            "employment_types": "INTERN",
        }
        try:
            resp = requests.get(JSEARCH_HOST, params=params, headers=headers, timeout=8)
            resp.raise_for_status()
            candidate_payload = resp.json()
        except Exception as e:
            print(f"[adzuna-listings] JSearch request failed for query '{q}': {e}")
            continue

        raw_check = candidate_payload.get("data", [])
        has_results = bool(raw_check.get("jobs") or raw_check.get("results")) if isinstance(raw_check, dict) \
            else bool(raw_check)
        if has_results:
            payload = candidate_payload
            break
        payload = candidate_payload  # keep the last attempt even if empty, as a fallback

    if payload is None:
        return {"jobs": []}

   
    raw = payload.get("data", [])
    if isinstance(raw, dict):
        results = raw.get("jobs") or raw.get("results") or []
    elif isinstance(raw, list):
        results = raw
    else:
        results = []
    results = [r for r in results if isinstance(r, dict)]

    if not results:
        print(f"[adzuna-listings] No jobs parsed. Raw payload keys: {list(payload.keys())}, "
              f"sample: {str(payload)[:500]}")

    jobs = []
    for r in results:
        description = r.get("job_description", "") or ""
        jobs.append({
            "internship_id": f"jsearch_{r.get('job_id')}",
            "title": r.get("job_title", ""),
            "description": description,
            "required_skills": _extract_and_normalise(description),
            "source": "JSearch (LinkedIn/Indeed/Glassdoor)",
            "status": "approved",
            "company_name": r.get("employer_name", "External"),
            "location": r.get("job_city") or r.get("job_country", ""),
            "posted_at": r.get("job_posted_at_timestamp"),  # unix timestamp, for newest-first sorting
            "apply_link": r.get("job_apply_link", ""),
        })
    return {"jobs": jobs}
