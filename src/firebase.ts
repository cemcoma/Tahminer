import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

// Firebase Console > Project settings > Your apps > Web app config.
// Bu değerler gizli değil, tarayıcıya zaten gidiyor; güvenliği firestore.rules sağlıyor.
const firebaseConfig = {
  apiKey: 'TODO',
  authDomain: 'TODO.firebaseapp.com',
  projectId: 'TODO',
  storageBucket: 'TODO.firebasestorage.app',
  messagingSenderId: 'TODO',
  appId: 'TODO',
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
auth.languageCode = 'tr'; // şifre sıfırlama e-postası Türkçe gelsin

export const db = getFirestore(app);
