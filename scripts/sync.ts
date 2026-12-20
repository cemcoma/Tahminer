// GitHub Actions'ta 30 dakikada bir çalışır (lokal: npm run sync, key .env'den okunur).
// Veri kaynağı: BSD - Bzzoiro Sports Data (sports.bzzoiro.com), ücretsiz plan.
//  1. Süper Lig'in güncel sezonundaki tüm maçları çeker, haftalara bölüp rounds/* dokümanlarına yazar
//  2. Yeni biten maçların olaylarına bakıp kırmızı kart / penaltı bilgisini doldurur
//  3. Başlamış haftaların tahminlerini puanlar, kullanıcıların toplam puanını günceller
//  4. meta/app dokümanını (hafta listesi, güncel hafta, sıralama) günceller

import { existsSync, readFileSync } from 'node:fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { CLOSED_STATUSES, isFinished, roundPoints, type Score } from '../src/scoring.ts';

const BSD_BASE_URL = 'https://sports.bzzoiro.com';
const LEAGUE_ID = 11; // BSD'de Trendyol Süper Lig
const API_KEY = process.env.BSD_API_KEY;
const LEADERBOARD_SIZE = 100;

// Güncel sezonun başlangıç yılı (2026-27 sezonu için 2026). main() içinde API'den okunur.
let seasonYear = 0;

type MatchDoc = {
  t: Timestamp; // başlama zamanı
  h: string; // ev sahibi adı
  a: string; // deplasman adı
  hl: string; // ev sahibi logo url
  al: string; // deplasman logo url
  s: string; // durum kodu
  g: Score | null;
  rc?: boolean;
  pen?: boolean;
};

type RoundDoc = {
  season: number;
  n: number; // hafta numarası
  start: Timestamp; // haftanın ilk maçının başlama zamanı
  m: Record<string, MatchDoc>;
  scored?: boolean; // hafta tamamen bitti ve puanlandı
};

// ---------- Firebase bağlantısı ----------

// GitHub Actions'ta FIREBASE_SERVICE_ACCOUNT secret'ından, lokalde service-account.json dosyasından okunur
function loadServiceAccount() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  }
  if (existsSync('service-account.json')) {
    return JSON.parse(readFileSync('service-account.json', 'utf8'));
  }
  throw new Error(
    'Firebase service account bulunamadı. GitHub Actions\'ta FIREBASE_SERVICE_ACCOUNT repository secret\'ı ' +
      'eksik/boş, lokalde ise proje kökünde service-account.json yok.',
  );
}

initializeApp({ credential: cert(loadServiceAccount()) });
const db = getFirestore();
db.settings({ ignoreUndefinedProperties: true });

// ---------- BSD API ----------

async function callApi(urlOrPath: string): Promise<any> {
  if (!API_KEY) {
    throw new Error('BSD_API_KEY ortam değişkeni yok (.env dosyasına veya GitHub secret olarak ekle)');
  }
  const url = urlOrPath.startsWith('http') ? urlOrPath : `${BSD_BASE_URL}${urlOrPath}`;
  const response = await fetch(url, {
    headers: { Authorization: `Token ${API_KEY}` },
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`API hatası (${url}): ${response.status} ${text.slice(0, 300)}`);
  }
  return response.json();
}

function teamLogoUrl(teamId: number): string {
  return `${BSD_BASE_URL}/img/team/${teamId}/`;
}

function roundIdOf(roundNumber: number): string {
  return `${seasonYear}_${roundNumber}`;
}

async function fetchSeasonEvents(seasonId: number): Promise<any[]> {
  const events: any[] = [];
  // Cevap sayfalı geliyor, "next" boşalana kadar devam et
  let url: string | null = `/api/v2/events/?league=${LEAGUE_ID}&season_id=${seasonId}&limit=100`;
  while (url) {
    const page = await callApi(url);
    events.push(...page.results);
    url = page.next;
  }
  return events;
}

// ---------- 1. Maçları haftalara böl ----------

async function loadExistingRounds(): Promise<Map<string, RoundDoc>> {
  const snapshot = await db.collection('rounds').where('season', '==', seasonYear).get();
  const rounds = new Map<string, RoundDoc>();
  for (const doc of snapshot.docs) {
    rounds.set(doc.id, doc.data() as RoundDoc);
  }
  return rounds;
}

