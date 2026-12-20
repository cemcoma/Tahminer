import { useEffect, useRef, useState } from 'react';
import { deleteField, doc, FieldPath, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase.ts';
import { isFinished, matchPoints, MAX_PICKS, type Score } from '../scoring.ts';
import { roundLabel, type AppMeta, type Match, type Prediction, type Round } from '../types.ts';

type Props = {
  meta: AppMeta;
  uid: string;
};

// Kutulara yazılan ama henüz kaydedilmemiş değerler (string, çünkü boş olabilir)
type Draft = { home: string; away: string };

type SaveStatus = 'saving' | 'saved' | 'error';

// BSD durum kodları
const STATUS_LABELS: Record<string, string> = {
  inprogress: 'Canlı',
  '1st_half': 'Canlı · 1. yarı',
  halftime: 'Devre arası',
  '2nd_half': 'Canlı · 2. yarı',
  extra_time: 'Uzatma',
  penalties: 'Penaltılar',
  finished: 'Bitti',
  awarded: 'Hükmen',
  postponed: 'Ertelendi',
  delayed: 'Gecikti',
  cancelled: 'İptal',
  abandoned: 'Yarıda kaldı',
  suspended: 'Durduruldu',
  interrupted: 'Durduruldu',
};

function formatKickoff(match: Match): string {
  return match.t.toDate().toLocaleString('tr-TR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function parseGoal(text: string): number | null {
  if (text.trim() === '') return null;
  const value = Number(text);
  if (!Number.isInteger(value) || value < 0 || value > 20) return null;
  return value;
}

function emptyPrediction(uid: string, roundId: string): Prediction {
  return { uid, round: roundId, p: {}, rc: [], pen: [] };
}

export default function PredictPage({ meta, uid }: Props) {
  const [roundId, setRoundId] = useState(meta.current);
  const [round, setRound] = useState<Round | null>(null);
  const [prediction, setPrediction] = useState<Prediction | null>(null); // null = bu hafta hiç tahmin yok
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saveStatus, setSaveStatus] = useState<Record<string, SaveStatus>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Tahmin dokümanı aynı anda iki kez oluşturulmasın diye
  const createPromise = useRef<Promise<void> | null>(null);

  const predictionRef = doc(db, 'predictions', `${roundId}_${uid}`);

  // Hafta değişince haftanın maçlarını ve kullanıcının tahminini yükle
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setSaveStatus({});
    createPromise.current = null;

    async function load() {
      try {
        const [roundSnapshot, predictionSnapshot] = await Promise.all([
          getDoc(doc(db, 'rounds', roundId)),
          getDoc(doc(db, 'predictions', `${roundId}_${uid}`)),
        ]);
        if (cancelled) return;

        const loadedPrediction = predictionSnapshot.exists() ? (predictionSnapshot.data() as Prediction) : null;
        setRound(roundSnapshot.exists() ? (roundSnapshot.data() as Round) : null);
        setPrediction(loadedPrediction);

        const initialDrafts: Record<string, Draft> = {};
        for (const [matchId, score] of Object.entries(loadedPrediction?.p ?? {})) {
          initialDrafts[matchId] = { home: String(score[0]), away: String(score[1]) };
        }
        setDrafts(initialDrafts);
      } catch (err) {
        console.error(err);
        if (!cancelled) setError('Veriler yüklenemedi.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [roundId, uid]);

  async function ensurePredictionExists() {
    if (prediction) return;
    if (!createPromise.current) {
      createPromise.current = setDoc(predictionRef, emptyPrediction(uid, roundId)).catch((err) => {
        createPromise.current = null; // başarısız olursa bir sonraki denemede tekrar oluşturmayı dene
        throw err;
      });
    }
    await createPromise.current;
  }

  function updateDraft(matchId: string, side: 'home' | 'away', value: string) {
    setDrafts((previous) => {
      const current = previous[matchId] ?? { home: '', away: '' };
      return { ...previous, [matchId]: { ...current, [side]: value } };
    });
  }

  // Kutudan çıkınca çağrılır: iki kutu da doluysa kaydet, ikisi de boşsa tahmini sil
  async function saveScore(matchId: string) {
    const draft = drafts[matchId] ?? { home: '', away: '' };
    const home = parseGoal(draft.home);
    const away = parseGoal(draft.away);
    const saved = prediction?.p[matchId];

    const bothEmpty = draft.home.trim() === '' && draft.away.trim() === '';
    const bothValid = home !== null && away !== null;

    if (!bothEmpty && !bothValid) return; // kullanıcı hâlâ yazıyor
    if (bothEmpty && !saved) return;
    if (bothValid && saved && saved[0] === home && saved[1] === away) return; // değişmemiş

    setSaveStatus((s) => ({ ...s, [matchId]: 'saving' }));
    try {
      await ensurePredictionExists();
      const newValue: Score | null = bothValid ? [home, away] : null;
      await updateDoc(predictionRef, new FieldPath('p', matchId), newValue ?? deleteField(), 'last', matchId);

      setPrediction((previous) => {
        const base = previous ?? emptyPrediction(uid, roundId);
        const p = { ...base.p };
        if (newValue) p[matchId] = newValue;
        else delete p[matchId];
        return { ...base, p, last: matchId };
      });
      setSaveStatus((s) => ({ ...s, [matchId]: 'saved' }));
    } catch (err) {
      console.error(err);
      setSaveStatus((s) => ({ ...s, [matchId]: 'error' }));
    }
  }

  async function togglePick(kind: 'rc' | 'pen', matchId: string) {
    const currentPicks = prediction?.[kind] ?? [];
    const alreadyPicked = currentPicks.includes(matchId);
    const newPicks = alreadyPicked ? currentPicks.filter((id) => id !== matchId) : [...currentPicks, matchId];
    if (newPicks.length > MAX_PICKS) return;

    try {
      await ensurePredictionExists();
      await updateDoc(predictionRef, { [kind]: newPicks });
      setPrediction((previous) => ({ ...(previous ?? emptyPrediction(uid, roundId)), [kind]: newPicks }));
    } catch (err) {
      console.error(err);
      setError('Seçim kaydedilemedi. Hafta başlamış olabilir, sayfayı yenile.');
    }
  }

  const roundIndex = meta.rounds.indexOf(roundId);
  const previousRoundId = meta.rounds[roundIndex - 1];
  const nextRoundId = meta.rounds[roundIndex + 1];

  const now = Date.now();
  const roundStarted = round ? round.start.toMillis() <= now : false;
  // Sadece tahmine açık hafta, o da başlamadıysa düzenlenebilir (asıl kontrol firestore.rules'ta)
  const editable = round !== null && roundId === meta.open && !roundStarted;
  const redCardPicks = prediction?.rc ?? [];
  const penaltyPicks = prediction?.pen ?? [];

  const sortedMatches = round
    ? Object.entries(round.m).sort(([, x], [, y]) => x.t.toMillis() - y.t.toMillis())
    : [];

  return (
    <div>
      <div className="round-nav">
        <button disabled={!previousRoundId} onClick={() => setRoundId(previousRoundId)}>‹</button>
        <select value={roundId} onChange={(e) => setRoundId(e.target.value)}>
          {meta.rounds.map((id) => (
            <option key={id} value={id}>{roundLabel(id)}</option>
          ))}
        </select>
        <button disabled={!nextRoundId} onClick={() => setRoundId(nextRoundId)}>›</button>
      </div>

      {loading && <p className="center muted">Yükleniyor...</p>}
      {error && <p className="error">{error}</p>}

      {!loading && round && (
        <>
          <div className="card round-summary">
            <div>
              Haftalık puan: <strong>{prediction?.pts ?? 0}</strong>
            </div>
            <div className="muted small">
              🟥 Kırmızı kart hakkı: {redCardPicks.length}/{MAX_PICKS} · 🎯 Penaltı hakkı: {penaltyPicks.length}/{MAX_PICKS}
            </div>
            <div className="muted small">
              {editable &&
                'Tüm tahminler haftanın ilk maçında kilitlenir. Kırmızı kart / penaltı haklarından birini hiç kullanmazsan o tür için +1.'}
              {!editable && roundStarted && 'Bu hafta başladı, tahminler kilitli.'}
              {!editable && !roundStarted && 'Bu haftanın tahminleri, önceki hafta başlayınca açılır.'}
            </div>
            {!editable && meta.open && (
              <button className="link" onClick={() => setRoundId(meta.open!)}>
                Tahmine açık hafta: {roundLabel(meta.open)} →
              </button>
            )}
          </div>

          {sortedMatches.map(([matchId, match]) => {
            const draft = drafts[matchId] ?? { home: '', away: '' };
            const savedScore = prediction?.p[matchId];
            const redPicked = redCardPicks.includes(matchId);
            const penaltyPicked = penaltyPicks.includes(matchId);
            const finished = isFinished(match);

            return (
              <div key={matchId} className="card match">
                <div className="match-header">
                  <span className="muted small">{formatKickoff(match)}</span>
                  <span className="small">
                    {STATUS_LABELS[match.s] ?? ''}
                    {saveStatus[matchId] === 'saving' && ' kaydediliyor...'}
                    {saveStatus[matchId] === 'saved' && ' ✓ kaydedildi'}
                    {saveStatus[matchId] === 'error' && <span className="error"> kaydedilemedi</span>}
                  </span>
                </div>

                <div className="match-row">
                  <div className="team home">
                    <span>{match.h}</span>
                    <img src={match.hl} alt="" />
                  </div>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={20}
                    value={draft.home}
                    disabled={!editable}
                    onChange={(e) => updateDraft(matchId, 'home', e.target.value)}
                    onBlur={() => saveScore(matchId)}
                    aria-label={`${match.h} gol tahmini`}
                  />
                  <span>-</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={20}
                    value={draft.away}
                    disabled={!editable}
                    onChange={(e) => updateDraft(matchId, 'away', e.target.value)}
                    onBlur={() => saveScore(matchId)}
                    aria-label={`${match.a} gol tahmini`}
                  />
                  <div className="team away">
                    <img src={match.al} alt="" />
                    <span>{match.a}</span>
                  </div>
                </div>

                {match.g && (
                  <div className="result small">
                    Skor: <strong>{match.g[0]} - {match.g[1]}</strong>
                    {finished && savedScore && <> · Puan: <strong>+{matchPoints(savedScore, match.g)}</strong></>}
                    {finished && match.rc && ' · 🟥 Kırmızı kart çıktı'}
                    {finished && match.pen && ' · 🎯 Penaltı oldu'}
                  </div>
                )}

                <div className="picks">
                  <button
                    className={redPicked ? 'pick active' : 'pick'}
                    disabled={!editable ||(!redPicked && redCardPicks.length >= MAX_PICKS)}
                    onClick={() => togglePick('rc', matchId)}
                  >
                    🟥 Kırmızı kart
                  </button>
                  <button
                    className={penaltyPicked ? 'pick active' : 'pick'}
                    disabled={!editable ||(!penaltyPicked && penaltyPicks.length >= MAX_PICKS)}
                    onClick={() => togglePick('pen', matchId)}
                  >
                    🎯 Penaltı
                  </button>
                </div>
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
