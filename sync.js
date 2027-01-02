import { initializeApp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  doc, getDocFromServer, setDoc, onSnapshot
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const provider = new GoogleAuthProvider();
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  experimentalAutoDetectLongPolling: true
});

export function signIn() { return signInWithPopup(auth, provider); }
export function signOutUser() { return signOut(auth); }

const authBtn = document.getElementById("auth-btn");
const syncStatus = document.getElementById("sync-status");
const syncDetail = document.getElementById("sync-detail");
const retryBtn = document.createElement("button");
retryBtn.type = "button";
retryBtn.className = "subtle";
retryBtn.textContent = "Retry cloud sync";
retryBtn.hidden = true;
authBtn?.after(retryBtn);

let unsubscribe = null;
let ready = false;
let saveTimer = null;
let generation = 0;
let failed = false;
let writing = false;
let pendingWrite = null;

// Firestore caps a document near 1 MB, so large logs are stored gzipped. Small ones stay readable by older copies of the app.
const through = (bytes, stream) => new Response(new Blob([bytes]).stream().pipeThrough(stream));
async function pack(text) {
  if (text.length < 600000 || !window.CompressionStream) return text;
  const bytes = new Uint8Array(await through(text, new CompressionStream("gzip")).arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return "gz:" + btoa(binary);
}
async function unpack(data) {
  if (!data?.startsWith("gz:")) return data;
  return through(Uint8Array.from(atob(data.slice(3)), c => c.charCodeAt(0)), new DecompressionStream("gzip")).text();
}

function setStatus(title, detail) {
  if (syncStatus) syncStatus.textContent = title;
  if (syncDetail) syncDetail.textContent = detail;
  window.dispatchEvent(new CustomEvent('workspace-status',{detail:title}));
}

function failureDetail(err) {
  const code = String(err?.code || "");
  if (!navigator.onLine) return "You are offline. Your log remains saved on this device.";
  if (code.includes("permission-denied")) return "Firestore denied access. Check the project’s user-specific rules.";
  if (code.includes("unauthenticated")) return "Your sign-in has expired. Sign out and sign in again.";
  if (code.includes("timeout") || code.includes("unavailable")) return "Could not reach Firestore. Check your connection and retry.";
  return code ? "Cloud sync failed (" + code + "). Your log remains on this device." : "Cloud sync failed. Your log remains on this device.";
}

function showFailure(err, current) {
  if (current !== generation) return;
  failed = true;
  ready = false;
  retryBtn.hidden = false;
  setStatus("Sync error", failureDetail(err));
  console.warn("Tracker cloud sync:", err?.code || "unknown");
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject({ code: "timeout" }), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function push(user, current) {
  if (current !== generation || auth.currentUser?.uid !== user.uid || !ready) return;
  if (writing) { pendingWrite = { user, current }; return; }
  writing = true;
  const waiting = setTimeout(() => {
    if (current === generation) setStatus("Waiting for connection", "Your changes are saved on this device.");
  }, 20000);
  try {
    setStatus("Syncing...", "Saving your workspace to the cloud");
    const data = await pack(JSON.stringify(window.workspace.export()));
    await setDoc(doc(db, "users", user.uid, "workspace", "state"),
      { data, updatedAt: Date.now() }, { merge: true });
    if (current === generation) {
      failed = false;
      retryBtn.hidden = true;
      setStatus("Synced", user.email || "Cloud active");
    }
  } catch (err) {
    showFailure(err, current);
  } finally {
    clearTimeout(waiting);
    writing = false;
    const next = pendingWrite;
    pendingWrite = null;
    if (next && next.current === generation && ready) void push(next.user, next.current);
  }
}

window.onWorkspaceChange = () => {
  const user = auth.currentUser;
  if (!ready || !user) return;
  clearTimeout(saveTimer);
  const current = generation;
  saveTimer = setTimeout(() => void push(user, current), 800);
};

authBtn?.addEventListener("click", async () => {
  try {
    await (auth.currentUser ? signOutUser() : signIn());
  } catch (err) {
    const code = String(err?.code || "");
    setStatus("Sign-in failed", code === "auth/popup-blocked"
      ? "Allow the Google sign-in popup and try again."
      : code === "auth/popup-closed-by-user" ? "The sign-in window was closed. Try again."
      : "Google sign-in failed" + (code ? " (" + code + ")." : "."));
  }
});

async function watch(user) {
  const google = user?.providerData?.find(p => p.providerId === 'google.com');
  window.trainingFirstName = (google?.displayName || user?.displayName || '').trim().split(/\s+/)[0];
  window.dispatchEvent(new Event('training-profile'));
  const current = ++generation;
  unsubscribe?.();
  unsubscribe = null;
  ready = false;
  failed = false;
  retryBtn.hidden = true;
  clearTimeout(saveTimer);
  try {
    if (await window.workspace.switchAccount(user?.uid || null)) return;
    if (current !== generation) return;
    if (authBtn) authBtn.textContent = user ? "Sign out" : "Sign in with Google";
    if (!user) { setStatus("Local workspace", "Saved on this device"); return; }
    setStatus("Syncing...", "Checking cloud data");
    const ref = doc(db, "users", user.uid, "workspace", "state");
    // Require a server read before uploading anything. A cached snapshot alone
    // cannot establish whether this account already has a cloud workspace.
    const snap = await withTimeout(getDocFromServer(ref), 20000);
    if (current !== generation || auth.currentUser?.uid !== user.uid) return;
    const remote = await unpack(snap.data()?.data);
    if (remote) window.workspace.merge(JSON.parse(remote));
    ready = true;
    unsubscribe = onSnapshot(ref, { includeMetadataChanges: true }, async update => {
      if (current !== generation || update.metadata.fromCache || update.metadata.hasPendingWrites) return;
      try {
        const data = await unpack(update.data()?.data);
        if (current !== generation) return;
        if (data) window.workspace.merge(JSON.parse(data));
        if (!writing) setStatus("Synced", user.email || "Cloud active");
      } catch (err) { showFailure(err, current); }
    }, err => showFailure(err, current));
    if (!remote || JSON.stringify(window.workspace.export()) !== remote) await push(user, current);
    else setStatus("Synced", user.email || "Cloud active");
  } catch (err) {
    showFailure(err, current);
  }
}

retryBtn.addEventListener("click", () => { if (auth.currentUser) void watch(auth.currentUser); });
window.addEventListener("online", () => { if (failed && auth.currentUser) void watch(auth.currentUser); });
const listen = () => onAuthStateChanged(auth, user => void watch(user), err => {
  setStatus("Sign-in failed", err?.code || "Try again");
});
if (window.workspaceReady) listen();
else window.addEventListener("workspace-ready", listen, { once: true });
