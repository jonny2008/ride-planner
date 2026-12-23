const join = (...p) => p.join('/').replace(/\/+/g, '/');
export { join };
export const dirname = p => p.replace(/\/[^/]*$/, '') || '/';
export default { join, dirname, resolve: join };
