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
  persistentSingleTabManager,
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
let applyingRemote = false;
let initialSyncDone = false;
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
    if (
      !key ||
      key.startsWith("firebase:") ||
      key.startsWith("WORKBOX") ||
      key.startsWith("sw-")
    ) {
      continue;
    }
    const val = localStorage.getItem(key);
    if (typeof val === "string" && val.length < 500_000) {
      out[key] = val;
    }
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
  try {
    const ref = doc(db, "users", uid, "workspace", "state");
    await setDoc(ref, { items, updatedAt: Date.now() }, { merge: true });
    lastSyncedSnapshot = serialized;
    setStatus("Synced", auth.currentUser?.email || "Cloud active");
  } catch (err) {
    console.error("Firestore setDoc error:", err);
    setStatus("Sync error", err?.code || err?.message || "Write blocked");
  }
}

function scheduleCloudSave(uid) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    flushToCloud(uid).catch((err) => {
      console.error("Scheduled sync error:", err);
      setStatus("Sync error", "Saved locally");
    });
  }, 400);
}

const originalSetItem = localStorage.setItem.bind(localStorage);
localStorage.setItem = function (key, value) {
  originalSetItem(key, value);
  if (
    initialSyncDone &&
    !applyingRemote &&
    auth.currentUser &&
    !String(key).startsWith("firebase:")
  ) {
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
      setStatus("Sign-in failed", err?.message || "Try again");
    }
  }
});

onAuthStateChanged(auth, async (user) => {
  if (unsubscribe) {
    unsubscribe();
    unsubscribe = null;
  }
  clearTimeout(saveTimer);
  initialSyncDone = false;

  if (!user) {
    lastSyncedSnapshot = "";
    if (authBtn) authBtn.textContent = "Sign in with Google";
    setStatus("Local workspace", "Saved on this device");
    return;
  }

  if (authBtn) authBtn.textContent = "Sign out";
  setStatus("Syncing...", "Checking cloud data");

  try {
    const ref = doc(db, "users", user.uid, "workspace", "state");
    const snap = await getDoc(ref);

    if (!snap.exists()) {
      await flushToCloud(user.uid);
    } else {
      const items = snap.data()?.items;
      if (items) {
        writeAllLocal(items);
      } else {
        lastSyncedSnapshot = JSON.stringify(readAllLocal());
      }
      setStatus("Synced", user.email || "Cloud active");
    }

    initialSyncDone = true;

    unsubscribe = onSnapshot(
      ref,
      (docSnap) => {
        if (!docSnap.exists() || docSnap.metadata.hasPendingWrites) return;
        const items = docSnap.data()?.items;
        if (items) {
          writeAllLocal(items);
          setStatus("Synced", user.email || "Cloud active");
        }
      },
      (err) => {
        console.error("Firestore watch error:", err);
        setStatus("Sync error", err?.code || "Watch failed");
      }
    );
  } catch (err) {
    console.error("Initial sync error:", err);
    setStatus("Sync error", err?.code || err?.message || "Check rules");
  }
});
