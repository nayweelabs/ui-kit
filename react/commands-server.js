// The tests' reads that a part makes as it mounts: GET /api/commands, which every part that can be made CLI only reads, and the config file's schema routes (/api/schemas/config…), which ConfigEditor reads.
// They are answered here, apart from a test's own fetch mock (globalThis.fetch = …), which then sees only the part's other requests.
// GET /api/commands answers as an older server with no such route (404) until a test sets commands.answer to [status, body, statusText]; a body left out answers no JSON.
export const commands = { answer: [404, undefined, "Not Found"], reads: 0 };
// The schema routes answer as an older app with none (404) until a test sets schemas.answer(url, opts) to give [status, body]; schemas.sent lists every request they got.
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
