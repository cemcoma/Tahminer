// Puanlama kuralları. Hem sync scripti (puan hesaplamak için) hem de arayüz (bilgi göstermek için) kullanır.

export type Score = [number, number]; // [ev sahibi golü, deplasman golü]

export type MatchResult = {
  s: string; // BSD durum kodu: notstarted, 1st_half, halftime, finished ...
  g: Score | null; // skor, maç başlamadıysa null
  rc?: boolean; // maçta kırmızı kart çıktı mı (maç bitince doldurulur)
  pen?: boolean; // maçta penaltı oldu mu (maç bitince doldurulur)
};

export type RoundPrediction = {
  p: Record<string, Score>; // maç id -> tahmin edilen skor
  rc: string[]; // kırmızı kart çıkacak dediği maç id'leri (en fazla 3)
  pen: string[]; // penaltı olacak dediği maç id'leri (en fazla 3)
};

export const MAX_PICKS = 3;

// Puanlanabilir biten maç durumları
export const FINISHED_STATUSES = ['finished', 'awarded'];

// Artık değişmeyecek durumlar: bitenler + iptal/yarıda kalanlar (bunlar puan vermez)
export const CLOSED_STATUSES = [...FINISHED_STATUSES, 'cancelled', 'abandoned'];

export function isFinished(match: MatchResult | undefined): boolean {
  if (!match) return false;
  return FINISHED_STATUSES.includes(match.s);
}

// -1 ev sahibi kaybetti, 0 beraberlik, 1 ev sahibi kazandı
function outcome(score: Score): number {
  return Math.sign(score[0] - score[1]);
}

/**
 * Tek maçın skor tahmini puanı:
 *  - Tam skor: 5 (başka bonus eklenmez)
 *  - Sonuç (galibiyet tarafı / beraberlik) doğru: 1
 *  - Sonuç doğru + galibiyet + gol farkı doğru: +1
 *  - Sonuç doğru + toplam gol doğru: +1
 */
export function matchPoints(prediction: Score, actual: Score): number {
  const exactScore = prediction[0] === actual[0] && prediction[1] === actual[1];
  if (exactScore) {
    return 5;
  }

  const outcomeCorrect = outcome(prediction) === outcome(actual);
  if (!outcomeCorrect) {
    return 0;
  }

  let points = 1;

  const actualIsDraw = actual[0] === actual[1];
  const goalDifferenceCorrect = prediction[0] - prediction[1] === actual[0] - actual[1];
  if (!actualIsDraw && goalDifferenceCorrect) {
    points += 1;
  }

  const totalGoalsCorrect = prediction[0] + prediction[1] === actual[0] + actual[1];
  if (totalGoalsCorrect) {
    points += 1;
  }

  return points;
}

/**
 * Bir kullanıcının bir haftadaki toplam puanı. Her seferinde sıfırdan hesaplanır.
 *  - Biten her maç için skor tahmini puanı
 *  - Kırmızı kart dediği maçta kırmızı çıktıysa +2
 *  - Penaltı dediği maçta penaltı olduysa +2
 *  - Hafta başladıysa ve en az bir skor tahmini yaptıysa:
 *      hiç kırmızı kart hakkı kullanmadıysa +1, hiç penaltı hakkı kullanmadıysa +1
 */
export function roundPoints(
  prediction: RoundPrediction,
  matches: Record<string, MatchResult>,
  roundStarted: boolean,
): number {
  let points = 0;

  for (const matchId of Object.keys(prediction.p)) {
    const match = matches[matchId];
    if (isFinished(match) && match.g) {
      points += matchPoints(prediction.p[matchId], match.g);
    }
  }

  for (const matchId of prediction.rc) {
    const match = matches[matchId];
    if (isFinished(match) && match.rc) {
      points += 2;
    }
  }

  for (const matchId of prediction.pen) {
    const match = matches[matchId];
    if (isFinished(match) && match.pen) {
      points += 2;
    }
  }

  const playedThisRound = Object.keys(prediction.p).length > 0;
  if (roundStarted && playedThisRound) {
    if (prediction.rc.length === 0) {
      points += 1;
    }
    if (prediction.pen.length === 0) {
      points += 1;
    }
  }

  return points;
}
