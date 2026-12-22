// Sunrise and sunset in minutes after local midnight (standard sunrise equation, good to a few minutes).
const rad = Math.PI / 180;
export function sunTimes(date, lat, lon) { // date: local midnight
  const noonUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  const n = Math.round(noonUtc / 864e5 - 10957.5) - lon / 360;
  const M = (357.5291 + .98560028 * n) % 360;
  const C = 1.9148 * Math.sin(M * rad) + .02 * Math.sin(2 * M * rad) + .0003 * Math.sin(3 * M * rad);
  const L = (M + C + 282.9372) % 360;
  const transit = n + .0053 * Math.sin(M * rad) - .0069 * Math.sin(2 * L * rad);
  const dec = Math.asin(Math.sin(L * rad) * Math.sin(23.4397 * rad));
  const cos = (Math.sin(-.833 * rad) - Math.sin(lat * rad) * Math.sin(dec)) / (Math.cos(lat * rad) * Math.cos(dec));
  if (cos > 1) return { dawn: 720, dusk: 720 };   // polar night
  if (cos < -1) return { dawn: 0, dusk: 1440 };   // midnight sun
  const w = Math.acos(cos) / rad / 360;
  const local = j => { const t = new Date((j + 10957.5) * 864e5); return t.getHours() * 60 + t.getMinutes(); };
  return { dawn: local(transit - w), dusk: local(transit + w) };
}
