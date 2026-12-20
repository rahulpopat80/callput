export interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
  firestoreDatabaseId: string;
}

/**
 * Public Firebase web client configuration (rahulcallput).
 * Security is enforced by Firebase Auth + Firestore Security Rules on database `call-put`.
 */
export const firebaseConfig: FirebaseClientConfig = {
  apiKey:
    import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyDp53H3B9I8D2dLlgnKZTtmPhQAt0Rwn70',
  authDomain:
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'rahulcallput.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'rahulcallput',
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'rahulcallput.firebasestorage.app',
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '875093733449',
  appId:
    import.meta.env.VITE_FIREBASE_APP_ID ||
    '1:875093733449:web:26c8ad7d27f78af3f38f98',
  measurementId:
    import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-4XXHQ8EFZP',
  firestoreDatabaseId:
    import.meta.env.VITE_FIREBASE_DATABASE_ID || 'call-put',
};

/**
 * Public Web Push VAPID key (safe for browser distribution).
 * Private VAPID key lives ONLY in server environment variables.
 */
export const DEFAULT_PUBLIC_VAPID_KEY =
  import.meta.env.VITE_VAPID_PUBLIC_KEY ||
  'BA8JuuW1HTJ38kNtC3ke1ne8wkbFEVnusYwyKMxYxehq2LcdWARrtm-QRjShIQ1qgelERt3z0VefF3QnIvJLf4o';
