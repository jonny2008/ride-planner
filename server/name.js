// The product name is kept once, as productName in package.json, for the page, the window, the installer and the files the app makes.
// It was Ride Planner up to 0.7.0. What installed copies are found by keeps the old name: `name` and `appId` in package.json, the data folder and the repository.
import pkg from '../package.json' with { type: 'json' };

export const NAME = pkg.productName, FILE = NAME.replaceAll(' ', ''); // FILE starts the names of workout files
// Built with `npm run build:testers`, for other people to try. Services that need the rider to be their own developer are left out.
export const TESTERS = pkg.testers === true || process.env.RIDE_PLANNER_TESTERS === '1';
// Sync with the iPhone is built (link.js) and stays out of Settings until an iPhone version that can use it is handed over.
export const SYNC = pkg.sync === true || process.env.RIDE_PLANNER_SYNC === '1';
export const LOGO = NAME.replace(/^Leg/, '<strong>$&</strong>'); // a bold Leg and a lighter Room, so nobody reads Le Groom. See DESIGN.md
