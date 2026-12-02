// The tests' GET /api/commands: every part that can be made CLI only reads it as it mounts, so it is answered here, apart from a test's own fetch mock (globalThis.fetch = …),
// which then sees only the part's other requests. It answers as an older server with no such route (404) until a test sets commands.answer to [status, body, statusText]; a body left out answers no JSON.
export const commands = { answer: [404, undefined, "Not Found"], reads: 0 };

let own = () => new Promise(() => {});
Object.defineProperty(globalThis, "fetch", {
  configurable: true,
  set: (f) => { own = f; },
  get: () => (url, opts) => {
    if (url !== "/api/commands") return own(url, opts);
    commands.reads++;
    const [status, body, statusText = ""] = commands.answer;
    return Promise.resolve({ ok: status < 300, status, statusText, json: async () => { if (body === undefined) throw new Error("no JSON"); return body; } });
  },
});
