// A planned session as a .fit workout, the file that Garmin and Hammerhead devices follow.
// The format: https://developer.garmin.com/fit/articles/file-types/workout.html
import { KINDS, parseDate } from '../shared/engine.js';
import { FILE } from './name.js';

const ENUM = 0x00, U16 = 0x84, U32 = 0x86, U32Z = 0x8c, TEXT = 0x07, NONE = 0xffffffff;
const NAME = 32, STEP = 16; // bytes for the names, the last one always empty
const SPORT = 2; // cycling
const PART = { work: 0, steady: 0, easy: 1, warm: 2, cool: 3 };
const TARGET = { hr: 1, open: 2, power: 4 };

function checksum(bytes) {
  let crc = 0;
  for (const b of bytes) { crc ^= b; for (let i = 0; i < 8; i++) crc = crc & 1 ? crc >>> 1 ^ 0xa001 : crc >>> 1; }
  return crc;
}
// One kind of message: how its fields are laid out, then a row for each message. A field is [number, type, values, bytes for text].
function block(local, global, fields, rows) {
  const size = f => f[3] ?? { [ENUM]: 1, [U16]: 2, [U32]: 4, [U32Z]: 4 }[f[1]], out = [0x40 | local, 0, 0, global & 255, global >> 8, fields.length];
  for (const f of fields) out.push(f[0], size(f), f[1]);
  for (let r = 0; r < rows; r++) {
    out.push(local);
    for (const f of fields) {
      const v = f[2][r], n = size(f);
      if (f[1] === TEXT) { const t = [...v.replace(/[^\x20-\x7e]/g, '')].slice(0, n - 1).map(c => c.charCodeAt(0)); out.push(...t, ...Array(n - t.length).fill(0)); }
      else for (let i = 0; i < n; i++) out.push(Math.floor(v / 256 ** i) & 255);
    }
  }
  return out;
}

export const fileName = day => `${FILE}-${day.date.replaceAll('-', '')}.fit`;

// `way` is how the rider follows it: power, hr or effort. A step without a number for that way is left open, with the effort in its name.
export function fitFor(day, way, now) {
  const steps = day.steps, name = `${parseDate(day.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${KINDS[day.kind].name}`;
  const aims = steps.map(s => way === 'power' ? ['power', ...(s.watts ? s.watts.map(w => w + 1000) : s.power)] : way === 'hr' && s.hr ? ['hr', ...s.hr.map(b => b + 100)] : ['open', NONE, NONE]);
  const body = [
    ...block(1, 26, [[4, ENUM, [SPORT]], [6, U16, [steps.length]], [8, TEXT, [name], NAME]], 1),
    ...block(2, 27, [
      [254, U16, steps.map((s, i) => i)], [0, TEXT, steps.map((s, i) => aims[i][0] === 'open' ? `${s.part === 'work' ? 'Hard' : s.name} ${s.effort}/10` : s.name), STEP],
      [1, ENUM, steps.map(() => 0)], [2, U32, steps.map(s => s.min * 6e4)], // for a time, in thousandths of a second
      [3, ENUM, aims.map(a => TARGET[a[0]])], [4, U32, steps.map(() => 0)], [5, U32, aims.map(a => a[1])], [6, U32, aims.map(a => a[2])],
      [7, ENUM, steps.map(s => PART[s.part])],
    ], steps.length),
  ];
  // A device tells workouts apart by this number, so a changed session needs a new one.
  const time = Math.floor(now / 1000) - 631065600, id = (checksum(body) * 65536 + checksum(Buffer.from(day.date + time))) || 1;
  const data = [...block(0, 0, [[0, ENUM, [5]], [1, U16, [255]], [2, U16, [1]], [3, U32Z, [id]], [4, U32, [time]]], 1), ...body]; // 5 is a workout, 255 a maker without its own number
  const head = Buffer.alloc(14);
  head[0] = 14; head[1] = 0x10; head.writeUInt16LE(2100, 2); head.writeUInt32LE(data.length, 4); head.write('.FIT', 8, 'latin1'); head.writeUInt16LE(checksum(head.subarray(0, 12)), 12);
  const all = Buffer.concat([head, Buffer.from(data)]), end = Buffer.alloc(2);
  end.writeUInt16LE(checksum(all));
  return Buffer.concat([all, end]);
}
