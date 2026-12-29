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
