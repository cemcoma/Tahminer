import { useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
} from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import { auth, db } from '../firebase.ts';

type Mode = 'login' | 'register' | 'forgot';

const ERROR_MESSAGES: Record<string, string> = {
  'auth/invalid-credential': 'E-posta veya şifre hatalı.',
  'auth/invalid-email': 'Geçersiz e-posta adresi.',
  'auth/email-already-in-use': 'Bu e-posta ile zaten bir hesap var.',
  'auth/weak-password': 'Şifre en az 6 karakter olmalı.',
  'auth/too-many-requests': 'Çok fazla deneme yapıldı, biraz sonra tekrar dene.',
  'auth/network-request-failed': 'İnternet bağlantısını kontrol et.',
};

function errorMessage(error: any): string {
  return ERROR_MESSAGES[error?.code] ?? 'Bir hata oldu: ' + (error?.message ?? error);
}

export default function AuthPage() {
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  function switchMode(newMode: Mode) {
    setMode(newMode);
    setError('');
    setInfo('');
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setInfo('');
    setBusy(true);

    try {
      if (mode === 'login') {
        await signInWithEmailAndPassword(auth, email, password);
      }

      if (mode === 'register') {
        const trimmedName = name.trim();
        if (trimmedName.length < 2 || trimmedName.length > 24) {
          setError('İsim 2-24 karakter olmalı.');
          return;
        }
        const credential = await createUserWithEmailAndPassword(auth, email, password);
        await setDoc(doc(db, 'users', credential.user.uid), { name: trimmedName, total: 0 });
      }

      if (mode === 'forgot') {
        await sendPasswordResetEmail(auth, email);
        setInfo('Şifre sıfırlama bağlantısı e-postana gönderildi. Spam klasörüne de bak.');
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <h1>BabaTahmin</h1>
      <p className="muted">Süper Lig skor tahmin oyunu</p>

      <form className="card" onSubmit={handleSubmit}>
        {mode === 'register' && (
          <label>
            İsim
            <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={24} />
          </label>
        )}

        <label>
          E-posta
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        </label>

        {mode !== 'forgot' && (
          <label>
            Şifre
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
          </label>
        )}

        {error && <p className="error">{error}</p>}
        {info && <p className="info">{info}</p>}

        <button type="submit" className="primary" disabled={busy}>
          {mode === 'login' && 'Giriş yap'}
          {mode === 'register' && 'Kayıt ol'}
          {mode === 'forgot' && 'Sıfırlama bağlantısı gönder'}
        </button>
      </form>

      <div className="auth-links">
        {mode !== 'login' && <button className="link" onClick={() => switchMode('login')}>Giriş yap</button>}
        {mode !== 'register' && <button className="link" onClick={() => switchMode('register')}>Hesap oluştur</button>}
        {mode !== 'forgot' && <button className="link" onClick={() => switchMode('forgot')}>Şifremi unuttum</button>}
      </div>
    </div>
  );
}
