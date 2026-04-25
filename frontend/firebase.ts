// Firebase configuration — Project: swiq-login-8eaa5
// Sourced from google-services.json (Android client). The same values work for
// the Firebase Web SDK on iOS / web / Expo Go.
import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getAuth, Auth } from 'firebase/auth';
import { getFirestore, Firestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyCU3VtP7HEzgz8f30PhIOUsQQ_oxAwwpbw',
  authDomain: 'swiq-login-8eaa5.firebaseapp.com',
  projectId: 'swiq-login-8eaa5',
  storageBucket: 'swiq-login-8eaa5.appspot.com',
  messagingSenderId: '929824695504',
  appId: '1:929824695504:android:e239946b0f4c52f0a92ad5',
};

// OAuth client used for Google "Continue with Google" (Web client id derived from Android id)
export const GOOGLE_OAUTH_WEB_CLIENT_ID =
  '929824695504-qpred0bhjc9ndgoq11ss1c42v7eb9keh.apps.googleusercontent.com';

let app: FirebaseApp;
if (getApps().length === 0) {
  app = initializeApp(firebaseConfig);
} else {
  app = getApp();
}

export const firebaseApp: FirebaseApp = app;
export const firebaseAuth: Auth = getAuth(app);
export const firestoreDb: Firestore = getFirestore(app);
export { firebaseConfig };