function buildRounds(events: any[], existingRounds: Map<string, RoundDoc>): Map<string, RoundDoc> {
  const rounds = new Map<string, RoundDoc>();

  for (const event of events) {
    const roundNumber = event.round_number;
    if (typeof roundNumber !== 'number') {
      console.warn('Hafta numarası yok, atlanıyor:', event.id, event.home_team, event.away_team);
      continue;
    }

    const roundId = roundIdOf(roundNumber);
    const matchId = String(event.id);
    const kickoff = Timestamp.fromDate(new Date(event.event_date));

    if (!rounds.has(roundId)) {
      rounds.set(roundId, { season: seasonYear, n: roundNumber, start: kickoff, m: {} });
    }
    const round = rounds.get(roundId)!;

    if (kickoff.toMillis() < round.start.toMillis()) {
      round.start = kickoff;
    }

    const hasGoals = event.home_score !== null && event.away_score !== null;
    const previous = existingRounds.get(roundId)?.m[matchId];

    round.m[matchId] = {
      t: kickoff,
      h: event.home_team,
      a: event.away_team,
      hl: teamLogoUrl(event.home_team_id),
      al: teamLogoUrl(event.away_team_id),
      s: event.status,
      g: hasGoals ? [event.home_score, event.away_score] : null,
      // Önceki çalışmalarda bulunan kırmızı kart / penaltı bilgisini koru
      rc: previous?.rc,
      pen: previous?.pen,
    };
  }

  return rounds;
}

// ---------- 2. Kırmızı kart / penaltı bilgisi ----------

// Direkt kırmızı ("red") ve ikinci sarıdan kırmızı ("yellowRed")
function hasRedCard(incidents: any[]): boolean {
  return incidents.some(
    (incident) =>
      incident.type === 'card' && (incident.card_type === 'red' || incident.card_type === 'yellowRed'),
  );
}

// Atılan penaltı golü veya kaçan penaltı
function hasPenalty(incidents: any[]): boolean {
  return incidents.some(
    (incident) =>
      (incident.type === 'goal' && incident.goal_type === 'penalty') || incident.type === 'penalty_missed',
  );
}

async function fillCardAndPenaltyInfo(rounds: Map<string, RoundDoc>) {
  let fetchedCount = 0;

  for (const round of rounds.values()) {
    for (const [matchId, match] of Object.entries(round.m)) {
      const alreadyKnown = match.rc !== undefined && match.pen !== undefined;
      if (!isFinished(match) || alreadyKnown) continue;

      const data = await callApi(`/api/v2/events/${matchId}/incidents/`);
      const incidents = data.incidents ?? [];
      match.rc = hasRedCard(incidents);
      match.pen = hasPenalty(incidents);
      fetchedCount++;
    }
  }

  console.log(`Kırmızı kart / penaltı bilgisi çekilen maç: ${fetchedCount}`);
}

// ---------- Kaydet (sadece değişenleri) ----------

// Firestore'dan okunan ve yeni oluşturulan dokümanları karşılaştırabilmek için düz JSON'a çevir
function toComparableJson(value: unknown): string {
  function normalize(v: any): any {
    if (v instanceof Timestamp) return v.toMillis();
    if (Array.isArray(v)) return v.map(normalize);
    if (v && typeof v === 'object') {
      const result: Record<string, any> = {};
      for (const key of Object.keys(v).sort()) {
        if (v[key] !== undefined) result[key] = normalize(v[key]);
      }
      return result;
    }
    return v;
  }
  return JSON.stringify(normalize(value));
}

async function saveChangedRounds(
  rounds: Map<string, RoundDoc>,
  existingRounds: Map<string, RoundDoc>,
): Promise<Set<string>> {
  const changed = new Set<string>();

  for (const [roundId, round] of rounds) {
    const existing = existingRounds.get(roundId);
    const { scored: _ignored, ...existingWithoutScored } = existing ?? ({} as RoundDoc);

    if (existing && toComparableJson(existingWithoutScored) === toComparableJson(round)) {
      round.scored = existing.scored;
      continue;
    }

    round.scored = false;
    await db.doc(`rounds/${roundId}`).set(round);
    changed.add(roundId);
  }

  console.log(`Güncellenen hafta: ${changed.size} (${[...changed].join(', ')})`);
  return changed;
}

// ---------- 3. Puanlama ----------

function isRoundClosed(round: RoundDoc): boolean {
  return Object.values(round.m).every((match) => {
    if (!CLOSED_STATUSES.includes(match.s)) return false;
    if (isFinished(match) && (match.rc === undefined || match.pen === undefined)) return false;
    return true;
  });
}

