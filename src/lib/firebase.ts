import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAnalytics, isSupported as isAnalyticsSupported } from 'firebase/analytics';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { isAllowedGoogleEmail, normalizeEmail } from '../../shared/authAllowlist';
import { firebaseConfig } from './firebaseConfig';

export const firebaseApp =
  getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const auth = getAuth(firebaseApp);

// CRITICAL: Connect specifically to the user's named Firestore database 'call-put'
export const db = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

let analyticsStarted = false;
export function initFirebaseAnalytics(): void {
  if (analyticsStarted || typeof window === 'undefined') return;
  analyticsStarted = true;
  void isAnalyticsSupported()
    .then((supported) => {
      if (supported) getAnalytics(firebaseApp);
    })
    .catch(() => {
      // Analytics is optional and may be blocked in some browsers
    });
}

export async function signInWithAllowedGoogle(): Promise<{
  user: User;
  idToken: string;
  email: string;
}> {
  const credential = await signInWithPopup(auth, googleProvider);
  const user = credential.user;
  const email = normalizeEmail(user.email);

  if (!email || !isAllowedGoogleEmail(email)) {
    await signOut(auth).catch(() => {});
    throw new Error(
      `Access denied. ${email || 'This Google account'} is not on the authorized users list.`
    );
  }

  const idToken = await user.getIdToken(true);
  return { user, idToken, email };
}

export async function signOutFirebase(): Promise<void> {
  try {
    await signOut(auth);
  } catch {
    // ignore if already signed out
  }
}
