// Today's message counts, in one small table. `sql(text, ...values)` runs a query and returns its rows.
// Yesterday's rows are deleted by the first message of a new day.
const ALL = 'everyone';
export function allowance(sql) {
  sql('CREATE TABLE IF NOT EXISTS sent (day TEXT, who TEXT, n INTEGER NOT NULL, PRIMARY KEY (day, who))');
  return {
    // Counts the message and returns null, or says whose limit is reached.
    take(day, who, perRider, everyone) {
      sql('DELETE FROM sent WHERE day < ?', day);
      if ((sql('SELECT n FROM sent WHERE day = ? AND who = ?', day, ALL)[0]?.n ?? 0) >= everyone) return 'everyone';
      if ((sql('SELECT n FROM sent WHERE day = ? AND who = ?', day, who)[0]?.n ?? 0) >= perRider) return 'rider';
      for (const w of [ALL, who]) sql('INSERT INTO sent VALUES (?, ?, 1) ON CONFLICT (day, who) DO UPDATE SET n = n + 1', day, w);
      return null;
    },
    // A message that got no answer doesn't count for the rider. It still used some of the shared allowance, so that count stays.
    giveBack(day, who) { sql('UPDATE sent SET n = n - 1 WHERE day = ? AND who = ? AND n > 0', day, who); },
    clear() { sql('DELETE FROM sent'); },
  };
}
