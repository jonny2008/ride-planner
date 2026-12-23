// Where a guided session has got to. `list` is the session's steps and `sec` how long it has been going.
export const total = list => list.reduce((a, s) => a + s.min * 60, 0);
export const startOf = (list, i) => total(list.slice(0, i));
export function at(list, sec) {
  let from = 0;
  for (let i = 0; i < list.length; i++) { const to = from + list[i].min * 60; if (sec < to) return { i, left: to - sec, through: sec - from, done: false }; from = to; }
  return { i: list.length - 1, left: 0, through: 0, done: true };
}
export const clock = sec => { const s = Math.max(0, Math.ceil(sec)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), two = n => String(n).padStart(2, '0'); return (h ? h + ':' + two(m) : m) + ':' + two(s % 60); };
