import type { AppMeta } from '../types.ts';

type Props = {
  meta: AppMeta;
  uid: string;
};

export default function LeaderboardPage({ meta, uid }: Props) {
  if (meta.board.length === 0) {
    return <p className="center muted">Henüz sıralama yok.</p>;
  }

  return (
    <div>
      <h2>Genel Sıralama</h2>
      <p className="muted small">Puanlar maçlar bittikten sonra en geç ~30 dakika içinde güncellenir.</p>

      <table className="card leaderboard">
        <thead>
          <tr>
            <th>#</th>
            <th>İsim</th>
            <th className="right">Puan</th>
          </tr>
        </thead>
        <tbody>
          {meta.board.map((entry, index) => (
            <tr key={entry.uid} className={entry.uid === uid ? 'me' : ''}>
              <td>{index + 1}</td>
              <td>{entry.name}</td>
              <td className="right">{entry.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
