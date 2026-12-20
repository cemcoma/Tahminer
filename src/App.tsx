import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase.ts';
import type { AppMeta } from './types.ts';
import AuthPage from './pages/AuthPage.tsx';
import PredictPage from './pages/PredictPage.tsx';
import LeaderboardPage from './pages/LeaderboardPage.tsx';
import ProfilePage from './pages/ProfilePage.tsx';

type Tab = 'predict' | 'leaderboard' | 'profile';

export default function App() {
  // undefined = henüz bilinmiyor (yükleniyor), null = giriş yapılmamış
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [meta, setMeta] = useState<AppMeta | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>('predict');

  // Firebase oturumu cihazda saklıyor (refresh token dahil), sayfa yenilenince burası kullanıcıyı geri verir
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => setUser(currentUser));
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!user) return;
    getDoc(doc(db, 'meta', 'app'))
      .then((snapshot) => setMeta(snapshot.exists() ? (snapshot.data() as AppMeta) : null))
      .catch((error) => {
        console.error(error);
        setMeta(null);
      });
  }, [user]);

  if (user === undefined) {
    return <p className="center muted">Yükleniyor...</p>;
  }

  if (user === null) {
    return <AuthPage />;
  }

  if (meta === undefined) {
    return <p className="center muted">Yükleniyor...</p>;
  }

  return (
    <div className="app">
      <header className="top-bar">BabaTahmin · Süper Lig</header>

      <main className="content">
        {meta === null && <p className="center muted">Henüz maç verisi yok. Sync scripti en az bir kez çalışmalı.</p>}
        {meta && tab === 'predict' && <PredictPage meta={meta} uid={user.uid} />}
        {meta && tab === 'leaderboard' && <LeaderboardPage meta={meta} uid={user.uid} />}
        {tab === 'profile' && <ProfilePage meta={meta} uid={user.uid} email={user.email ?? ''} />}
      </main>

      <nav className="tab-bar">
        <button className={tab === 'predict' ? 'active' : ''} onClick={() => setTab('predict')}>
          ⚽ Tahmin
        </button>
        <button className={tab === 'leaderboard' ? 'active' : ''} onClick={() => setTab('leaderboard')}>
          🏆 Sıralama
        </button>
        <button className={tab === 'profile' ? 'active' : ''} onClick={() => setTab('profile')}>
          👤 Profil
        </button>
      </nav>
    </div>
  );
}
