// The few Node functions server/ imports. There are no folders or sign-in files to look at on a phone.
export const mkdirSync = () => {}, chmodSync = () => {}, existsSync = () => false, readFileSync = () => ''; // the app has its own screens, so the web page is never read
export const homedir = () => '/';
export const fileURLToPath = u => String(u).replace(/^file:\/\//, '');
export const randomUUID = () => host.uuid().toLowerCase();
export const randomBytes = n => { let hex = ''; while (hex.length < n * 2) hex += host.uuid().replace(/-/g, '').slice(0, 8); return Buffer.from(hex.slice(0, n * 2), 'hex'); };
