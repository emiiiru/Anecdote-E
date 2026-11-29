// ============================================================
//  Anecdotes-E  -  Firebase settings
//  These values come from the "anecdotes-e" Firebase project.
//  (Project settings > General > Your apps > Web app > SDK setup and configuration)
//  These values are safe to publish. Access is protected by the Firestore rules in README.md.
// ============================================================
export const firebaseConfig = {
  apiKey: "AIzaSyCESVEDC7xRB63YcSDBen8tB0WOJGyIRI4",
  authDomain: "anecdotes-e.firebaseapp.com",
  projectId: "anecdotes-e",
  storageBucket: "anecdotes-e.firebasestorage.app",
  messagingSenderId: "7612206470",
  appId: "1:7612206470:web:a8a31adf04349e6fa23007"
};

// The admin account. It does not need to be a real email address.
// Create it in Firebase: Authentication > Users > Add user, and set the password THERE.
// Never write the password in this file.
export const ADMIN_EMAIL = "admin@anecdotes-e.com";
