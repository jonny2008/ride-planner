// The product name isn't settled. It is kept once, as productName in package.json, for the page, the window, the installer and the files the app makes.
import pkg from '../package.json' with { type: 'json' };

export const NAME = pkg.productName;
