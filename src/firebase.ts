import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

// Firebase Console > Project settings > Your apps > Web app config.
// Bu değerler gizli değil, tarayıcıya zaten gidiyor; güvenliği firestore.rules sağlıyor.
const firebaseConfig = {
  apiKey: 'AIzaSyCejnM-YtELsleZzDCcBT5frhIlSl_hSR4',
  authDomain: 'tahminer.firebaseapp.com',
  projectId: 'tahminer',
  storageBucket: 'tahminer.firebasestorage.app',
  messagingSenderId: '897086351714',
  appId: '1:897086351714:web:546c5ef0c5fece79f6643b',
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
auth.languageCode = 'tr'; // şifre sıfırlama e-postası Türkçe gelsin

export const db = getFirestore(app);