// Haftanın tüm tahminlerini sıfırdan puanlar. pts ve kullanıcının total'i aynı batch'te güncellenir,
// total'e sadece fark eklendiği için script kaç kez çalışırsa çalışsın sonuç aynı kalır.
async function scoreRound(roundId: string, round: RoundDoc): Promise<number> {
  const predictions = await db.collection('predictions').where('round', '==', roundId).get();
  const roundStarted = round.start.toMillis() <= Date.now();

  let batch = db.batch();
  let operationsInBatch = 0;
  let updatedCount = 0;

  for (const doc of predictions.docs) {
    const data = doc.data();
    const newPoints = roundPoints(
      { p: data.p ?? {}, rc: data.rc ?? [], pen: data.pen ?? [] },
      round.m,
      roundStarted,
    );
    const oldPoints: number = data.pts ?? 0;

    if (data.pts !== undefined && newPoints === oldPoints) {
      continue;
    }

    batch.update(doc.ref, { pts: newPoints });
    batch.set(
      db.doc(`users/${data.uid}`),
      { total: FieldValue.increment(newPoints - oldPoints) },
      { merge: true },
    );
    operationsInBatch += 2;
    updatedCount++;

    // Firestore batch limiti 500 işlem
    if (operationsInBatch >= 450) {
      await batch.commit();
      batch = db.batch();
      operationsInBatch = 0;
    }
  }

  await batch.commit();
  return updatedCount;
}

// ---------- 4. meta/app ----------

// Güncel hafta: canlı ya da sıradaki ilk maçın haftası. Hepsi bittiyse son hafta.
function findCurrentRoundId(rounds: Map<string, RoundDoc>, sortedRoundIds: string[]): string {
  let earliestKickoff = Infinity;
  let currentRoundId = sortedRoundIds[sortedRoundIds.length - 1];

  for (const [roundId, round] of rounds) {
    for (const match of Object.values(round.m)) {
      const stillOpen = !CLOSED_STATUSES.includes(match.s) && match.s !== 'postponed';
      if (stillOpen && match.t.toMillis() < earliestKickoff) {
        earliestKickoff = match.t.toMillis();
        currentRoundId = roundId;
      }
    }
  }

  return currentRoundId;
}

// Tahmine açık hafta: henüz başlamamış, başlangıcı en yakın hafta. Sezon bittiyse null.
// Böylece bir hafta oynanırken sadece bir sonraki haftaya tahmin yapılabilir, daha ilerisine yapılamaz.
function findOpenRoundId(rounds: Map<string, RoundDoc>): string | null {
  const now = Date.now();
  let openRoundId: string | null = null;
  let earliestStart = Infinity;

  for (const [roundId, round] of rounds) {
    const start = round.start.toMillis();
    if (start > now && start < earliestStart) {
      earliestStart = start;
      openRoundId = roundId;
    }
  }

  return openRoundId;
}

async function updateMeta(rounds: Map<string, RoundDoc>) {
  const sortedRoundIds = [...rounds.keys()].sort((x, y) => rounds.get(x)!.n - rounds.get(y)!.n);

  const topUsers = await db.collection('users').orderBy('total', 'desc').limit(LEADERBOARD_SIZE).get();
  const board = topUsers.docs.map((doc) => ({
    uid: doc.id,
    name: doc.data().name ?? '?',
    total: doc.data().total ?? 0,
  }));

  const meta = {
    season: seasonYear,
    current: findCurrentRoundId(rounds, sortedRoundIds),
    open: findOpenRoundId(rounds),
    rounds: sortedRoundIds,
    board,
  };

  const existing = await db.doc('meta/app').get();
  if (toComparableJson(existing.data()) !== toComparableJson(meta)) {
    await db.doc('meta/app').set(meta);
    console.log(`meta/app güncellendi, güncel hafta: ${meta.current}, tahmine açık hafta: ${meta.open}`);
  }
}

// ---------- Ana akış ----------

async function main() {
  const league = await callApi(`/api/v2/leagues/${LEAGUE_ID}/`);
  const season = league.current_season;
  seasonYear = season.year;
  console.log(`Sezon: ${season.name} (BSD sezon id ${season.id})`);

  const events = await fetchSeasonEvents(season.id);
  console.log(`API'den gelen maç sayısı: ${events.length}`);
  if (events.length === 0) {
    throw new Error('Hiç maç gelmedi. Sezon / key erişimini kontrol et.');
  }

  const existingRounds = await loadExistingRounds();
  const rounds = buildRounds(events, existingRounds);
  await fillCardAndPenaltyInfo(rounds);
  const changedRoundIds = await saveChangedRounds(rounds, existingRounds);

  for (const [roundId, round] of rounds) {
    const started = round.start.toMillis() <= Date.now();
    const needsScoring = started && (changedRoundIds.has(roundId) || !round.scored);
    if (!needsScoring) continue;

    const updated = await scoreRound(roundId, round);
    console.log(`${roundId} puanlandı, değişen tahmin: ${updated}`);

    if (isRoundClosed(round)) {
      await db.doc(`rounds/${roundId}`).update({ scored: true });
      console.log(`${roundId} tamamen bitti, bir daha puanlanmayacak`);
    }
  }

  await updateMeta(rounds);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
