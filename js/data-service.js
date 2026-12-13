/* ============================================================
   SkillBridge — data-service.js
   Implements the Firestore schema exactly as specified in
   instruction.md section 3 & 4:
     USERS        { email, role, created_at }
     STUDENT      { uid, name, university, extracted_skills[], cv_url }
     COMPANY      { uid, company_name, location, industry }
     INTERNSHIP   { internship_id, company_id, title, description,
                     required_skills[], source, status }
     APPLICATION  { application_id, student_id, internship_id,
                     status, applied_date }
   ============================================================ */
import { auth, db, storage } from "./firebase-config.js";
import {
  createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signOut, onAuthStateChanged, sendEmailVerification,
} from "https://www.gstatic.com/firebasejs/10.10.0/firebase-auth.js";
import {
  doc, setDoc, getDoc, updateDoc, collection, addDoc, getDocs, query, where, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.10.0/firebase-firestore.js";
import {
  ref, uploadBytes, getDownloadURL,
} from "https://www.gstatic.com/firebasejs/10.10.0/firebase-storage.js";

/* ---------------- Auth + USERS (RBAC per instruction.md section 3) ---------------- */
export async function registerUser(email, password, role) {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  const uid = cred.user.uid;
  await setDoc(doc(db, "USERS", uid), { email, role, created_at: serverTimestamp() });
  if (role === "student") {
    await setDoc(doc(db, "STUDENT", uid), { uid, name: "", university: "", extracted_skills: [], cv_url: "" });
  } else if (role === "company") {
    await setDoc(doc(db, "COMPANY", uid), { uid, company_name: "", location: "", industry: "" });
  }
  await sendEmailVerification(cred.user);   // actually sends the email — this was missing
  await signOut(auth);                      // block access until it's verified
  return { uid, email, role };
}

export async function loginUser(email, password) {
  const cred = await signInWithEmailAndPassword(auth, email, password);
  if (!cred.user.emailVerified) {
    await signOut(auth);
    throw new Error("Please verify your email before logging in — check your inbox (and spam folder) for the verification link.");
  }
  const userDoc = await getDoc(doc(db, "USERS", cred.user.uid));
  if (!userDoc.exists()) throw new Error("No USERS record found for this account.");
  const data = userDoc.data();
  if (data.suspended) throw new Error("Your account has been disabled by an administrator.");
  return { uid: cred.user.uid, email: cred.user.email, role: data.role };
}

export async function logoutUser() {
  await signOut(auth);
}

/** Role-based redirect guard for portal pages (instruction.md section 3, step 4). */
export function requireRole(expectedRole, onReady) {
  onAuthStateChanged(auth, async (user) => {
    if (!user) { window.location.href = "../auth.html"; return; }
    try {
      await user.reload(); // refresh cached emailVerified status (it doesn't auto-update)
      if (!user.emailVerified) {
        await signOut(auth);
        alert("Please verify your email before continuing. Check your inbox for the verification link.");
        window.location.href = "../auth.html";
        return;
      }
      const userDoc = await getDoc(doc(db, "USERS", user.uid));
      if (!userDoc.exists()) { window.location.href = "../auth.html"; return; }
      const userData = userDoc.data();
      if (userData.role !== expectedRole) { window.location.href = "../auth.html"; return; }
      if (userData.suspended) {
        alert("Your account has been disabled by an administrator.");
        await signOut(auth);
        window.location.href = "../auth.html";
        return;
      }
      let roleDoc = {};
      if (expectedRole === "student") roleDoc = (await getDoc(doc(db, "STUDENT", user.uid))).data() || {};
      if (expectedRole === "company") roleDoc = (await getDoc(doc(db, "COMPANY", user.uid))).data() || {};
      onReady({ uid: user.uid, email: user.email, role: userData.role, ...roleDoc });
    } catch (err) {
      
      console.error("requireRole: Firestore read failed —", err);
      alert(
        "Could not load your account data from Firestore:\n\n" + err.message +
        "\n\nThis is almost always a Firestore security rules problem — check " +
        "the Firebase Console → Firestore Database → Rules, and make sure a " +
        "signed-in user can read/write the USERS, STUDENT, COMPANY, " +
        "INTERNSHIP and APPLICATION collections."
      );
    }
  });
}

/* ---------------- STUDENT ---------------- */
export async function getStudent(uid) {
  const snap = await getDoc(doc(db, "STUDENT", uid));
  return snap.exists() ? snap.data() : null;
}
export async function getAllStudents() {
  const snap = await getDocs(collection(db, "STUDENT"));
  return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
}
export async function saveStudent(uid, data) {
  await setDoc(doc(db, "STUDENT", uid), data, { merge: true });
}

/** Upload a CV PDF to Firebase Storage and return its download URL
    (instruction.md, Phase A, steps 1-2). */
export async function uploadCV(uid, file) {
  const storageRef = ref(storage, `cvs/${uid}/${file.name}`);
  await uploadBytes(storageRef, file);
  return await getDownloadURL(storageRef);
}

/* ---------------- COMPANY ---------------- */
export async function getCompany(uid) {
  const snap = await getDoc(doc(db, "COMPANY", uid));
  return snap.exists() ? snap.data() : null;
}
export async function getAllCompanies() {
  const snap = await getDocs(collection(db, "COMPANY"));
  return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
}
export async function saveCompany(uid, data) {
  await setDoc(doc(db, "COMPANY", uid), data, { merge: true });
}

/* ---------------- INTERNSHIP ---------------- */
export async function createInternship(companyId, { title, description, location, required_skills }) {
  const docRef = await addDoc(collection(db, "INTERNSHIP"), {
    company_id: companyId, title, description, location,
    required_skills, source: "Local", status: "pending",
    created_at: serverTimestamp(),
  });
  return docRef.id;
}
export async function getInternships() {
  const snap = await getDocs(collection(db, "INTERNSHIP"));
  return snap.docs.map((d) => ({ internship_id: d.id, ...d.data() }));
}
export async function getInternshipsByCompany(companyId) {
  const q = query(collection(db, "INTERNSHIP"), where("company_id", "==", companyId));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ internship_id: d.id, ...d.data() }));
}
export async function updateInternshipStatus(internshipId, status) {
  await updateDoc(doc(db, "INTERNSHIP", internshipId), { status });
}

