// The product name is kept once, as productName in package.json, for the page, the window, the installer and the files the app makes.
// It was Ride Planner up to 0.7.0. What installed copies are found by keeps the old name: `name` and `appId` in package.json, the data folder and the repository.
import pkg from '../package.json' with { type: 'json' };

export const NAME = pkg.productName, FILE = NAME.replaceAll(' ', ''); // FILE starts the names of workout files
export const LOGO = NAME.replace(/^Leg/, '<strong>$&</strong>'); // a bold Leg and a lighter Room, so nobody reads Le Groom. See DESIGN.md
