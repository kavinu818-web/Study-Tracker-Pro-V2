// app-cloud.js
import {
auth, provider, signInWithPopup, onAuthStateChanged, signOut,
db, doc, setDoc, getDoc, collection, addDoc, getDocs, query, orderBy,
updateDoc, deleteDoc
} from "./firebase-template.js";

/* ---------- Utilities ---------- */
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

function routeTo(name){
$$(".nav-item").forEach(b => b.classList.toggle("active", b.dataset.route===name));
$$(".view").forEach(v => v.classList.toggle("active", v.id === `view-${name}`));
}

/* ---------- Theme ---------- */
const themeToggle = $("#themeToggle");
themeToggle?.addEventListener("change", () => {
document.documentElement.classList.toggle("dark", themeToggle.checked);
});
document.documentElement.classList.toggle("dark", window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);

/* ---------- Auth ---------- */
const signInBtn = $("#signInBtn");
const signOutBtn = $("#signOutBtn");

signInBtn?.addEventListener("click", async ()=>{
await signInWithPopup(auth, provider);
});

signOutBtn?.addEventListener("click", async ()=>{
await signOut(auth);
});

onAuthStateChanged(auth, async (user) => {
if (user){
$("#userPhoto").src = user.photoURL || $("#userPhoto").src;
$("#userName").textContent = user.displayName || "Signed User";
$("#userEmail").textContent = user.email || "";
await ensureUserDoc(user);
await loadEverything(user.uid);
} else {
$("#userPhoto").src = "https://i.pravatar.cc/80?img=12";
$("#userName").textContent = "Guest";
$("#userEmail").textContent = "guest@example.com";
// Clear UI
clearLists();
}
});

/* ---------- Firestore Structure ----------
users/{uid}
displayName, email, createdAt
subjects/{subjectId}
name, createdAt
tests/{testId}
name, type, score, createdAt
----------------------------------------- */

async function ensureUserDoc(user){
const uref = doc(db, "users", user.uid);
const snap = await getDoc(uref);
if(!snap.exists()){
await setDoc(uref, {
displayName: user.displayName || "",
email: user.email || "",
createdAt: Date.now()
});
}
}

/* ---------- Navigation ---------- */
$$(".nav-item").forEach(btn=>{
btn.addEventListener("click", ()=>{
routeTo(btn.dataset.route);
if(btn.dataset.route === "leaderboard") refreshLeaderboard();
if(btn.dataset.route === "analytics") refreshAnalyticsSubjectSelect();
if(btn.dataset.route === "grades") refreshGradesSubjectSelect();
});
});
routeTo("dashboard");

/* ---------- Subjects ---------- */
const subjectList = $("#subjectList");
const newSubjectName = $("#newSubjectName");
$("#addSubjectBtn")?.addEventListener("click", async ()=>{
const name = (newSubjectName.value || "").trim();
if(!name || !auth.currentUser) return;
const col = collection(db, "users", auth.currentUser.uid, "subjects");
await addDoc(col, { name, createdAt: Date.now() });
newSubjectName.value = "";
await loadSubjects();
});

async function loadSubjects(){
if(!auth.currentUser) return;
subjectList.innerHTML = "";
const col = collection(db, "users", auth.currentUser.uid, "subjects");
const q = query(col, orderBy("createdAt", "asc"));
const snap = await getDocs(q);
snap.forEach(docSnap=>{
const li = document.createElement("li");
li.innerHTML = `
<span>${docSnap.data().name}</span>
<div class="row gap">
<button class="btn btn-ghost" data-edit="${docSnap.id}">Rename</button>
<button class="btn btn-ghost" data-del="${docSnap.id}">Delete</button>
</div>`;
subjectList.appendChild(li);

li.querySelector(`[data-edit="${docSnap.id}"]`)?.addEventListener("click", async ()=>{
const newName = prompt("New subject name:", docSnap.data().name);
if(newName){
await updateDoc(doc(db, "users", auth.currentUser.uid, "subjects", docSnap.id), { name:newName });
await loadSubjects(); refreshSubjectSelectors();
}
});
li.querySelector(`[data-del="${docSnap.id}"]`)?.addEventListener("click", async ()=>{
// delete subject and all its tests
await cascadeDeleteSubject(auth.currentUser.uid, docSnap.id);
await loadSubjects(); refreshSubjectSelectors();
});
});
}

/* Delete subject + tests */
async function cascadeDeleteSubject(uid, subjectId){
const testsCol = collection(db, "users", uid, "subjects", subjectId, "tests");
const testsSnap = await getDocs(testsCol);
await Promise.all(testsSnap.docs.map(d => deleteDoc(doc(db, "users", uid, "subjects", subjectId, "tests", d.id))));
await deleteDoc(doc(db, "users", uid, "subjects", subjectId));
}

