import { initializeApp } from "https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  getDoc,
  setDoc,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const provider = new GoogleAuthProvider();
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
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
let applyingRemote = false;
let saveTimer = null;
let lastSyncedSnapshot = "";

function setStatus(title, detail) {
  if (syncStatus) syncStatus.textContent = title;
  if (syncDetail) syncDetail.textContent = detail;
}

function readAllLocal() {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || key.startsWith("firebase:")) continue;
    out[key] = localStorage.getItem(key);
  }
  return out;
}

function writeAllLocal(items) {
  if (!items || typeof items !== "object") return;
  const nextSerialized = JSON.stringify(items);
  if (nextSerialized === lastSyncedSnapshot) return;

  applyingRemote = true;
  let changed = false;
  Object.entries(items).forEach(([k, v]) => {
    if (typeof v === "string" && localStorage.getItem(k) !== v) {
      localStorage.setItem(k, v);
      changed = true;
    }
  });
  lastSyncedSnapshot = nextSerialized;
  applyingRemote = false;

  if (changed) {
    window.dispatchEvent(new Event("storage"));
  }
}

async function flushToCloud(uid) {
  const items = readAllLocal();
  const serialized = JSON.stringify(items);
  if (serialized === lastSyncedSnapshot) {
    setStatus("Synced", auth.currentUser?.email || "Cloud active");
    return;
  }

  setStatus("Syncing...", "Saving to cloud");
  const ref = doc(db, "users", uid, "workspace", "state");
  await setDoc(ref, { items, updatedAt: Date.now() }, { merge: true });
  lastSyncedSnapshot = serialized;
  setStatus("Synced", auth.currentUser?.email || "Cloud active");
}

function scheduleCloudSave(uid) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    flushToCloud(uid).catch(() => setStatus("Sync error", "Saved locally"));
  }, 400);
}

const originalSetItem = localStorage.setItem.bind(localStorage);
localStorage.setItem = function (key, value) {
  originalSetItem(key, value);
  if (!applyingRemote && auth.currentUser && !String(key).startsWith("firebase:")) {
    scheduleCloudSave(auth.currentUser.uid);
  }
};

authBtn?.addEventListener("click", async () => {
  if (auth.currentUser) {
    clearTimeout(saveTimer);
    await signOutUser();
  } else {
    try {
      await signIn();
    } catch (err) {
      setStatus("Sign-in failed", err.message || "Try again");
    }
  }
});

onAuthStateChanged(auth, async (user) => {
  if (unsubscribe) {
    unsubscribe();
    unsubscribe = null;
  }
  clearTimeout(saveTimer);

  if (!user) {
    lastSyncedSnapshot = "";
    if (authBtn) authBtn.textContent = "Sign in with Google";
    setStatus("Local workspace", "Saved on this device");
    return;
  }

  if (authBtn) authBtn.textContent = "Sign out";
  setStatus("Syncing...", "Checking cloud data");

  const ref = doc(db, "users", user.uid, "workspace", "state");
  const snap = await getDoc(ref);

  if (!snap.exists()) {
    await flushToCloud(user.uid);
  } else if (snap.data()?.items) {
    writeAllLocal(snap.data().items);
    setStatus("Synced", user.email || "Cloud active");
  }

  unsubscribe = onSnapshot(ref, (docSnap) => {
    if (!docSnap.exists() || docSnap.metadata.hasPendingWrites) return;
    const items = docSnap.data()?.items;
    if (items) {
      writeAllLocal(items);
      setStatus("Synced", user.email || "Cloud active");
    }
  });
});
