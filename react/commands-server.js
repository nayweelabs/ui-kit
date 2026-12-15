// Reads made at mount are answered here, so a test's own fetch mock sees only other requests; /api/commands answers 404 until commands.answer is set.
export const commands = { answer: [404, undefined, "Not Found"], reads: 0 };
// The schema routes answer 404, as an older app, until a test sets schemas.answer(url, opts); schemas.sent keeps what was asked.
const none = () => [404, undefined, "Not Found"];
export const schemas = { answer: none, sent: [], reset() { this.answer = none; this.sent = []; } };

const reply = ([status, body, statusText = ""]) => Promise.resolve({ ok: status < 300, status, statusText, json: async () => { if (body === undefined) throw new Error("no JSON"); return body; } });
let own = () => new Promise(() => {});
Object.defineProperty(globalThis, "fetch", {
  configurable: true,
  set: (f) => { own = f; },
  get: () => (url, opts = {}) => {
    if (url.startsWith("/api/schemas/")) {
      schemas.sent.push({ method: opts.method || "GET", url, body: opts.body });
      return Promise.resolve(schemas.answer(url, opts)).then(reply);
    }
    if (url !== "/api/commands") return own(url, opts);
    commands.reads++;
    return reply(commands.answer);
  },
});
