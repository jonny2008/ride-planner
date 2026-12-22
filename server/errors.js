// An error whose message is written for the person using the app.
export class UserError extends Error {
  constructor(message, status = 400, code) { super(message); this.status = status; this.code = code; }
}
