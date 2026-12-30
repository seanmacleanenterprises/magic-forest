import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write'
});

export function handleFirestoreError(error, operationType, path) {
  const u = auth.currentUser;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid ?? null,
      email: u?.email ?? null,
      emailVerified: u?.emailVerified ?? null,
      isAnonymous: u?.isAnonymous ?? null,
      tenantId: u?.tenantId ?? null,
      providerInfo:
        u?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email
        })) || []
    }
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function getStandaloneUrl() {
  const standaloneUrl = new URL(window.location.href);
  if (standaloneUrl.hostname === '127.0.0.1') {
    standaloneUrl.hostname = 'localhost';
  }
  return standaloneUrl.toString();
}

export function isEmbeddedPreview() {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export async function signInWithGoogle() {
  const standaloneUrl = new URL(window.location.href);
  if (standaloneUrl.hostname === '127.0.0.1') {
    standaloneUrl.hostname = 'localhost';
    window.location.replace(standaloneUrl.toString());
    return { redirected: true, user: null };
  }

  try {
    const provider = new GoogleAuthProvider();
    const result = await signInWithPopup(auth, provider);
    return { user: result.user, fallbackUrl: null, errorCode: null };
  } catch (err) {
    const code = err?.code || '';
    const popupFallbackCodes = new Set([
      'auth/popup-blocked',
      'auth/popup-closed-by-user',
      'auth/cancelled-popup-request',
      'auth/unauthorized-domain'
    ]);
    if (popupFallbackCodes.has(code) || isEmbeddedPreview()) {
      return {
        user: null,
        fallbackUrl: getStandaloneUrl(),
        errorCode: code || 'embedded-preview',
        message: err?.message || 'Sign-in popup could not complete in this frame.'
      };
    }
    throw err;
  }
}

export async function signOutUser() {
  await signOut(auth);
}

export function subscribeAuthAndSettlements(onAuthChange, onSettlementsChange, onError) {
  let unsubSettlements = null;
  const unsubAuth = onAuthStateChanged(auth, (user) => {
    if (unsubSettlements) {
      unsubSettlements();
      unsubSettlements = null;
    }
    onAuthChange(user);
    if (!user) {
      onSettlementsChange([]);
      return;
    }

    const q = query(
      collection(db, 'settlements'),
      where('ownerId', '==', user.uid)
    );
    unsubSettlements = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => {
            const ta = a.updatedAt?.toMillis?.() || 0;
            const tb = b.updatedAt?.toMillis?.() || 0;
            return tb - ta;
          });
        onSettlementsChange(rows);
      },
      (err) => {
        if (onError) onError(err);
        handleFirestoreError(err, OperationType.LIST, 'settlements');
      }
    );
  });

  return () => {
    if (unsubSettlements) unsubSettlements();
    unsubAuth();
  };
}

const VALID_ARCHETYPES = new Set(['fairy', 'sprite', 'imp', 'sporeling']);

export async function saveSettlement({
  slotId = null,
  name,
  archetype,
  tier,
  dayCount,
  buildingCount,
  stateJson
}) {
  if (!auth.currentUser) {
    const signRes = await signInWithGoogle();
    if (!signRes.user) {
      return { saved: false, ...signRes };
    }
  }

  const user = auth.currentUser;
  const cleanName = String(name || 'New Hearth Ridge').trim().slice(0, 60) || 'New Hearth Ridge';
  const cleanArch = VALID_ARCHETYPES.has(archetype) ? archetype : 'fairy';
  const cleanTier = String(tier || 'Refugee Camp').trim().slice(0, 40) || 'Refugee Camp';
  const cleanDay = Math.max(1, Math.min(9999, Math.floor(Number(dayCount) || 1)));
  const cleanBuildings = Math.max(0, Math.min(500, Math.floor(Number(buildingCount) || 1)));
  const cleanJson = String(stateJson || '{}');
  if (cleanJson.length > 120000) {
    throw new Error('Settlement snapshot exceeds maximum save size.');
  }

  if (slotId) {
    const path = `settlements/${slotId}`;
    try {
      await updateDoc(doc(db, 'settlements', slotId), {
        name: cleanName,
        archetype: cleanArch,
        tier: cleanTier,
        dayCount: cleanDay,
        buildingCount: cleanBuildings,
        stateJson: cleanJson,
        updatedAt: serverTimestamp()
      });
      return { saved: true, id: slotId };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  } else {
    const path = 'settlements';
    try {
      const ref = await addDoc(collection(db, 'settlements'), {
        ownerId: user.uid,
        name: cleanName,
        archetype: cleanArch,
        tier: cleanTier,
        dayCount: cleanDay,
        buildingCount: cleanBuildings,
        stateJson: cleanJson,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      return { saved: true, id: ref.id };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  }
}

export async function deleteSettlement(slotId) {
  if (!auth.currentUser || !slotId) return;
  const path = `settlements/${slotId}`;
  try {
    await deleteDoc(doc(db, 'settlements', slotId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
