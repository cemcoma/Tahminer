import { useEffect, useState, type FormEvent } from 'react';
import { signOut } from 'firebase/auth';
import { collection, doc, getDoc, getDocs, query, updateDoc, where } from 'firebase/firestore';
import { auth, db } from '../firebase.ts';
import { roundLabel, type AppMeta, type Prediction, type UserProfile } from '../types.ts';

type Props = {
  meta: AppMeta | null;
  uid: string;
  email: string;
};

type RoundHistory = { roundId: string; points: number };

// "2026_17" -> 17 (sıralama için)
function roundNumber(roundId: string): number {
  return Number(roundId.split('_')[1]);
}

export default function ProfilePage({ meta, uid, email }: Props) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [history, setHistory] = useState<RoundHistory[]>([]);
  const [newName, setNewName] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    async function load() {
      const profileSnapshot = await getDoc(doc(db, 'users', uid));
      const loadedProfile = profileSnapshot.data() as UserProfile | undefined;
      setProfile(loadedProfile ?? null);
      setNewName(loadedProfile?.name ?? '');

      // Sadece bu sezonun tahminleri
      const predictionsSnapshot = await getDocs(query(collection(db, 'predictions'), where('uid', '==', uid)));
      const rows: RoundHistory[] = [];
      for (const predictionDoc of predictionsSnapshot.docs) {
        const prediction = predictionDoc.data() as Prediction;
        if (meta && !prediction.round.startsWith(`${meta.season}_`)) continue;
        rows.push({ roundId: prediction.round, points: prediction.pts ?? 0 });
      }
      rows.sort((x, y) => roundNumber(x.roundId) - roundNumber(y.roundId));
      setHistory(rows);
    }

    load().catch((err) => {
      console.error(err);
      setMessage('Profil yüklenemedi.');
    });
  }, [uid, meta]);

  async function saveName(event: FormEvent) {
    event.preventDefault();
    const trimmedName = newName.trim();
    if (trimmedName.length < 2 || trimmedName.length > 24) {
      setMessage('İsim 2-24 karakter olmalı.');
      return;
    }
    try {
      await updateDoc(doc(db, 'users', uid), { name: trimmedName });
      setProfile((previous) => (previous ? { ...previous, name: trimmedName } : previous));
      setMessage('İsim kaydedildi. Sıralamada bir sonraki güncellemede görünür.');
    } catch (err) {
      console.error(err);
      setMessage('İsim kaydedilemedi.');
    }
  }

  const rankIndex = meta ? meta.board.findIndex((entry) => entry.uid === uid) : -1;

  return (
    <div>
      <h2>{profile?.name ?? '...'}</h2>
      <p className="muted small">{email}</p>

      <div className="card stats">
        <div>
          <div className="big">{profile?.total ?? 0}</div>
          <div className="muted small">Toplam puan</div>
        </div>
        <div>
          <div className="big">{rankIndex >= 0 ? rankIndex + 1 : '-'}</div>
          <div className="muted small">Sıralama</div>
        </div>
      </div>

      <h3>Haftalar</h3>
      {history.length === 0 && <p className="muted">Henüz tahmin yok.</p>}
      {history.length > 0 && (
        <table className="card leaderboard">
          <tbody>
            {history.map((row) => (
              <tr key={row.roundId}>
                <td>{roundLabel(row.roundId)}</td>
                <td className="right">{row.points} puan</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3>İsim değiştir</h3>
      <form className="card inline-form" onSubmit={saveName}>
        <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={24} />
        <button type="submit" className="primary">Kaydet</button>
      </form>
      {message && <p className="info">{message}</p>}

      <button className="logout" onClick={() => signOut(auth)}>Çıkış yap</button>
    </div>
  );
}
