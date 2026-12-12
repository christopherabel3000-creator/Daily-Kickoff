// Firebase settings for the shared online world. Paste the web app config from the Firebase console here
// (Project settings > General > Your apps). These values are not secret; the database rules protect the data.
// While apiKey is empty the app offers only the offline practice world.
export const FIREBASE = {
  apiKey: '',
  authDomain: '',
  databaseURL: '',
  projectId: '',
};

// Used by tests to point the app at a local stand-in for Firebase. Leave as they are.
export const AUTH_BASE = 'https://identitytoolkit.googleapis.com/v1';
export const TOKEN_BASE = 'https://securetoken.googleapis.com/v1';
