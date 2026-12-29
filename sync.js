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

export function watchUserWorkspace(uid, onRemoteData) {
  const ref = doc(db, "users", uid, "workspace", "state");
  return onSnapshot(ref, (snap) => {
    if (snap.exists()) onRemoteData(snap.data());
  });
}

export function saveUserWorkspace(uid, payload) {
  const ref = doc(db, "users", uid, "workspace", "state");
  return setDoc(ref, { ...payload, updatedAt: Date.now() }, { merge: true });
}

const authBtn = document.getElementById("auth-btn");
const syncStatus = document.getElementById("sync-status");
const syncDetail = document.getElementById("sync-detail");

let unsubscribe = null;
let applyingRemote = false;

function setStatus(title, detail) {
  if (syncStatus) syncStatus.textContent = title;
  if (syncDetail) syncDetail.textContent = detail;
}

function readAllLocal() {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key) out[key] = localStorage.getItem(key);
  }
  return out;
}

function writeAllLocal(items) {
  if (!items || typeof items !== "object") return;
  applyingRemote = true;
  Object.entries(items).forEach(([k, v]) => {
    if (typeof v === "string") localStorage.setItem(k, v);
  });
  applyingRemote = false;
  window.dispatchEvent(new Event("storage"));
}

const originalSetItem = localStorage.setItem.bind(localStorage);
localStorage.setItem = function (key, value) {
  originalSetItem(key, value);
  if (!applyingRemote && auth.currentUser) {
    setStatus("Syncing...", "Saving to cloud");
    saveUserWorkspace(auth.currentUser.uid, { items: readAllLocal() })
      .then(() => setStatus("Synced", auth.currentUser.email || "Cloud active"))
      .catch(() => setStatus("Sync error", "Saved locally"));
  }
};

authBtn?.addEventListener("click", async () => {
  if (auth.currentUser) {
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

  if (!user) {
    if (authBtn) authBtn.textContent = "Sign in with Google";
    setStatus("Local workspace", "Saved on this device");
    return;
  }

  if (authBtn) authBtn.textContent = "Sign out";
  setStatus("Syncing...", "Checking cloud data");

  const ref = doc(db, "users", user.uid, "workspace", "state");
  const snap = await getDoc(ref);

  if (!snap.exists()) {
    await saveUserWorkspace(user.uid, { items: readAllLocal() });
  } else if (snap.data().items) {
    writeAllLocal(snap.data().items);
  }

  setStatus("Synced", user.email || "Cloud active");

  unsubscribe = watchUserWorkspace(user.uid, (data) => {
    if (data.items) {
      writeAllLocal(data.items);
      setStatus("Synced", user.email || "Cloud active");
    }
  });
});
