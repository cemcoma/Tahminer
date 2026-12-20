// Firestore doküman şekilleri. Açıklamalar için scripts/sync.ts ve firestore.rules'a bak.
import type { Timestamp } from 'firebase/firestore';
import type { Score } from './scoring.ts';

export type LeaderboardEntry = {
  uid: string;
  name: string;
  total: number;
};

// meta/app
export type AppMeta = {
  season: number;
  current: string; // güncel hafta id'si, ör. "2026_17"
  open: string | null; // tahmine açık tek hafta: henüz başlamamış en yakın hafta
  rounds: string[]; // sıralı tüm hafta id'leri
  board: LeaderboardEntry[]; // ilk 100
};

export type Match = {
  t: Timestamp;
  h: string;
  a: string;
  hl: string;
  al: string;
  s: string;
  g: Score | null;
  rc?: boolean;
  pen?: boolean;
};

// rounds/{roundId}
export type Round = {
  season: number;
  n: number;
  start: Timestamp;
  m: Record<string, Match>;
  scored?: boolean;
};

// predictions/{roundId}_{uid}
export type Prediction = {
  uid: string;
  round: string;
  p: Record<string, Score>;
  rc: string[];
  pen: string[];
  last?: string;
  pts?: number;
};

// users/{uid}
export type UserProfile = {
  name: string;
  total: number;
};

// "2026_17" -> "17. Hafta"
export function roundLabel(roundId: string): string {
  return `${roundId.split('_')[1]}. Hafta`;
}
