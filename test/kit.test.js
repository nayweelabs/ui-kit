// Tests kit.js in a small stand-in DOM: elements, attribute and class selectors, events and the address.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../js/kit.js", import.meta.url), "utf8");

// One compound selector: a tag, classes and attributes, like a.ui-tab[data-ui-carry] or [x='y'].
function compound(text) {
  const tag = (text.match(/^[a-z]+/) || [""])[0];
  const classes = [...text.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
  const attrs = [...text.matchAll(/\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]/g)].map((m) => [m[1], m[2]]);
  return (el) => (!tag || el.tagName === tag) && classes.every((c) => (el.attrs.class || "").split(" ").includes(c)) &&
    attrs.every(([k, v]) => k in el.attrs && (v === undefined || el.attrs[k] === v));
}

function matcher(selector) {
  // Compounds are split at spaces outside brackets, so an attribute's value may hold a space, as [data-ui-cli="feature enable"].
  const alternatives = selector.split(",").map((s) => s.trim().match(/(?:[^\s\[]+|\[[^\]]*\])+/g).map(compound));
  return (el) => alternatives.some((parts) => {
    if (!parts[parts.length - 1](el)) return false;
    let i = parts.length - 2;
    for (let p = el.parent; p && i >= 0; p = p.parent) if (parts[i](p)) i--;
    return i < 0;
  });
}

