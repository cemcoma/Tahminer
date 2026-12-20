# BabaTahmin

Süper Lig skor tahmin oyunu. Vite + React + TS (GitHub Pages), Firebase Auth + Firestore, GitHub Actions cron ile [BSD (Bzzoiro Sports Data)](https://sports.bzzoiro.com) senkronu ve puanlama.

## Nasıl çalışıyor

- **Tarayıcı** direkt Firestore'a okur/yazar. Kim neyi yazabilir `firestore.rules` belirler.
- **`scripts/sync.ts`** 30 dakikada bir GitHub Actions'ta çalışır: maçları çeker, biten maçların kırmızı kart/penaltı bilgisini alır, puanları hesaplar, sıralamayı günceller. Admin SDK kullandığı için puan yazabilen tek taraf bu.
- Puan kuralları: `src/scoring.ts`.

| Doküman | İçerik |
|---|---|
| `meta/app` | sezon, güncel hafta, hafta listesi, ilk 100 sıralama |
| `rounds/{sezon}_{hafta}` | haftanın tüm maçları tek dokümanda |
| `predictions/{sezon}_{hafta}_{uid}` | kullanıcının o haftaki skor tahminleri + kırmızı kart/penaltı seçimleri + puanı |
| `users/{uid}` | isim, toplam puan |

## Kurulum

1. **BSD key**: sports.bzzoiro.com'dan ücretsiz key al. `.env.example`'ı `.env` olarak kopyala, `BSD_API_KEY`'i doldur (`.env` gitignore'da, commit'lenmez).
2. **Firebase Console**
   - Authentication > Sign-in method > **Email/Password** aç.
   - Authentication > Settings > Authorized domains'e `KULLANICIADIN.github.io` ekle.
   - Firestore Database oluştur (production mode).
   - Project settings > Your apps > Web app ekle, config'i `src/firebase.ts`'e yapıştır.
   - Project settings > Service accounts > **Generate new private key** → indirilen dosyayı proje köküne `service-account.json` olarak koy (gitignore'da, commit'lenmez).
3. **Kuralları yükle**
   ```sh
   npx firebase-tools login
   npx firebase-tools deploy --only firestore:rules --project FIREBASE_PROJE_ID
   ```
4. **İlk sync'i lokalde çalıştır**
   ```sh
   npm run sync
   ```
5. **GitHub**
   - Repo'yu **public** oluştur (ücretsiz Pages ve sınırsız Actions dakikası için), push et.
   - Settings > Pages > Source: **GitHub Actions**.
   - Settings > Secrets and variables > Actions:
     - `BSD_API_KEY`: `.env`'deki BSD key
     - `FIREBASE_SERVICE_ACCOUNT`: `service-account.json` dosyasının tüm içeriği

## Geliştirme

```sh
npm install
npm run dev
```

Not: Repo 60 gün commit almazsa GitHub zamanlanmış workflow'ları durdurur. Mail gelir, Actions sekmesinden tekrar açılır.
