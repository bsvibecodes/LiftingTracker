import { initializeApp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentSingleTabManager,
  doc,
  setDoc,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const provider = new GoogleAuthProvider();
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentSingleTabManager() }),
  experimentalAutoDetectLongPolling: true
});

export function signIn() {
  return signInWithPopup(auth, provider);
}

export function signOutUser() {
  return signOut(auth);
}

const authBtn = document.getElementById("auth-btn");
const syncStatus = document.getElementById("sync-status");
const syncDetail = document.getElementById("sync-detail");

let unsubscribe = null;
let ready = false;
let saveTimer = null;
let stuckTimer = null;

function setStatus(title, detail) {
  if (syncStatus) syncStatus.textContent = title;
  if (syncDetail) syncDetail.textContent = detail;
}

async function push(user) {
  try {
    const data = JSON.stringify(window.workspace.export());
    await setDoc(doc(db, "users", user.uid, "workspace", "state"), { data, updatedAt: Date.now() }, { merge: true });
    setStatus("Synced", user.email || "Cloud active");
  } catch (err) {
    console.error(err);
    setStatus("Sync error", err?.code || "Saved on this device");
  }
}

window.onWorkspaceChange = () => {
  const user = auth.currentUser;
  if (!ready || !user) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => push(user), 800);
};

authBtn?.addEventListener("click", async () => {
  try {
    await (auth.currentUser ? signOutUser() : signIn());
  } catch (err) {
    setStatus("Sign-in failed", err?.message || "Try again");
  }
});

async function watch(user) {
  unsubscribe?.();
  unsubscribe = null;
  ready = false;
  clearTimeout(saveTimer);
  if (await window.workspace.switchAccount(user?.uid || null)) return;
  clearTimeout(stuckTimer);
  if (authBtn) authBtn.textContent = user ? "Sign out" : "Sign in with Google";
  if (!user) return setStatus("Local workspace", "Saved on this device");

  setStatus("Syncing...", "Checking cloud data");
  stuckTimer = setTimeout(() => setStatus("Can't reach cloud", "Saved on this device. Check that Firestore is set up."), 12000);
  // includeMetadataChanges: also hear when the server confirms an unchanged cached copy.
  unsubscribe = onSnapshot(doc(db, "users", user.uid, "workspace", "state"), { includeMetadataChanges: true }, (snap) => {
    // Wait for the server's copy before writing, so it is never overwritten blind.
    if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
    clearTimeout(stuckTimer);
    const data = snap.data()?.data;
    if (data) window.workspace.merge(JSON.parse(data));
    if (!ready) { ready = true; push(user); }
    else setStatus("Synced", user.email || "Cloud active");
  }, (err) => {
    console.error(err);
    clearTimeout(stuckTimer);
    setStatus("Sync error", err?.code || "Watch failed");
  });
}

const listen = () => onAuthStateChanged(auth, watch);
if (window.workspaceReady) listen();
else window.addEventListener("workspace-ready", listen, { once: true });
