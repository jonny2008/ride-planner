// Watched folders only exist on a computer.
import { UserError } from '../../../server/errors.js';
export const suggest = async () => [], read = async () => ({ got: 0, bad: 0 }), scan = async () => {}, remove = () => {};
export const add = async () => { throw new UserError('Ride folders only work on a computer. Use Import ride files here.'); };
