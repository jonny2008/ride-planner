// A planned session as a .plan file, the workout format of the older Wahoo bike computers: ELEMNT, BOLT 1 and 2, ROAM 1 and 2.
// Wahoo doesn't document it. This follows Wahoo's own workout files and what riders found out: https://gist.github.com/Intyre/2c0a8e337671ed6f523950ef08e3ca3f
// The ACE, BOLT 3 and ROAM 3 take .fit files instead. Both are copied into the device's "plans" folder.
import { KINDS, parseDate, target } from '../shared/engine.js';

const line = s => String(s).replace(/[^\x20-\x7e]/g, c => ({ '×': 'x', '’': '\'' })[c] ?? '').trim(); // plain letters only, as in Wahoo's own files
export function planFor(day) {
  const date = parseDate(day.date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
  const head = [
    '=HEADER=', `NAME=${line(`${date} ${KINDS[day.kind].name}`)}`, `DURATION=${day.steps.reduce((a, s) => a + s.min, 0) * 60}`,
    'PLAN_TYPE=0', 'WORKOUT_TYPE=0', 'LOCATION_TYPE=1', // a workout, on a bike. Later versions only list files that say both of the last two
    `SCHEDULED=${day.date.replaceAll('-', '')}`, `DESCRIPTION=${line(target({}, day.kind, day.min))}`,
  ];
  // The device works the watts out from the FTP set in Wahoo's app.
  const parts = day.steps.flatMap(s => ['=INTERVAL=', `INTERVAL_NAME=${line(s.name).toUpperCase()}`, `PERCENT_FTP_LO=${s.power[0]}`, `PERCENT_FTP_HI=${s.power[1]}`, `MESG_DURATION_SEC>=${s.min * 60}?EXIT`, '']);
  return [...head, '', '=STREAM=', '', ...parts].join('\n');
}