class El {
  constructor(tagName, attrs = {}, children = []) {
    this.tagName = tagName;
    this.attrs = { ...attrs };
    this.children = [];
    this.parent = null;
    this.value = attrs.value;
    children.forEach((c) => this.appendChild(c));
  }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener() {}
  focus() { El.focused = this; }
  showModal() { this.open = true; }
  close(v) { this.returnValue = v; this.open = false; }
  click() { if (this.onclick) this.onclick({ preventDefault() {} }); }
  remove() { if (this.parent) { this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; } }
  insertBefore(c, before) {
    if (!before) return this.appendChild(c);
    if (c.parent) c.parent.children.splice(c.parent.children.indexOf(c), 1);
    c.parent = this;
    this.children.splice(this.children.indexOf(before), 0, c);
    return c;
  }
  replaceChildren(...cs) {
    this.children.forEach((c) => { c.parent = null; });
    this.children = [];
    cs.forEach((c) => this.appendChild(c));
  }
  get parentNode() { return this.parent; }
  get nextSibling() { return this.parent ? this.parent.children[this.parent.children.indexOf(this) + 1] || null : null; }
  appendChild(c) {
    if (c.parent) c.parent.children.splice(c.parent.children.indexOf(c), 1);
    c.parent = this;
    this.children.push(c);
    return c;
  }
  set textContent(t) { this.text = t; }
  get textContent() { return this.text || ""; }
  set innerHTML(html) {
    this.children.forEach((c) => { c.parent = null; });
    this.children = [];
    (El.parse[html] || (() => []))().forEach((c) => this.appendChild(c));
  }
  all() { return this.children.flatMap((c) => (c.tagName === "template" ? [c] : [c, ...c.all()])); }
  querySelectorAll(sel) { return this.all().filter(matcher(sel)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  contains(o) {
    for (let e = o; e; e = e.parent) if (e === this) return true;
    return false;
  }
  closest(sel) {
    const m = matcher(sel);
    for (let e = this; e; e = e.parent) if (m(e)) return e;
    return null;
  }
}
El.parse = {};

// page loads kit.js on a document whose body holds children, at the address href.
// fetched answers the page's GETs by address (fetched.commands answers GET /api/commands with a status and a JSON body).
function page(href, children, fetched = {}) {
  const body = new El("body", {}, children);
  const handlers = {};
  const location = {};
  const go = (to) => {
    const u = new URL(to, location.href || "http://localhost/");
    Object.assign(location, { href: u.href, origin: u.origin, pathname: u.pathname, search: u.search });
  };
  go(href);
  location.reload = () => { location.reloaded = (location.reloaded || 0) + 1; };
  const fetches = [], sent = [];
  const document = {
    documentElement: new El("html"), readyState: "complete",
    querySelectorAll: (s) => body.querySelectorAll(s), querySelector: (s) => body.querySelector(s),
    getElementById: (id) => body.all().find((e) => e.attrs.id === id) || null,
    body, createElement: (tag) => new El(tag), createTextNode: (text) => Object.assign(new El("#text"), { text }),
    addEventListener: (type, fn, capture) => { (handlers[type] = handlers[type] || []).push({ fn, capture: !!capture }); },
  };
  const window = {
    location, document, fetch: (url, opts) => {
      fetches.push(url);
      // A POST or PUT is answered by fetched.post(url), a status and a JSON body, as serve answers a change.
      if (opts && (opts.method === "POST" || opts.method === "PUT")) {
        sent.push({ url, body: opts.body, headers: opts.headers, ...(opts.method === "PUT" ? { method: "PUT" } : {}) });
        const [status, body, statusText = ""] = fetched.post(url);
        return Promise.resolve({ ok: status < 300, status, statusText, json: () => (body === undefined ? Promise.reject(new Error("no JSON")) : Promise.resolve(body)) });
      }
      if (url === "/api/commands" && fetched.commands) {
        const [status, body, statusText = ""] = fetched.commands;
        return Promise.resolve({ ok: status < 300, status, statusText, json: () => (body === undefined ? Promise.reject(new Error("no JSON")) : Promise.resolve(body)) });
      }
      const text = fetched[url];
      const headers = { get: (k) => (k === "UI-Read-At" ? fetched.readAt || null : null) };
      return text === undefined ? new Promise(() => {}) : Promise.resolve({ ok: true, status: 200, headers, text: () => Promise.resolve(text) });
    },
    history: { replaceState: (_s, _t, url) => go(String(url)) },
    URLSearchParams, URL,
    confirm: (q) => { El.asked = q; return El.reply === true; },
    prompt: (q) => { El.asked = q; return El.reply; },
  };
  window.window = window;
  vm.runInNewContext(source, { ...window, localStorage: { getItem: () => null, setItem() {} },
    FormData: function (form) { return form.fields; }, matchMedia: () => ({ matches: false }), setTimeout, clearTimeout });
  // fire runs the document's capture listeners, then the app's own (more.app) and the bubbling ones, until one stops it.
  const fire = (type, target, more = {}) => {
    const e = { target, ...more, preventDefault() { e.prevented = true; }, stopImmediatePropagation() { e.stopped = true; } };
    const list = handlers[type] || [];
    const order = [...list.filter((h) => h.capture), { fn: more.app || (() => {}) }, ...list.filter((h) => !h.capture)];
    for (const h of order) { if (e.stopped) break; h.fn(e); }
    return e;
  };
  return { location, fetches, sent, fire };
}

// The control room's bar, product tabs and lazy GitHub light, drawn for /product/kanban?tab=prs.
function product() {
  const refresh = new El("a", { class: "ui-iconbtn", href: "/product/kanban?tab=prs&fresh=1", "data-ui-carry": "fresh" });
  const board = new El("a", { class: "ui-tab", href: "/product/kanban?tab=board", "data-ui-carry": "tab" });
  const light = new El("div", { class: "ui-lazy", "data-ui-src": "/part/light/github?back=%2Fproduct%2Fkanban%3Ftab%3Dprs", "data-ui-back": "back" });
  const back = new El("input", { type: "hidden", name: "back", value: "/product/kanban?tab=prs", "data-ui-back": "" });
  const outside = new El("a", { href: "https://github.com/x?y=1", "data-ui-carry": "" });
  const form = new El("form", { method: "get" });
  form.method = "get";
  form.fields = [["pr_sort", "newest"], ["tab", "prs"]];
  const section = new El("div", { class: "ui-lazy", "data-ui-src": "/part/product/kanban/github?tab=prs" }, [new El("section", { class: "ui-section" }, [form])]);
  return { els: { refresh, board, light, back, outside, form, section }, children: [refresh, board, light, back, outside, section] };
}

test("a sort that reloads only its section carries the new address to Read again, the tabs and the light's back", () => {
  const { els, children } = product();
  const p = page("http://localhost/product/kanban?tab=prs", children);
  const e = p.fire("submit", els.form);
  assert.ok(e.prevented);
  assert.equal(p.location.search, "?tab=prs&pr_sort=newest");
  assert.equal(els.refresh.getAttribute("href"), "/product/kanban?tab=prs&pr_sort=newest&fresh=1");
  assert.equal(els.board.getAttribute("href"), "/product/kanban?pr_sort=newest&tab=board");
  assert.equal(new URL(els.light.getAttribute("data-ui-src"), "http://x").searchParams.get("back"), "/product/kanban?tab=prs&pr_sort=newest");
  assert.equal(els.back.value, "/product/kanban?tab=prs&pr_sort=newest");
  assert.equal(els.outside.getAttribute("href"), "https://github.com/x?y=1", "a link to another site keeps its address");
  assert.deepEqual(p.fetches.slice(-1), ["/part/product/kanban/github?tab=prs&pr_sort=newest"]);
});

test("the cards or list toggle carries the view the same way", () => {
  const refresh = new El("a", { href: "/products?fresh=1", "data-ui-carry": "fresh" });
  const list = new El("button", { "data-view": "list" });
  const seg = new El("div", { "data-ui-views": "products" }, [new El("button", { "data-view": "cards" }), list]);
  const p = page("http://localhost/products", [refresh, seg]);
  p.fire("click", list);
  assert.equal(p.location.search, "?view=list");
  assert.equal(refresh.getAttribute("href"), "/products?view=list&fresh=1");
});

test("Read again on a lazy section reloads only it with fresh=1, shows it is busy, then says Updated and when it was read", async () => {
  const again = new El("a", { class: "ui-iconbtn", href: "/?pr_sort=newest&fresh=1", "data-ui-again": "", "data-ui-carry": "fresh" });
  const icon = new El("svg");
  again.appendChild(icon);
  const read = new El("time", { class: "ui-read", "data-ui-read": "", hidden: "" });
  read.hidden = true;
  const done = new El("span", { class: "ui-again-done", role: "status", "aria-live": "polite" });
  const tools = new El("span", { class: "ui-section-tools", "data-ui-tools": "" }, [read, done, again]);
  const head = new El("div", { class: "ui-section-head" }, [tools]);
  const box = new El("div", { class: "ui-lazy", "data-ui-src": "/part/focus/decisions?pr_sort=newest" }, [new El("section", { class: "ui-section" }, [head])]);
  El.parse["<loaded>"] = () => [new El("section", { class: "ui-section" }, [new El("div", { class: "ui-section-head" }), new El("p", { id: "new" })])];
  const p = page("http://localhost/?pr_sort=newest", [box], { "/part/focus/decisions?pr_sort=newest": "<loaded>", "/part/focus/decisions?pr_sort=newest&fresh=1": "<loaded>", readAt: "2026-10-29T09:41:00Z" });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(read.hidden, false, "the first load says when the sources were read");
  assert.equal(read.getAttribute("datetime"), "2026-10-29T09:41:00Z");
  assert.match(read.textContent, /^read \d/);
  const e = p.fire("click", icon);
  assert.ok(e.prevented);
  assert.equal(p.fetches.at(-1), "/part/focus/decisions?pr_sort=newest&fresh=1");
  assert.equal(box.getAttribute("data-ui-src"), "/part/focus/decisions?pr_sort=newest", "the next plain load reads from the cache again");
  assert.equal(box.querySelector("section").getAttribute("aria-busy"), "true");
  assert.ok(box.querySelector("section").hasAttribute("data-ui-reloading"), "the old section dims under a bar");
  assert.equal(again.getAttribute("aria-busy"), "true", "the button spins");
  assert.equal(p.fire("click", icon).prevented, true);
  assert.equal(p.fetches.length, 2, "a busy button asks nothing more");
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(box.querySelector("[id=new]"), "the section shows what the server read");
  assert.equal(box.querySelector(".ui-section-head [data-ui-again]"), again);
  assert.equal(again.getAttribute("aria-busy"), null);
  assert.equal(done.textContent, "Updated");
});

test("a section link reloads only its section at the link's address, and carries it to Read again", () => {
  const refresh = new El("a", { href: "/roads?road=r6&fresh=1", "data-ui-carry": "fresh" });
  const label = new El("text");
  const link = new El("a", { href: "/roads?road=r6&open=kit%2Fcards", "data-ui-section-link": "" }, [label]);
  const box = new El("div", { class: "ui-lazy", "data-ui-src": "/part/roads/road-graph?road=r6" }, [new El("section", { class: "ui-section" }, [link])]);
  const p = page("http://localhost/roads?road=r6", [refresh, box]);
  const e = p.fire("click", label);
  assert.ok(e.prevented);
  assert.equal(p.location.search, "?road=r6&open=kit%2Fcards");
  assert.equal(p.fetches.at(-1), "/part/roads/road-graph?road=r6&open=kit%2Fcards");
  assert.ok(box.querySelector("section").hasAttribute("data-ui-reloading"), "the old section dims under a bar until the new one lands");
  assert.equal(refresh.getAttribute("href"), "/roads?road=r6&open=kit%2Fcards&fresh=1");
});

// A POST form that records what it sends: requestSubmit fires submit again and sends unless it is stopped, as a browser does.
function postForm(attrs, children) {
  const form = new El("form", { method: "post", ...attrs }, children);
  form.method = "post";
  form.sent = [];
  form.requestSubmit = (submitter) => {
    const fields = form.querySelectorAll("input[type=hidden]").map((i) => i.getAttribute("name") + "=" + i.getAttribute("value"));
    if (!form.page.fire("submit", form, { submitter, app: form.app }).prevented) form.sent.push(submitter ? [submitter, ...fields] : fields);
  };
  return form;
}

// answer closes the kit's confirm dialog the way the viewer did: "confirm" clicks the yes button, "cancel" or "" (Escape) closes it.
function answer(dlg, value) {
  if (value === "confirm") return dlg.querySelector("button[value='confirm']").click();
  dlg.close(value);
}

test("a button marked data-ui-confirm asks in the kit's dialog first, and Cancel or Escape sends nothing", () => {
  const btn = new El("button", { class: "ui-btn", type: "submit", name: "do", value: "disconnect", "data-variant": "danger", "data-ui-confirm": "Disconnect GitHub?" });
  btn.textContent = "Disconnect";
  const form = postForm({ action: "/settings" }, [btn]);
  const p = page("http://localhost/settings", [form]);
  form.page = p;
  assert.ok(p.fire("submit", form, { submitter: btn }).prevented, "the form waits for the answer");
  const dlg = form.parent.querySelector("dialog.ui-dialog");
  assert.ok(dlg.open);
  assert.equal(dlg.querySelector(".ui-dialog-title").textContent, "Disconnect GitHub?");
  const yes = dlg.querySelector("button[value='confirm']");
  assert.equal(yes.textContent, "Disconnect", "the confirm button repeats the verb");
  assert.equal(yes.getAttribute("data-variant"), "danger");
  assert.equal(El.focused, dlg.querySelector("button[value='cancel']"), "Cancel gets first focus");
  assert.equal(dlg.querySelector(".ui-check").hidden, true, "no Remember my answer: the ask does not know the change's type");
  answer(dlg, "cancel");
  p.fire("submit", form, { submitter: btn });
  answer(dlg, "");
  assert.deepEqual(form.sent, []);
});

test("confirm sends the form once, with the button's name and value; a form without the mark is sent at once", () => {
  const btn = new El("button", { type: "submit", name: "do", value: "disconnect", "data-ui-confirm": "Disconnect GitHub?" });
  const form = postForm({}, [btn]);
  const plain = postForm({}, []);
  const p = page("http://localhost/settings", [form, plain]);
  form.page = p;
  p.fire("submit", form, { submitter: btn });
  const dlg = form.parent.querySelector("dialog");
  answer(dlg, "confirm");
  assert.deepEqual(form.sent, [[btn]], "the browser sends the button's name and value with it, and no confirm field");
  assert.equal(p.fire("submit", form, { submitter: btn }).prevented, true, "the next press asks again");
  assert.equal(p.fire("submit", plain).prevented, undefined);
});

test("yes sends the form inside its own click, so a form with target=_blank opens its tab", () => {
  const form = postForm({ action: "/product/kanban/open/design", target: "_blank", "data-ui-confirm": "Open kanban's e-designer board?" }, []);
  const p = page("http://localhost/product/kanban", [form]);
  form.page = p;
  p.fire("submit", form);
  const dlg = form.parent.querySelector("dialog");
  dlg.querySelector("button[value='confirm']").click();
  assert.deepEqual(form.sent, [[]], "sent before the click returns, not later from the close");
  assert.equal(dlg.open, false);
  assert.equal(dlg.returnValue, "confirm");
});

test("a name to type keeps the confirm button off until the text is exactly the name", () => {
  const btn = new El("button", { type: "submit", "data-variant": "danger", "data-ui-confirm": "Delete card 20261102-e472?", "data-ui-confirm-name": "20261102-e472" });
  btn.textContent = "Delete card";
  const form = postForm({}, [btn]);
  const p = page("http://localhost/", [form]);
  form.page = p;
  p.fire("submit", form, { submitter: btn });
  const dlg = form.parent.querySelector("dialog");
  const field = dlg.querySelector("[data-ui-name]");
  const typed = field.querySelector("input");
  const yes = dlg.querySelector("button[value='confirm']");
  assert.equal(field.hidden, false);
  assert.equal(field.querySelector("code").textContent, "20261102-e472", "it says Type 20261102-e472 to go ahead");
  assert.equal(El.focused, typed);
  assert.equal(yes.disabled, true);
  typed.value = "20261102-e47";
  typed.oninput();
  assert.equal(yes.disabled, true, "almost the name is not the name");
  typed.value = "20261102-e472";
  typed.oninput();
  assert.equal(yes.disabled, false);
  answer(dlg, "confirm");
  assert.deepEqual(form.sent, [[btn]]);
  p.fire("submit", form, { submitter: btn });
  assert.equal(typed.value, "", "the next question starts empty");
  assert.equal(yes.disabled, true);
});

test("the kit asks before the app's own submit handler sees the form, and the handler sees only the answered one", () => {
  const btn = new El("button", { type: "submit", "data-ui-confirm": "Delete card 7?" });
  const form = postForm({}, [btn]);
  const seen = [];
  form.app = (e) => { seen.push(form.querySelectorAll("input[name=confirm]").map((i) => i.getAttribute("value"))); e.preventDefault(); };
  const p = page("http://localhost/", [form]);
  form.page = p;
  const first = p.fire("submit", form, { submitter: btn, app: form.app });
  assert.ok(first.prevented && first.stopped, "the first submit stops in the capture phase");
  assert.deepEqual(seen, [], "the app's handler never saw the unanswered form");
  answer(form.parent.querySelector("dialog"), "confirm");
  assert.deepEqual(seen, [[]], "the answered form reaches the app as it is, with no confirm field");
});

test("without requestSubmit the form still asks, then sends itself with the button's value", () => {
  const btn = new El("button", { type: "submit", "data-ui-confirm": "Restart m-02?" });
  btn.name = "run";
  btn.value = "m-02";
  const form = new El("form", { method: "post" }, [btn]);
  form.sent = [];
  form.submit = () => form.sent.push(form.querySelectorAll("input[type=hidden]").map((i) => i.getAttribute("name") + "=" + i.getAttribute("value")));
  const p = page("http://localhost/", [form]);
  assert.ok(p.fire("submit", form, { submitter: btn }).prevented, "it waits for the answer");
  assert.deepEqual(form.sent, []);
  answer(form.parent.querySelector("dialog"), "confirm");
  assert.deepEqual(form.sent, [["run=m-02"]]);
  assert.equal(form.querySelectorAll("input[type=hidden]").length, 0, "nothing is left in the form");
});

test("a browser without <dialog> asks with its own question, and only the exact name says yes", () => {
  const showModal = El.prototype.showModal;
  El.prototype.showModal = undefined;
  try {
    const btn = new El("button", { type: "submit", "data-ui-confirm": "Delete machine m-04?", "data-ui-confirm-name": "m-04" });
    const form = postForm({}, [btn]);
    const p = page("http://localhost/", [form]);
    form.page = p;
    El.reply = "m-0";
    assert.ok(p.fire("submit", form, { submitter: btn }).prevented);
    assert.equal(El.asked, "Delete machine m-04? Type m-04 to go ahead.");
    assert.deepEqual(form.sent, [], "almost the name sends nothing");
    El.reply = " m-04 ";
    p.fire("submit", form, { submitter: btn });
    assert.deepEqual(form.sent, [[btn]]);
  } finally {
    El.prototype.showModal = showModal;
    El.reply = El.asked = undefined;
  }
});

test("Enter in the name field confirms once the name is typed, spaces around it allowed, and does nothing before", () => {
  const btn = new El("button", { type: "submit", "data-ui-confirm": "Delete card 20261102-e472?", "data-ui-confirm-name": "20261102-e472" });
  const form = postForm({}, [btn]);
  const p = page("http://localhost/", [form]);
  form.page = p;
  p.fire("submit", form, { submitter: btn });
  const dlg = form.parent.querySelector("dialog");
  const typed = dlg.querySelector("[data-ui-name] input");
  const enter = () => { const k = { key: "Enter", preventDefault() { k.prevented = true; } }; typed.onkeydown(k); return k; };
  typed.value = "20261102-e47";
  typed.oninput();
  assert.ok(enter().prevented, "Enter never sends the page's form by itself");
  assert.deepEqual(form.sent, []);
  typed.value = "  20261102-e472 ";
  typed.oninput();
  enter();
  assert.deepEqual(form.sent, [[btn]]);
});

test("the confirm button repeats the pressed button's words without its shortcut", () => {
  const btn = new El("button", { type: "submit", "data-ui-confirm": "Delete card 7?" }, [new El("kbd")]);
  btn.textContent = "Delete card d";
  btn.children[0].textContent = "d";
  const form = postForm({}, [btn]);
  const p = page("http://localhost/", [form]);
  form.page = p;
  p.fire("submit", form, { submitter: btn });
  assert.equal(form.parent.querySelector("dialog button[value='confirm']").textContent, "Delete card");
});

test("an app's own element with the id ui-confirm is never taken for the kit's dialog", () => {
  const theirs = new El("dialog", { id: "ui-confirm" }, [new El("h2", { class: "ui-dialog-title" })]);
  const btn = new El("button", { type: "submit", "data-ui-confirm": "Delete card 7?" });
  const form = postForm({}, [btn]);
  const p = page("http://localhost/", [theirs, form]);
  form.page = p;
  p.fire("submit", form, { submitter: btn });
  const ours = form.parent.querySelector("dialog[data-ui-confirm-dialog]");
  assert.ok(ours && ours !== theirs && ours.open);
  assert.equal(ours.querySelector(".ui-dialog-title").textContent, "Delete card 7?");
  assert.equal(theirs.open, undefined, "the app's element is left alone");
  assert.equal(theirs.querySelector(".ui-dialog-title").textContent, "");
});

test("the fold button folds its section to the head and opens it again, and says which in aria-expanded", () => {
  const btn = new El("button", { type: "button", "data-ui-fold": "", "aria-expanded": "true", "aria-controls": "sec-body" });
  const icon = new El("svg");
  btn.appendChild(icon);
  const head = new El("div", { class: "ui-section-head" }, [btn]);
  const sec = new El("section", { class: "ui-section", id: "sec" }, [head, new El("div", { class: "ui-section-body", id: "sec-body" })]);
  const p = page("http://localhost/usages", [sec]);
  p.fire("click", icon);
  assert.ok(sec.hasAttribute("data-ui-folded"), "a click on the chevron folds it");
  assert.equal(btn.getAttribute("aria-expanded"), "false");
  p.fire("click", btn);
  assert.equal(sec.hasAttribute("data-ui-folded"), false, "a second click opens it");
  assert.equal(btn.getAttribute("aria-expanded"), "true");
});

test("a notice's close button takes the notice away, and only it", () => {
  const icon = new El("svg");
  const close = new El("button", { class: "ui-notice-close", type: "button", "data-ui-close": "" }, [icon]);
  const notice = new El("div", { class: "ui-box ui-notice", "data-meaning": "warning" }, [close]);
  const other = new El("div", { class: "ui-box", "data-tone": "info" });
  const p = page("http://localhost/", [notice, other]);
  p.fire("click", icon);
  assert.equal(notice.parent, null, "the closed notice is gone");
  assert.notEqual(other.parent, null, "the other notice stays");
});

test("a light's link is a button with kit.js, so Space opens its popover as Enter does, and its href stays for no JS", () => {
  const btn = new El("a", { class: "ui-light-btn", href: "/settings#license", "data-ui-light": "", "aria-controls": "license-pop", "aria-expanded": "false" });
  const pop = new El("div", { class: "ui-pop", id: "license-pop", hidden: "" });
  pop.hidden = true;
  const p = page("http://localhost/", [new El("div", { class: "ui-light" }, [btn, pop])]);
  assert.equal(btn.getAttribute("role"), "button");
  assert.equal(btn.getAttribute("href"), "/settings#license");
  const space = p.fire("keydown", btn, { key: " " });
  assert.ok(space.prevented, "Space does not scroll the page");
  assert.equal(btn.getAttribute("aria-expanded"), "true");
  assert.equal(pop.hidden, false);
  p.fire("keydown", btn, { key: " " });
  assert.equal(btn.getAttribute("aria-expanded"), "false", "a second Space closes it");
  assert.equal(pop.hidden, true);
});

// The License section's features table with one feature switch, as ui/license-features draws it with Switches, posting to mankit's route.
function switchTable(id, on) {
  const btn = new El("button", { class: "ui-license-switch", type: "button", role: "switch", "aria-checked": String(on), "data-ui-post": `/api/features/${id}/${on ? "disable" : "enable"}`, "data-ui-post-name": id, "data-ui-post-label": `Switch ${on ? "off" : "on"}` });
  const table = new El("div", { class: "ui-list ui-license-features", role: "region" }, [new El("table", {}, [btn]), new El("p", { class: "ui-license-note" })]);
  return { btn, table };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const askedQuestion = (id, style = "yes_no") => ({ kind: "Question", data: { id, action: "change", system: false, style, detail: "Switch on the feature tracing?" }, errors: [] });

test("a feature switch posts to mankit's route, asks serve's Question in the kit's dialog, then posts again with confirm=<its id> and reloads the page", async () => {
  const { btn, table } = switchTable("tracing", false);
  const answers = [[428, askedQuestion("q-1")], [200, { kind: "FeatureList", data: [], errors: [] }]];
  const p = page("http://localhost/settings", [table], { post: () => answers.shift() });
  assert.ok(p.fire("click", btn).prevented);
  assert.equal(btn.getAttribute("aria-busy"), "true");
  assert.equal(p.fire("click", btn) && p.fetches.length, 1, "a busy switch posts nothing more");
  await tick();
  assert.deepEqual(p.fetches, ["/api/features/tracing/enable"], "the first post goes without a yes");
  const dlg = table.parent.querySelector("dialog.ui-dialog");
  assert.ok(dlg.open);
  assert.equal(dlg.querySelector(".ui-dialog-title").textContent, "Switch on the feature tracing?", "the dialog asks the Question's own words");
  const yes = dlg.querySelector("button[value='confirm']");
  assert.equal(yes.textContent, "Switch on");
  assert.equal(dlg.querySelector("[data-ui-name]").hidden, true, "a yes_no Question asks for no name");
  yes.click();
  await tick();
  assert.deepEqual(p.fetches, ["/api/features/tracing/enable", "/api/features/tracing/enable?confirm=q-1"]);
  assert.equal(p.location.reloaded, 1, "a switch that went through redraws the page");
  assert.equal(table.querySelector("[role=alert]"), null);
});

test("Remember my answer ticked on serve's Question posts again with remember=yes, so the gate stops asking for its type", async () => {
  const { btn, table } = switchTable("tracing", false);
  let n = 0;
  const p = page("http://localhost/settings", [table], { post: () => (n++ ? [200, { kind: "FeatureList", data: [], errors: [] }] : [428, askedQuestion("q-1", "yes_no")]) });
  p.fire("click", btn);
  await tick();
  const dlg = table.parent.querySelector("dialog.ui-dialog");
  const remember = dlg.querySelector(".ui-check");
  assert.equal(remember.hidden, false, "a settings Question, no change to the system itself, offers it");
  remember.querySelector("input").checked = true;
  dlg.querySelector("button[value='confirm']").click();
  await tick();
  assert.deepEqual(p.fetches, ["/api/features/tracing/enable", "/api/features/tracing/enable?confirm=q-1&remember=yes"]);
});

test("a type_name Question waits for the feature's id, and Cancel posts nothing more", async () => {
  const { btn, table } = switchTable("tracing", true);
  const p = page("http://localhost/settings", [table], { post: () => [428, askedQuestion("q-2", "type_name")] });
  p.fire("click", btn);
  await tick();
  const dlg = table.parent.querySelector("dialog.ui-dialog");
  assert.equal(dlg.querySelector("[data-ui-name] code").textContent, "tracing");
  assert.equal(dlg.querySelector("button[value='confirm']").disabled, true);
  assert.equal(dlg.querySelector("button[value='confirm']").textContent, "Switch off");
  answer(dlg, "cancel");
  await tick();
  assert.deepEqual(p.fetches, ["/api/features/tracing/disable"]);
  assert.equal(p.location.reloaded, undefined);
});

test("a feature a license keeps closed is refused before any question: its detail shows in the table and nothing reloads", async () => {
  const { btn, table } = switchTable("mcp", false);
  const detail = "the feature mcp needs a license or trial";
  const p = page("http://localhost/settings", [table], { post: () => [400, { kind: "Error", data: null, errors: [{ type: "refused", reason: "feature_locked", detail }] }] });
  p.fire("click", btn);
  await tick();
  assert.equal(table.parent.querySelector("dialog.ui-dialog"), null, "nothing is asked");
  const box = table.querySelector(".ui-box[role=alert]");
  assert.equal(box.textContent, detail);
  assert.equal(box.getAttribute("data-tone"), "bad");
  assert.equal(btn.getAttribute("aria-busy"), null);
  assert.equal(p.location.reloaded, undefined);
});

test("a switch that went through inside a lazy section reloads only that section", async () => {
  const { btn, table } = switchTable("tracing", false);
  const box = new El("div", { class: "ui-lazy", "data-ui-src": "/part/settings/license" }, [new El("section", { class: "ui-section" }, [table])]);
  const p = page("http://localhost/settings", [box], { post: () => [200, { kind: "FeatureList", data: [], errors: [] }] });
  await tick();
  p.fire("click", btn);
  await tick();
  assert.deepEqual(p.fetches.slice(-2), ["/api/features/tracing/enable", "/part/settings/license"]);
  assert.equal(p.location.reloaded, undefined);
});

// serve's gate answers, and what the kit makes of each, shared with react/confirm.test.js.
const gateAnswers = JSON.parse(readFileSync(new URL("../testdata/gate-answers.json", import.meta.url), "utf8")).cases;

for (const c of gateAnswers) {
  test(`a switch reads ${c.name} as React does`, async () => {
    const { btn, table } = switchTable("tracing", true);
    const p = page("http://localhost/settings", [table], { post: () => [c.status, c.body, c.statusText] });
    p.fire("click", btn);
    await tick();
    const dlg = table.parent.querySelector("dialog.ui-dialog");
    const alert = table.querySelector("[role=alert]");
    if (c.want.question) {
      assert.ok(dlg && dlg.open, "the Question is asked");
      assert.equal(dlg.querySelector(".ui-dialog-title").textContent, c.want.question.detail);
      assert.equal(dlg.querySelector("[data-ui-name]").hidden, !c.want.question.typeName);
      assert.equal(dlg.querySelector(".ui-check").hidden, !c.want.question.remember);
      assert.equal(alert, null);
    } else {
      assert.ok(!dlg || !dlg.open, "nothing is asked");
      assert.equal(alert ? alert.textContent : null, c.want.problem || null);
    }
    assert.equal(p.location.reloaded, c.want.done ? 1 : undefined);
    assert.equal(btn.getAttribute("aria-busy"), null, "the switch is free again");
  });
}

// The add-license part as ui/license-add draws it: a file input, a textarea and the place radios in a form marked for kit.js.
function addForm({ pasted = "", file, org = false } = {}) {
  const input = new El("input", { id: "license-add-file", type: "file" });
  input.files = file ? [{ text: () => Promise.resolve(file) }] : [];
  const text = new El("textarea", { id: "license-add-text" });
  text.value = pasted;
  const app = new El("input", { type: "radio", name: "license-add-place", value: "app" });
  const all = new El("input", { type: "radio", name: "license-add-place", value: "org" });
  app.checked = !org;
  all.checked = org;
  const form = new El("form", { class: "ui-license-add-form", method: "dialog", "data-ui-license-add": "", "data-ui-post": "/api/licenses", "data-ui-post-name": "license", "data-ui-post-label": "Add the license" },
    [input, text, new El("p", { class: "ui-license-add-hint", hidden: true }), new El("fieldset", {}, [app, all]), new El("button", { class: "ui-btn", type: "submit" })]);
  form.method = "dialog";
  return new El("details", { class: "ui-license-add" }, [form]);
}
const licenseFile = '{"apiVersion":"elderlygate/mankit/license/v1","kind":"License","data":{"id":"lic-20261201-ada"}}';
const taken = { kind: "LicenseShow", data: { state: "licensed" }, errors: [] };

for (const c of gateAnswers) {
  test(`adding a license reads ${c.name} as React does`, async () => {
    const part = addForm({ pasted: licenseFile });
    const form = part.querySelector("form");
    const p = page("http://localhost/settings", [part], { post: () => [c.status, c.body, c.statusText] });
    p.fire("submit", form);
    await tick();
    const dlg = part.parent.querySelector("dialog.ui-dialog");
    const alert = form.querySelector("[role=alert]");
    if (c.want.question) {
      assert.ok(dlg && dlg.open, "the Question is asked");
      assert.equal(dlg.querySelector(".ui-dialog-title").textContent, c.want.question.detail);
      assert.equal(dlg.querySelector("[data-ui-name]").hidden, !c.want.question.typeName);
      assert.equal(dlg.querySelector(".ui-check").hidden, !c.want.question.remember);
      assert.equal(alert, null);
    } else {
      assert.ok(!dlg || !dlg.open, "nothing is asked");
      assert.equal(alert ? alert.textContent : null, c.want.problem || null);
    }
    assert.equal(p.location.reloaded, c.want.done ? 1 : undefined);
    assert.equal(form.getAttribute("aria-busy"), null, "the form is free again");
    assert.equal(form.querySelector("button[type=submit]").getAttribute("aria-busy"), null, "so is its button");
  });
}

test("the submit button is aria-busy with the form while the post is out", async () => {
  const part = addForm({ pasted: licenseFile });
  const form = part.querySelector("form");
  const p = page("http://localhost/settings", [part], { post: () => [200, taken] });
  p.fire("submit", form);
  assert.equal(form.querySelector("button[type=submit]").getAttribute("aria-busy"), "true");
  await tick();
  assert.equal(form.querySelector("button[type=submit]").getAttribute("aria-busy"), null);
});

test("a hint says the picked file is used only while a file is picked and text is pasted", () => {
  const part = addForm({ pasted: licenseFile, file: licenseFile });
  const form = part.querySelector("form");
  const hint = form.querySelector(".ui-license-add-hint");
  const p = page("http://localhost/settings", [part]);
  p.fire("input", form.querySelector("textarea"));
  assert.equal(hint.hidden, false);
  form.querySelector("textarea").value = "  ";
  p.fire("input", form.querySelector("textarea"));
  assert.equal(hint.hidden, true);
});

test("adding a license posts the pasted file as the body, asks serve's Question, then posts it again with confirm=<its id> and reloads", async () => {
  const part = addForm({ pasted: licenseFile });
  const form = part.querySelector("form");
  const answers = [[428, askedQuestion("q-7")], [200, taken]];
  const p = page("http://localhost/settings", [part], { post: () => answers.shift() });
  assert.ok(p.fire("submit", form).prevented, "the form itself sends nothing");
  assert.equal(form.getAttribute("aria-busy"), "true");
  p.fire("submit", form);
  await tick();
  assert.equal(p.sent.length, 1, "a busy form posts nothing more");
  assert.deepEqual(JSON.parse(JSON.stringify(p.sent[0])), { url: "/api/licenses", body: licenseFile, headers: { Accept: "application/json", "Content-Type": "application/json" } });
  const dlg = part.parent.querySelector("dialog.ui-dialog");
  assert.ok(dlg.open);
  assert.equal(dlg.querySelector("button[value='confirm']").textContent, "Add the license");
  dlg.querySelector("button[value='confirm']").click();
  await tick();
  assert.deepEqual(p.sent.map((s) => [s.url, s.body]), [["/api/licenses", licenseFile], ["/api/licenses?confirm=q-7", licenseFile]]);
  assert.equal(p.location.reloaded, 1);
  assert.equal(form.getAttribute("aria-busy"), null);
});

test("a picked license file is sent as it is, and for every app it names the post carries ?org=true, then &confirm=", async () => {
  const part = addForm({ file: licenseFile, pasted: "ignored", org: true });
  const answers = [[428, askedQuestion("q-8")], [200, taken]];
  const p = page("http://localhost/settings", [part], { post: () => answers.shift() });
  p.fire("submit", part.querySelector("form"));
  await tick();
  part.parent.querySelector("dialog.ui-dialog button[value='confirm']").click();
  await tick();
  assert.deepEqual(p.sent.map((s) => [s.url, s.body]), [["/api/licenses?org=true", licenseFile], ["/api/licenses?org=true&confirm=q-8", licenseFile]]);
});

test("a refused license file shows its detail in the form, asks nothing and reloads nothing", async () => {
  const part = addForm({ pasted: licenseFile });
  const detail = "the license file's signature does not match what it holds";
  const p = page("http://localhost/settings", [part], { post: () => [400, { kind: "Error", data: null, errors: [{ type: "refused", reason: "signature", detail }] }] });
  p.fire("submit", part.querySelector("form"));
  await tick();
  assert.equal(part.parent.querySelector("dialog.ui-dialog"), null);
  assert.equal(part.querySelector("form [role=alert]").textContent, detail);
  assert.equal(p.location.reloaded, undefined);
});

test("Cancel on the add Question posts nothing more, and an empty form posts nothing at all", async () => {
  const part = addForm({ pasted: licenseFile });
  const p = page("http://localhost/settings", [part], { post: () => [428, askedQuestion("q-9")] });
  p.fire("submit", part.querySelector("form"));
  await tick();
  answer(part.parent.querySelector("dialog.ui-dialog"), "cancel");
  await tick();
  assert.equal(p.sent.length, 1);
  assert.equal(p.location.reloaded, undefined);

  const empty = addForm({ pasted: "  " });
  const q = page("http://localhost/settings", [empty], { post: () => [200, taken] });
  q.fire("submit", empty.querySelector("form"));
  await tick();
  assert.equal(q.sent.length, 0);
  assert.equal(empty.querySelector("form [role=alert]").textContent, "Pick a license file or paste it first.");
  assert.equal(empty.querySelector("form").getAttribute("aria-busy"), null);
});

test("a license taken inside a lazy section reloads only that section", async () => {
  const part = addForm({ pasted: licenseFile });
  const box = new El("div", { class: "ui-lazy", "data-ui-src": "/part/settings/license" }, [new El("section", { class: "ui-section" }, [part])]);
  const p = page("http://localhost/settings", [box], { post: () => [200, taken] });
  await tick();
  p.fire("submit", part.querySelector("form"));
  await tick();
  assert.deepEqual(p.fetches.slice(-2), ["/api/licenses", "/part/settings/license"]);
  assert.equal(p.location.reloaded, undefined);
});

test("a click inside the add-license form, such as in its text area, posts nothing; only its submit does", async () => {
  const part = addForm({ pasted: licenseFile });
  const p = page("http://localhost/settings", [part], { post: () => [200, taken] });
  assert.equal(p.fire("click", part.querySelector("textarea")).prevented, undefined, "the click goes on as a plain click");
  assert.equal(p.fire("click", part.querySelector("button[type=submit]")).prevented, undefined, "the submit button's click goes on to submit the form");
  await tick();
  assert.equal(p.sent.length, 0, "only the submit posts");
});

// The Config file section as ui/config-editor draws it for a loaded file: the version, the line numbers and the text area in a form marked for kit.js, Save and Reload.
const configText = "# example's settings\nconfirm:\n  move: yes-no\ntoken: <hidden>\nport: 7790\n";
const configVersion = "sha256:3f1c0a9e8b7d6c5f4e3d2c1b0a9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a19";
function configSection(text = configText) {
  const area = new El("textarea", { class: "ui-config-text", id: "config-file-text", name: "text" });
  area.value = area.defaultValue = text;
  area.setSelectionRange = (from, to) => { area.selected = [from, to]; };
  const ol = new El("ol", { class: "ui-config-lines" }, text.split("\n").map((_, i) => Object.assign(new El("li"), { text: String(i + 1) })));
  const reload = new El("button", { class: "ui-btn", type: "button", "data-ui-config-reload": "" });
  const acts = new El("div", { class: "ui-config-acts" }, [new El("button", { class: "ui-btn", type: "submit" }), reload]);
  const form = new El("form", { class: "ui-config-form", method: "dialog", "data-ui-config-form": "", "data-ui-put": "/api/config", "data-ui-post-name": "config.yaml", "data-ui-post-label": "Save the config file" },
    [new El("input", { type: "hidden", name: "version", value: configVersion }), new El("div", { class: "ui-config-edit" }, [ol, area]), acts]);
  return { section: new El("section", { class: "ui-config" }, [form]), form, area, ol, reload };
}
// refusal is what the form shows of a refused save: each listed problem as {line, detail}, the marked line numbers, and whether it says the file changed.
function refusal(form) {
  const list = form.querySelector(".ui-config-errors");
  const errors = list ? list.children.map((li) => ({ line: li.children[0].tagName === "button" ? Number(li.children[0].getAttribute("data-ui-line")) : 0, detail: li.children[li.children.length - 1].text })) : [];
  const marked = form.querySelectorAll(".ui-config-lines li[data-tone=bad]").map((li) => [li.text, li.getAttribute("title")]);
  const box = form.querySelector("[data-ui-config-changed]");
  return { errors, marked, changed: box ? box.children[0].text : null };
}
const configDoor = JSON.parse(readFileSync(new URL("../testdata/config-answers.json", import.meta.url), "utf8"));
const configAnswers = configDoor.cases;
const configQuestion = configAnswers[0];
const configSaved = configAnswers.find((c) => c.want.done);

test("Save sends PUT {text, version}, asks the Question with the name to type and no Remember, then sends it again with confirm=<its id> and reloads", async () => {
  const { section, form, area } = configSection();
  area.value = configDoor.put.text;
  const answers = [[configQuestion.status, configQuestion.body], [configSaved.status, configSaved.body]];
  const p = page("http://localhost/settings", [section], { post: () => answers.shift() });
  assert.ok(p.fire("submit", form).prevented, "the form itself sends nothing");
  assert.equal(form.getAttribute("aria-busy"), "true");
  await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(p.sent[0])), { url: "/api/config", method: "PUT", body: JSON.stringify(configDoor.put), headers: { Accept: "application/json", "Content-Type": "application/json" } });
  const dlg = section.parent.querySelector("dialog.ui-dialog");
  assert.ok(dlg.open);
  assert.equal(dlg.querySelector(".ui-dialog-title").textContent, configQuestion.want.question.detail);
  assert.equal(dlg.querySelector("[data-ui-name] code").textContent, "config.yaml");
  assert.equal(dlg.querySelector(".ui-check").hidden, true, "the answer is never remembered, so nothing offers it");
  const yes = dlg.querySelector("button[value='confirm']");
  assert.equal(yes.textContent, "Save the config file");
  assert.equal(yes.disabled, true);
  const typed = dlg.querySelector("[data-ui-name] input");
  typed.value = "config.yaml";
  typed.oninput();
  yes.click();
  await tick();
  assert.deepEqual(p.sent.map((s) => [s.method, s.url, s.body]), [["PUT", "/api/config", p.sent[0].body], ["PUT", "/api/config?confirm=qConfig7Hk2mPz9Lw", p.sent[0].body]]);
  assert.equal(p.location.reloaded, 1, "the saved file is drawn again from the server");
});

for (const c of configAnswers) {
  test(`Save reads ${c.name} as React does`, async () => {
    const { section, form } = configSection();
    const p = page("http://localhost/settings", [section], { post: () => [c.status, c.body, c.statusText] });
    p.fire("submit", form);
    await tick();
    const dlg = section.parent.querySelector("dialog.ui-dialog");
    if (c.want.question) {
      assert.ok(dlg && dlg.open, "the Question is asked");
      assert.equal(dlg.querySelector("[data-ui-name]").hidden, !c.want.question.typeName);
    } else {
      assert.ok(!dlg || !dlg.open, "nothing is asked");
    }
    const said = form.querySelector("[data-ui-post-said]");
    assert.equal(said ? said.textContent : null, c.want.problem || null);
    const r = refusal(form);
    assert.deepEqual(r.errors, c.want.errors || []);
    assert.deepEqual(r.marked, (c.want.errors || []).filter((e) => e.line).sort((a, b) => a.line - b.line).map((e) => [String(e.line), e.detail]));
    assert.equal(r.changed, c.want.changed || null);
    if (c.want.changed) {
      const again = form.querySelector("[data-ui-config-changed] .ui-config-again");
      assert.deepEqual(again.children.map((b) => [b.getAttribute("type"), b.text, b.hasAttribute("data-ui-config-reload")]), [["submit", "Save again", false], ["button", "Reload", true]]);
    }
    assert.equal(form.querySelector("textarea").getAttribute("aria-invalid"), c.want.errors ? "true" : null);
    assert.equal(p.location.reloaded, c.want.done ? 1 : undefined);
    assert.equal(form.getAttribute("aria-busy"), null, "the form is free again");
  });
}

test("the next Save takes the last refusal away before it draws its own", async () => {
  const { section, form } = configSection();
  const lined = configAnswers.find((c) => c.want.errors), changed = configAnswers.find((c) => c.want.changed);
  const answers = [[lined.status, lined.body], [changed.status, changed.body]];
  const p = page("http://localhost/settings", [section], { post: () => answers.shift() });
  p.fire("submit", form);
  await tick();
  assert.equal(refusal(form).errors.length, 4);
  assert.equal(form.querySelector(".ui-config-errors").getAttribute("id"), "config-file-errors");
  assert.equal(form.querySelector("textarea").getAttribute("aria-describedby"), "config-file-errors");
  assert.ok(form.children.indexOf(form.querySelector(".ui-config-errors")) < form.children.indexOf(form.querySelector(".ui-config-acts")), "the list sits before the buttons, as the partial draws it");
  p.fire("submit", form);
  await tick();
  assert.deepEqual(refusal(form), { errors: [], marked: [], changed: changed.want.changed });
  assert.equal(form.querySelector("textarea").getAttribute("aria-describedby"), null);
});

test("a problem's Line button selects that line in the text", async () => {
  const { section, form, area } = configSection();
  const lined = configAnswers.find((c) => c.want.errors);
  const p = page("http://localhost/settings", [section], { post: () => [lined.status, lined.body] });
  p.fire("submit", form);
  await tick();
  p.fire("click", form.querySelector("[data-ui-line='5']"));
  assert.equal(El.focused, area);
  assert.deepEqual(area.selected, [configText.indexOf("port"), configText.indexOf("port") + "port: 7790".length]);
});

test("the line numbers follow the text as it is typed", () => {
  const { section, area, ol } = configSection();
  const p = page("http://localhost/settings", [section]);
  area.value = configText + "extra: 1\nmore: 2\n";
  p.fire("input", area);
  assert.deepEqual(ol.children.map((li) => li.text), ["1", "2", "3", "4", "5", "6", "7", "8"]);
});

test("Reload of an unedited file reloads at once; of an edited one it asks first, and Cancel keeps the edits", () => {
  const { section, area, reload } = configSection();
  const p = page("http://localhost/settings", [section]);
  p.fire("click", reload);
  assert.equal(p.location.reloaded, 1, "nothing to drop, nothing to ask");
  area.value = "port: 1\n";
  p.fire("click", reload);
  const dlg = section.parent.querySelector("dialog.ui-dialog");
  assert.ok(dlg.open);
  assert.equal(dlg.querySelector(".ui-dialog-title").textContent, "Drop your edits and load the config file again?");
  assert.equal(dlg.querySelector("button[value='confirm']").getAttribute("data-variant"), "danger");
  assert.equal(dlg.querySelector(".ui-check").hidden, true);
  answer(dlg, "cancel");
  assert.equal(p.location.reloaded, 1);
  assert.equal(area.value, "port: 1\n");
  p.fire("click", reload);
  answer(dlg, "confirm");
  assert.equal(p.location.reloaded, 2);
});

test("Reload inside a lazy section reloads only that section, and a file that could not be read has Reload too", async () => {
  const { section, reload } = configSection();
  const box = new El("div", { class: "ui-lazy", "data-ui-src": "/part/settings/config" }, [section]);
  const failed = new El("section", { class: "ui-config" }, [new El("div", { class: "ui-box", "data-tone": "bad", role: "alert" }), new El("div", { class: "ui-config-acts" }, [new El("button", { class: "ui-btn", type: "button", "data-ui-config-reload": "" })])]);
  const p = page("http://localhost/settings", [box, failed]);
  await tick();
  p.fire("click", reload);
  assert.deepEqual(p.fetches.slice(-1), ["/part/settings/config"]);
  p.fire("click", failed.querySelector("[data-ui-config-reload]"));
  assert.equal(p.location.reloaded, 1);
});

test("Save again in the changed box sends the save again, and takes the box away first", async () => {
  const { section, form } = configSection();
  const changed = configAnswers.find((c) => c.want.changed);
  const answers = [[changed.status, changed.body], [configQuestion.status, configQuestion.body]];
  const p = page("http://localhost/settings", [section], { post: () => answers.shift() });
  p.fire("submit", form);
  await tick();
  El.focused = null;
  p.fire("submit", form, { submitter: form.querySelector("[data-ui-config-changed] button[type=submit]") });
  assert.equal(form.querySelector("[data-ui-config-changed]"), null);
  assert.equal(El.focused, form.querySelector("textarea"), "the focus goes to the text, not with the button");
  await tick();
  assert.equal(p.sent.length, 2);
  assert.ok(section.parent.querySelector("dialog.ui-dialog").open, "the second try asks the Question");
});

test("Read again on a lazy section asks before it drops edits in its config text, and Cancel keeps them", async () => {
  const again = new El("a", { class: "ui-iconbtn", href: "/settings?fresh=1", "data-ui-again": "" });
  const tools = new El("span", { class: "ui-section-tools", "data-ui-tools": "" }, [again]);
  const { section, area } = configSection();
  const box = new El("div", { class: "ui-lazy", "data-ui-src": "/part/settings/config" }, [new El("section", { class: "ui-section" }, [new El("div", { class: "ui-section-head" }, [tools]), section])]);
  const p = page("http://localhost/settings", [box]);
  await tick();
  p.fire("click", again);
  assert.equal(p.fetches.at(-1), "/part/settings/config?fresh=1", "nothing edited, nothing to ask");
  again.removeAttribute("aria-busy");
  area.value = "port: 1\n";
  const before = p.fetches.length;
  p.fire("click", again);
  const dlg = box.parent.querySelector("dialog.ui-dialog");
  assert.ok(dlg.open);
  assert.equal(dlg.querySelector(".ui-dialog-title").textContent, "Drop your edits and load the config file again?");
  answer(dlg, "cancel");
  assert.equal(p.fetches.length, before, "Cancel reads nothing");
  p.fire("click", again);
  answer(dlg, "confirm");
  assert.equal(p.fetches.at(-1), "/part/settings/config?fresh=1");
  assert.equal(p.fetches.length, before + 1);
});

test("a 409 changed without a detail says its message, else what the server answered, as React does", async () => {
  for (const [problem, want] of [[{ type: "refused", reason: "changed", message: "the config moved on" }, "the config moved on"], [{ type: "refused", reason: "changed" }, "The server answered 409 Conflict"]]) {
    const { section, form } = configSection();
    const p = page("http://localhost/settings", [section], { post: () => [409, { kind: "Error", data: null, errors: [problem] }, "Conflict"] });
    p.fire("submit", form);
    await tick();
    assert.equal(refusal(form).changed, want);
  }
});

// CLI only (ADR-S04): each action names the command it runs (data-ui-cli), and kit.js disables those GET /api/commands says are CLI only, shared with react/cli-only.test.js.
const cliDoc = JSON.parse(readFileSync(new URL("../testdata/commands-answers.json", import.meta.url), "utf8"));
const cliOnlyAll = cliDoc.cases[0];
// said is the words of el and all it holds, as a reader hears them.
const said = (el) => el.children.length ? el.children.map(said).join("") : el.textContent;

// cliPage is a Settings page with each action that can be made CLI only, as the partials draw them: the config file's Save, a switch that enables and one that disables, and the add-license form's button.
function cliPage(fetched) {
  const config = configSection();
  const save = config.form.querySelector(".ui-config-acts button[type=submit]");
  save.setAttribute("data-ui-cli", "config apply");
  const on = switchTable("tracing", false), off = switchTable("layout", true);
  on.btn.setAttribute("data-ui-cli", "feature enable");
  off.btn.setAttribute("data-ui-cli", "feature disable");
  on.table.querySelector("table").appendChild(off.btn);
  const add = addForm({ pasted: licenseFile });
  const addButton = add.querySelector("button[type=submit]");
  addButton.setAttribute("data-ui-cli", "license add");
  const p = page("http://localhost/settings", [config.section, on.table, add], fetched);
  return { p, config, save, on: on.btn, off: off.btn, features: on.table, add: add.querySelector("form"), addButton };
}
const lines = (scope) => scope.querySelectorAll(".ui-cli-only").map(said);
const offered = (b) => !b.hasAttribute("disabled") && b.getAttribute("aria-disabled") !== "true";

for (const c of cliDoc.cases) {
  test(`GET /api/commands: ${c.name} disables what React disables`, async () => {
    const x = cliPage({ commands: [c.status, c.body, c.statusText] });
    await tick();
    assert.ok(x.p.fetches.includes("/api/commands"));
    const off = { "config apply": x.save, "feature enable": x.on, "feature disable": x.off, "license add": x.addButton };
    assert.deepEqual(Object.keys(off).filter((cmd) => !offered(off[cmd])), c.want.cliOnly);
    assert.deepEqual([...lines(x.config.form), ...lines(x.features), ...lines(x.add)], c.want.cliOnly.map((cmd) => `CLI only on this machine, as ${c.body.data.commands.find((e) => e.name === cmd).variable} says: run ${c.want.command} ${cmd} in a terminal`));
    // Each disabled action is described by its line.
    for (const cmd of c.want.cliOnly) assert.equal(off[cmd].getAttribute("aria-describedby"), [x.config.form, x.features, x.add].flatMap((sc) => sc.querySelectorAll(".ui-cli-only")).find((l) => l.getAttribute("data-ui-cli-said") === cmd).getAttribute("id"));
  });
}

test("a CLI-only Save is disabled, its line sits after the buttons, the text stays readable, and a submit sends nothing", async () => {
  const x = cliPage({ commands: [cliOnlyAll.status, cliOnlyAll.body], post: () => assert.fail("nothing is sent") });
  await tick();
  const form = x.config.form;
  assert.equal(x.save.getAttribute("disabled"), "");
  const line = form.querySelector(".ui-cli-only");
  assert.equal(form.children.indexOf(line), form.children.indexOf(form.querySelector(".ui-config-acts")) + 1);
  assert.deepEqual(line.querySelectorAll("code").map((c) => c.textContent), ["NW_EXAMPLE_COMMAND_CONFIG_APPLY_CLI_ONLY", "nw-example config apply"], "the variable as the answer gives it, then the command to run");
  assert.equal(x.config.area.hasAttribute("disabled") || x.config.area.hasAttribute("readonly"), false);
  x.config.area.value = "port: 1\n";
  x.p.fire("submit", form);
  x.p.fire("submit", form, { submitter: x.save });
  await tick();
  assert.deepEqual(x.p.sent, []);
  assert.equal(x.config.area.value, "port: 1\n");
});

test("a CLI-only switch keeps its focus, says why and posts nothing; the add-license form's button is disabled and its form sends nothing", async () => {
  const x = cliPage({ commands: [cliOnlyAll.status, cliOnlyAll.body], post: () => assert.fail("nothing is sent") });
  await tick();
  assert.equal(x.on.getAttribute("aria-disabled"), "true");
  assert.equal(x.on.getAttribute("title"), "CLI only on this machine");
  assert.equal(x.on.hasAttribute("disabled"), false, "a switch keeps its focus");
  assert.ok(offered(x.off), "feature disable is not CLI only");
  x.p.fire("click", x.on);
  x.p.fire("submit", x.add);
  await tick();
  assert.deepEqual(x.p.sent, []);
  assert.equal(lines(x.features).length, 1, "one line for the command, under the table");
  assert.ok(x.features.children.indexOf(x.features.querySelector(".ui-cli-only")) < x.features.children.indexOf(x.features.querySelector(".ui-license-note")));
});

test("a page with no action that can be made CLI only does not read GET /api/commands", async () => {
  const { section } = configSection();
  const p = page("http://localhost/settings", [section], { commands: [cliOnlyAll.status, cliOnlyAll.body] });
  await tick();
  assert.equal(p.fetches.includes("/api/commands"), false);
});

test("a lazy section is marked once it lands, and the list is read once for the page", async () => {
  const config = configSection();
  config.form.querySelector(".ui-config-acts button[type=submit]").setAttribute("data-ui-cli", "config apply");
  El.parse["<config>"] = () => [config.section];
  const add = addForm();
  add.querySelector("button[type=submit]").setAttribute("data-ui-cli", "license add");
  const box = new El("div", { class: "ui-lazy", "data-ui-src": "/part/settings/config" });
  const p = page("http://localhost/settings", [add, box], { "/part/settings/config": "<config>", commands: [cliOnlyAll.status, cliOnlyAll.body] });
  await tick();
  await tick();
  assert.equal(config.form.querySelector("button[type=submit]").getAttribute("disabled"), "");
  assert.equal(p.fetches.filter((u) => u === "/api/commands").length, 1);
});

// A list read before a restart can miss a command made CLI only since: the click is refused, 403 cli_only, and the section shows the detail as any problem, keeping what was typed.
for (const [cmd, r] of Object.entries(cliDoc.refused)) {
  test(`a click refused as ${cmd} CLI only shows the detail in its section and keeps the edits`, async () => {
    const x = cliPage({ post: () => [r.status, r.body, r.statusText] });
    const scope = { "config apply": x.config.form, "feature enable": x.features, "license add": x.add }[cmd];
    if (cmd === "config apply") {
      x.config.area.value = "port: 1\n";
      x.p.fire("submit", x.config.form);
    } else if (cmd === "feature enable") x.p.fire("click", x.on);
    else x.p.fire("submit", x.add);
    await tick();
    assert.equal(scope.querySelector("[data-ui-post-said]").textContent, r.body.errors[0].detail);
    assert.equal(x.p.location.reloaded, undefined);
    if (cmd === "config apply") assert.equal(x.config.area.value, "port: 1\n");
    // From then on the action is CLI only; with no list read, the line names the app's command as the app's.
    const b = { "config apply": x.save, "feature enable": x.on, "license add": x.addButton }[cmd];
    assert.equal(offered(b), false);
    assert.deepEqual(lines(scope), [`CLI only on this machine: run the app's ${cmd} in a terminal`]);
    assert.equal(b.getAttribute("aria-describedby"), scope.querySelector(".ui-cli-only").getAttribute("id"));
  });
}

test("a click refused as CLI only marks every action on the page that runs the same command", async () => {
  const r = cliDoc.refused["feature enable"];
  const first = switchTable("tracing", false), second = switchTable("preview", false);
  first.btn.setAttribute("data-ui-cli", "feature enable");
  second.btn.setAttribute("data-ui-cli", "feature enable");
  first.table.querySelector("table").appendChild(second.btn);
  const p = page("http://localhost/settings", [first.table], { post: () => [r.status, r.body, r.statusText] });
  p.fire("click", first.btn);
  await tick();
  assert.deepEqual([first.btn, second.btn].map((b) => b.getAttribute("aria-disabled")), ["true", "true"]);
  const line = first.table.querySelectorAll(".ui-cli-only");
  assert.equal(line.length, 1, "one line for the command");
  assert.deepEqual([first.btn, second.btn].map((b) => b.getAttribute("aria-describedby")), [line[0].getAttribute("id"), line[0].getAttribute("id")]);
  p.fire("click", second.btn);
  await tick();
  assert.equal(p.sent.length, 1, "the second switch posts nothing");
});