/* ---------- Grades (per subject tests) ---------- */
const gradesSubjectSelect = $("#gradesSubjectSelect");
const testList = $("#testList");
const testName = $("#testName");
const testType = $("#testType");
const testScore = $("#testScore");
$("#addTestBtn")?.addEventListener("click", async ()=>{
if(!auth.currentUser) return;
const subjectId = gradesSubjectSelect.value;
if(!subjectId){ alert("Choose a subject"); return; }
const name = (testName.value||"").trim();
const type = testType.value;
const score = Number(testScore.value);
if(!name || isNaN(score)) return;
await addDoc(collection(db, "users", auth.currentUser.uid, "subjects", subjectId, "tests"), {
name, type, score, createdAt: Date.now()
});
testName.value = ""; testScore.value = "";
await loadTestsFor(subjectId);
await refreshAnalyticsSubjectSelect();
await drawSubjectCharts(subjectId);
});

gradesSubjectSelect?.addEventListener("change", async ()=>{
await loadTestsFor(gradesSubjectSelect.value);
await drawSubjectCharts(gradesSubjectSelect.value);
});

async function loadTestsFor(subjectId){
testList.innerHTML = "";
if(!subjectId || !auth.currentUser) return;
const q = query(collection(db, "users", auth.currentUser.uid, "subjects", subjectId, "tests"), orderBy("createdAt","asc"));
const snap = await getDocs(q);

const tests = snap.docs.map(d => ({ id:d.id, ...d.data() }));
tests.forEach(t=>{
const li = document.createElement("li");
li.innerHTML = `
<div>
<strong>${t.name}</strong>
<div class="muted">${t.type}</div>
</div>
<div class="row gap">
<span class="badge">${t.score}%</span>
<button class="btn btn-ghost" data-edit="${t.id}">Edit</button>
<button class="btn btn-ghost" data-del="${t.id}">Delete</button>
</div>`;
testList.appendChild(li);

li.querySelector(`[data-edit="${t.id}"]`)?.addEventListener("click", async ()=>{
const newScore = Number(prompt("New score %:", t.score));
if(!isNaN(newScore)){
await updateDoc(doc(db, "users", auth.currentUser.uid, "subjects", subjectId, "tests", t.id), { score:newScore });
await loadTestsFor(subjectId); await drawSubjectCharts(subjectId);
}
});
li.querySelector(`[data-del="${t.id}"]`)?.addEventListener("click", async ()=>{
await deleteDoc(doc(db, "users", auth.currentUser.uid, "subjects", subjectId, "tests", t.id));
await loadTestsFor(subjectId); await drawSubjectCharts(subjectId);
});
});

// subject summary
const avg = tests.length ? (tests.reduce((a,b)=>a+b.score,0)/tests.length) : 0;
$("#subjectAvg").textContent = tests.length ? `${avg.toFixed(1)}%` : "—";
$("#subjectCount").textContent = tests.length ? `${tests.length}` : "—";

// dashboard bits
$("#totalTests").textContent = tests.length.toString();
}

/* ---------- Analytics (separate main section) ---------- */
const analyticsSubjectSelect = $("#analyticsSubjectSelect");
analyticsSubjectSelect?.addEventListener("change", ()=> drawAnalyticsCharts(analyticsSubjectSelect.value));

/* ---------- Leaderboard (overall average per user) ---------- */
const leaderboardList = $("#leaderboardList");
async function refreshLeaderboard(){
leaderboardList.innerHTML = "";
// For each user, compute overall average across their tests (all subjects)
const usersSnap = await getDocs(collection(db, "users"));
const results = [];
for (const u of usersSnap.docs){
const uid = u.id;
const subjectsSnap = await getDocs(collection(db, "users", uid, "subjects"));
let scores = [];
for (const s of subjectsSnap.docs){
const testsSnap = await getDocs(collection(db, "users", uid, "subjects", s.id, "tests"));
testsSnap.forEach(t => scores.push(t.data().score));
}
const avg = scores.length ? scores.reduce((a,b)=>a+b,0) / scores.length : 0;
results.push({ name: u.data().displayName || u.data().email || uid, avg });
}
results.sort((a,b)=>b.avg-a.avg);
results.forEach((r,i)=>{
const li = document.createElement("li");
li.innerHTML = `<span>${i+1}. ${r.name}</span><span class="badge">${r.avg.toFixed(1)}%</span>`;
leaderboardList.appendChild(li);
});
}

/* ---------- Charts ---------- */
let dashboardLine, subjectLine, typePie, analyticsLine, analyticsPie;

function destroyChart(c){ if(c){ c.destroy(); } }

function lineFromTests(ctx, tests){
const labels = tests.map(t => new Date(t.createdAt||Date.now()).toLocaleDateString());
const data = tests.map(t => t.score);
return new Chart(ctx, {
type:'line',
data:{ labels, datasets:[{ label:'Score %', data, tension:.3 }]},
options:{ scales:{ y:{ min:0, max:100 } } }
});
}

function pieFromTypes(ctx, tests){
const counts = { MCQ:0, SAQ:0, Overall:0 };
tests.forEach(t => { counts[t.type] = (counts[t.type]||0)+1; });
return new Chart(ctx, {
type:'pie',
data:{ labels:Object.keys(counts), datasets:[{ data:Object.values(counts) }] }
});
}