/* ---------------- EXTERNAL_CACHE (JSearch results, cached to protect the free API quota) ----------------
   Single doc EXTERNAL_CACHE/latest = { jobs: [...], fetched_at: serverTimestamp() }
   Rather than every student login calling the JSearch API directly (which
   has only 200 free requests/month), the first student to load the page
   after the cache goes stale triggers a refresh; everyone else reads the
   cached copy straight from Firestore. */
export async function getCachedExternalInternships() {
  const snap = await getDoc(doc(db, "EXTERNAL_CACHE", "latest"));
  if (!snap.exists()) return null;
  const data = snap.data();
  return { jobs: data.jobs || [], fetchedAt: data.fetched_at ? data.fetched_at.toMillis() : 0 };
}

export async function saveCachedExternalInternships(jobs) {
  await setDoc(doc(db, "EXTERNAL_CACHE", "latest"), { jobs, fetched_at: serverTimestamp() });
}

/* ---------------- APPLICATION ---------------- */
export async function createApplication(studentId, internshipId) {
  const docRef = await addDoc(collection(db, "APPLICATION"), {
    student_id: studentId, internship_id: internshipId,
    status: "pending", applied_date: serverTimestamp(),
  });
  return docRef.id;
}
export async function getApplications() {
  const snap = await getDocs(collection(db, "APPLICATION"));
  return snap.docs.map((d) => ({ application_id: d.id, ...d.data() }));
}
export async function getApplicationsByStudent(studentId) {
  const q = query(collection(db, "APPLICATION"), where("student_id", "==", studentId));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ application_id: d.id, ...d.data() }));
}
export async function updateApplicationStatus(applicationId, status) {
  await updateDoc(doc(db, "APPLICATION", applicationId), { status });
}

/* ---------------- Admin: USERS management ---------------- */
export async function getAllUsers() {
  const snap = await getDocs(collection(db, "USERS"));
  return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
}
export async function setUserSuspended(uid, suspended) {
  await updateDoc(doc(db, "USERS", uid), { suspended });
}
