// ============================================================
//  Anecdotes-E  -  Firebase settings
//  Replace every "YOUR_..." value with the config from your Firebase project.
//  (Project settings > General > Your apps > Web app > SDK setup and configuration)
//  These values are safe to publish. Access is protected by the Firestore rules in README.md.
// ============================================================
export const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

// The admin account. It does not need to be a real email address.
// Create it in Firebase: Authentication > Users > Add user, and set the password THERE.
// Never write the password in this file.
export const ADMIN_EMAIL = "admin@anecdotes-e.com";