async function drawSubjectCharts(subjectId){
if(!auth.currentUser || !subjectId) return;
const qy = query(collection(db, "users", auth.currentUser.uid, "subjects", subjectId, "tests"), orderBy("createdAt","asc"));
const snap = await getDocs(qy);
const tests = snap.docs.map(d=>({ id:d.id, ...d.data() }));

destroyChart(subjectLine);
destroyChart(typePie);
if($("#subjectLine")) subjectLine = lineFromTests($("#subjectLine"), tests);
if($("#typePie")) typePie = pieFromTypes($("#typePie"), tests);
}

async function drawAnalyticsCharts(subjectId){
if(!auth.currentUser || !subjectId) return;
const qy = query(collection(db, "users", auth.currentUser.uid, "subjects", subjectId, "tests"), orderBy("createdAt","asc"));
const snap = await getDocs(qy);
const tests = snap.docs.map(d=>({id:d.id, ...d.data()}));

destroyChart(analyticsLine);
destroyChart(analyticsPie);
if($("#analyticsLine")) analyticsLine = lineFromTests($("#analyticsLine"), tests);
if($("#analyticsPie")) analyticsPie = pieFromTypes($("#analyticsPie"), tests);
}

/* ---------- Load all ---------- */
async function loadEverything(uid){
await loadSubjects();
refreshSubjectSelectors();
await refreshDashboard(uid);
await refreshLeaderboard();
}

function clearLists(){
subjectList.innerHTML = "";
testList.innerHTML = "";
leaderboardList.innerHTML = "";
}

async function refreshDashboard(uid){
// Simple demo stats: average across all subjects/tests
const subjectsSnap = await getDocs(collection(db, "users", uid, "subjects"));
let allTests = [];
for (const s of subjectsSnap.docs){
const testsSnap = await getDocs(collection(db, "users", uid, "subjects", s.id, "tests"));
testsSnap.forEach(t => allTests.push(t.data()));
}
const avg = allTests.length ? allTests.reduce((a,b)=>a+b.score,0)/allTests.length : 0;
$("#avgGrade").textContent = `${avg.toFixed(1)}%`;
$("#totalTests").textContent = `${allTests.length}`;
// Recent tests
const recent = allTests.slice(-6).reverse();
const ul = $("#recentTests");
ul.innerHTML = "";
recent.forEach(t=>{
const li = document.createElement("li");
li.innerHTML = `<span>${t.name} <span class="muted">(${t.type})</span></span><span class="badge">${t.score}%</span>`;
ul.appendChild(li);
});

// Dashboard line
destroyChart(dashboardLine);
if($("#dashboardLine")) {
const ctx = $("#dashboardLine");
const labels = recent.map((_,i)=>`#${recent.length-i}`);
const data = recent.map(t=>t.score).reverse();
dashboardLine = new Chart(ctx,{
type:'line',
data:{ labels, datasets:[{ label:'Recent Scores', data, tension:.3 }] },
options:{ scales:{ y:{ min:0, max:100 } } }
});
}
}

function refreshSubjectSelectors(){
// Fill both selectors with user subjects
[gradesSubjectSelect, analyticsSubjectSelect].forEach(sel => sel && (sel.innerHTML = ""));
if(!auth.currentUser) return;
getDocs(collection(db, "users", auth.currentUser.uid, "subjects")).then(snap=>{
snap.forEach(d=>{
[gradesSubjectSelect, analyticsSubjectSelect].forEach(sel=>{
if(!sel) return;
const opt = document.createElement("option");
opt.value = d.id; opt.textContent = d.data().name;
sel.appendChild(opt);
});
});
});
}

async function refreshAnalyticsSubjectSelect(){
refreshSubjectSelectors();
// auto draw for first subject if exists
const first = analyticsSubjectSelect?.options?.[0]?.value;
if(first) await drawAnalyticsCharts(first);
}

async function refreshGradesSubjectSelect(){
refreshSubjectSelectors();
const first = gradesSubjectSelect?.options?.[0]?.value;
if(first){
await loadTestsFor(first);
await drawSubjectCharts(first);
} else {
testList.innerHTML = "";
$("#subjectAvg").textContent = "—";
$("#subjectCount").textContent = "—";
}
}

/* ---------- Simple timer (local only) ---------- */
let timerId=null, startTime=null, elapsed=0;
const timerDisplay = $("#timerDisplay");
$("#timerStart")?.addEventListener("click", ()=>{
if(timerId) return;
startTime = Date.now() - elapsed;
timerId = setInterval(()=>{
elapsed = Date.now()-startTime;
const s = Math.floor(elapsed/1000);
const h = String(Math.floor(s/3600)).padStart(2,"0");
const m = String(Math.floor((s%3600)/60)).padStart(2,"0");
const sec = String(s%60).padStart(2,"0");
timerDisplay.textContent = `${h}:${m}:${sec}`;
}, 250);
});
$("#timerStop")?.addEventListener("click", ()=>{ clearInterval(timerId); timerId=null; });
$("#timerReset")?.addEventListener("click", ()=>{ elapsed=0; timerDisplay.textContent="00:00:00"; });

