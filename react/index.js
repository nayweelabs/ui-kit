// Thin React wrappers over the kit's classes. Plain ES modules with createElement, so consumers need no build step;
// types are in index.d.ts. Each wrapper draws the same markup as the Go partial of the same name; kit.css does the rest.
import { Component, createElement as h, Fragment, memo, useEffect, useId, useMemo, useRef, useState } from "react";
import { isMap, isScalar, isSeq, LineCounter, parseDocument, Scalar, stringify } from "yaml";
import { foldedEdit, foldRows, headerFor, highlightYaml, rowAtViewOffset, textOffset, toggleComment, viewOffsetOfLine, viewText } from "./yaml-text.js";

const cx = (...names) => names.filter(Boolean).join(" ");
const tone = (t) => (t ? t : undefined);

const paths = {
  star: [["path", { d: "M12 2.6l2.9 6 6.5.8-4.8 4.5 1.2 6.5L12 17.3l-5.8 3.1 1.2-6.5L2.6 9.4l6.5-.8z" }]],
  alert: [["path", { d: "M8 1.8l6.6 11.6H1.4z", strokeWidth: 1.4 }], ["path", { d: "M8 6.2v3.4M8 11.4v.2", strokeWidth: 1.6 }]],
  check: [["circle", { cx: 8, cy: 8, r: 6.3, strokeWidth: 1.4 }], ["path", { d: "M5.2 8.2l1.9 1.9 3.8-4", strokeWidth: 1.5 }]],
  info: [["circle", { cx: 8, cy: 8, r: 6.3, strokeWidth: 1.4 }], ["path", { d: "M8 7.2v4M8 4.8v.2", strokeWidth: 1.6 }]],
  search: [["circle", { cx: 7, cy: 7, r: 4.5, strokeWidth: 1.5 }], ["path", { d: "M10.5 10.5L14 14", strokeWidth: 1.5 }]],
  cards: [["rect", { x: 1.5, y: 1.5, width: 5.5, height: 5.5, rx: 1 }], ["rect", { x: 9, y: 1.5, width: 5.5, height: 5.5, rx: 1 }], ["rect", { x: 1.5, y: 9, width: 5.5, height: 5.5, rx: 1 }], ["rect", { x: 9, y: 9, width: 5.5, height: 5.5, rx: 1 }]],
  list: [["path", { d: "M2 3.5h12M2 8h12M2 12.5h12", strokeWidth: 1.5 }]],
  theme: [["circle", { cx: 8, cy: 8, r: 5.6, strokeWidth: 1.4 }], ["path", { d: "M8 2.4a5.6 5.6 0 0 1 0 11.2z", fill: "currentColor", stroke: "none" }]],
  close: [["path", { d: "M4 4l8 8M12 4l-8 8", strokeWidth: 1.6 }]],
  lock: [["rect", { x: 3.5, y: 7, width: 9, height: 7, rx: 1.5 }], ["path", { d: "M5.5 7V5a2.5 2.5 0 0 1 5 0v2" }]],
  eye: [["path", { d: "M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z" }], ["circle", { cx: 8, cy: 8, r: 2 }]],
  edit: [["path", { d: "M10.8 2.7l2.5 2.5-7.6 7.6-3.2.7.7-3.2z" }], ["path", { d: "M9.3 4.2l2.5 2.5" }]],
  github: [["path", { d: "M8 0c4.42 0 8 3.58 8 8a8.01 8.01 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A8 8 0 0 1 0 8c0-4.42 3.58-8 8-8z", fill: "currentColor", stroke: "none" }]],
};

export function Icon({ name }) {
  if (name === "star") return h("svg", { viewBox: "0 0 24 24", "aria-hidden": true, focusable: "false" }, h("path", paths.star[0][1]));
  const parts = paths[name] || [];
  return h("svg", { viewBox: "0 0 16 16", "aria-hidden": true, focusable: "false", fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round", strokeWidth: 1.4 },
    parts.map(([tag, props], i) => h(tag, { key: i, ...props })));
}

export function Status({ tone: t, label }) {
  return h("span", { className: "ui-status" }, h("span", { className: "ui-dot", "data-tone": t || "none" }), label);
}

export function Pill({ tone: t, variant, label, title, href, pulse, children }) {
  const props = { className: "ui-pill", "data-tone": tone(t), "data-variant": variant || undefined, title, "data-pulse": pulse ? "" : undefined };
  return href ? h("a", { ...props, href }, label ?? children) : h("span", props, label ?? children);
}

export function Count({ tone: t, n, label, showZero, icon, href }) {
  if (!n && !showZero) return null;
  const many = n > 99;
  const props = { className: "ui-count", "data-tone": tone(t), title: !icon && label ? label : undefined,
    "data-icon": icon ? "" : undefined, "data-tip": icon && label ? label : undefined, tabIndex: icon && label && !href ? 0 : undefined, href };
  return h(href ? "a" : "span", props, icon ? h(Icon, { name: icon }) : null,
    label || many ? h(Fragment, null, h("span", { "aria-hidden": true }, many ? "99+" : String(n)), h("span", { className: "ui-sr" }, label || String(n))) : String(n));
}

export function Star({ label = "Focus now", text, chip, corner }) {
  return h("span", { className: "ui-star", "data-chip": chip ? "" : undefined, "data-corner": corner ? "" : undefined, role: "img", "aria-label": label, title: label },
    h(Icon, { name: "star" }), text ? h("span", { "aria-hidden": true }, text) : null);
}

export function Num({ text, href, command }) {
  return href ? h("a", { className: "ui-num", href, title: command }, text) : h("span", { className: "ui-num", title: command }, text);
}

export function Button({ label, variant, size, type = "button", href, kbd, disabled, busy, onClick, children, ...rest }) {
  const props = { className: "ui-btn", "data-variant": variant || undefined, "data-size": size || undefined, onClick, ...rest };
  const body = [label ?? children, kbd ? h(Fragment, { key: "k" }, " ", h("kbd", null, kbd)) : null];
  const away = /^https?:\/\//.test(href || "") ? { target: "_blank", rel: "noopener noreferrer" } : {}; // as the partials' ext
  if (href) return h("a", { ...props, href, ...away, "aria-disabled": disabled || busy ? "true" : undefined, "aria-busy": busy ? "true" : undefined }, ...body);
  return h("button", { ...props, type, disabled: disabled || busy, "aria-busy": busy ? "true" : undefined, "aria-keyshortcuts": kbd }, ...body);
}

export function ErrorBox({ title, cause, command }) {
  return h("div", { className: "ui-box", "data-tone": "bad", role: "alert" },
    h(Icon, { name: "alert" }), h("b", { className: "ui-box-title" }, title),
    cause ? h("p", null, cause) : null, command ? h("code", { className: "ui-cmd" }, command) : null);
}

export function Notice({ tone: t = "info", title, text, link }) {
  const icon = t === "good" ? "check" : t === "warn" ? "alert" : "info";
  return h("div", { className: "ui-box", "data-tone": t, role: "status" },
    h(Icon, { name: icon }), h("b", { className: "ui-box-title" }, title),
    text || link ? h("p", null, text, link ? h(Fragment, null, " ", h("a", { href: link.href }, link.label)) : null) : null);
}

export function Empty({ title, text, command, action, small }) {
  if (small) return h("div", { className: "ui-empty", "data-size": "sm" }, title || "empty");
  return h("div", { className: "ui-empty" }, h("b", { className: "ui-empty-title" }, title),
    text ? h("span", null, text) : null, command ? h("code", null, command) : null, action ? h(Button, action) : null);
}

export function Skeleton({ shape = "card", lines = 3 }) {
  return h("div", { className: "ui-skel-group", "data-shape": shape, role: "status", "aria-label": "Loading" },
    h("span", { className: "ui-skel", "data-size": "title" }), Array.from({ length: lines }, (_, i) => h("span", { key: i, className: "ui-skel" })));
}

function Fact({ fact }) {
  if (fact.error) return h("span", { className: "ui-fact-err" }, h(Icon, { name: "alert" }), fact.error);
  return h(Fragment, null,
    fact.tone ? h("span", { className: "ui-dot", "data-tone": fact.tone }) : null,
    fact.num ? h(Num, fact.num) : null,
    fact.text ? " " + fact.text : null,
    fact.branch ? h(Fragment, null, " ", h("span", { className: "ui-branch" }, h("b", null, fact.branch))) : null,
    fact.pill ? h(Fragment, null, " ", h(Pill, fact.pill)) : null);
}

export function ProductCard({ name, href, kind, variant, focus, marker, waiting, problem, facts = [], foot, openHref }) {
  return h("article", { className: "ui-card", "data-focus": focus ? "" : undefined, "data-state": problem ? "failed" : undefined, "data-variant": variant || undefined },
    h("div", { className: "ui-card-head" },
      h("div", { className: "ui-card-title" }, h("a", { href }, name), kind ? h("span", { className: "ui-card-kind" }, kind) : null),
      focus ? h(Star, { chip: true, text: "focus" }) : marker ? h(Pill, marker) : waiting ? h(Count, waiting) : null),
    problem ? h(ErrorBox, problem) : null,
    facts.length ? h("dl", { className: "ui-kv" }, facts.map((f) => h(Fragment, { key: f.label }, h("dt", null, f.label), h("dd", null, h(Fact, { fact: f }))))) : null,
    h("div", { className: "ui-card-foot" }, h("span", null, foot), h("a", { href: openHref || href }, "Open", h("span", { className: "ui-sr" }, " " + name))));
}

export function ProductRow({ name, href, kind, focus, facts = [] }) {
  return h("tr", null,
    h("td", null, h("a", { className: "ui-item", href }, name), kind ? h("span", { className: "ui-item-sub" }, kind) : null),
    facts.map((f) => h("td", { key: f.label }, h("span", { className: "ui-cell" }, h(Fact, { fact: f })))),
    h("td", null, focus ? h(Star, {}) : null));
}

// The products view: the app keeps the view in state (and in ?view=); the server sends the items in order.
export function Products({ view = "cards", onView, toolbar, columns = [], items = [], empty, problem, loading }) {
  let body;
  if (loading) body = h("div", { className: "ui-cards" }, [0, 1, 2].map((i) => h(Skeleton, { key: i })));
  else if (problem) body = h(ErrorBox, problem);
  else if (!items.length) body = empty ? h(Empty, empty) : null;
  else if (view === "list") body = h("div", { className: "ui-list" }, h("table", null,
    h("thead", null, h("tr", null, h("th", { scope: "col" }, "Product"), columns.map((c) => h("th", { scope: "col", key: c }, c)), h("th", { scope: "col" }, h("span", { className: "ui-sr" }, "Focus")))),
    h("tbody", null, items.map((p) => h(ProductRow, { key: p.name, ...p })))));
  else body = h("div", { className: "ui-cards" }, items.map((p) => h(ProductCard, { key: p.name, ...p })));
  return h("div", { className: "ui-products" }, toolbar ? h(Toolbar, { ...toolbar, view, onView }) : null, body);
}

export function PrItem(pr) {
  const { repo, number, href, repoHref, author, initials, age, draft, title, verb, branch, base = "main", files, added, removed, conflict, review, ci, open = "Open on GitHub", compact, problem } = pr;
  if (problem) return h("div", { className: "ui-pr" }, h(ErrorBox, problem));
  return h("div", { className: "ui-pr", "data-compact": compact ? "" : undefined },
    h("div", { className: "ui-pr-top" },
      compact ? h(Fragment, null, h("span", { className: "ui-pr-verb" }, verb), " ") : null,
      h("a", { className: "ui-repo", href: href || repoHref }, repo, " ", h("b", null, "#" + number)),
      draft ? h("span", { className: "ui-pill", "data-variant": "tag" }, "draft") : null,
      !compact && initials ? h("span", { className: "ui-avatar", "aria-hidden": true }, initials) : null,
      !compact && author ? h("span", null, author) : null,
      age ? h("span", null, "· " + age) : null),
    h("a", { className: "ui-pr-title", href }, title),
    compact ? null : h("div", { className: "ui-pr-meta" },
      branch ? h("span", { className: "ui-branch" }, h("b", null, branch), " → " + base) : null,
      files ? h("span", null, h(Num, files), " files") : null,
      added || removed ? h("span", null, h("span", { className: "ui-add" }, "+" + (added || "0")), " ", h("span", { className: "ui-del" }, "−" + (removed || "0"))) : null,
      conflict ? h("span", { className: "ui-status", "data-tone": "warn" }, h("span", { className: "ui-dot", "data-tone": "warn" }), conflict) : null),
    h("div", { className: "ui-pr-side" },
      h("span", { className: "ui-pr-pills" }, review ? h(Pill, review) : null, ci ? h(Pill, ci) : null),
      compact ? null : h("a", { className: "ui-btn", "data-size": "sm", href }, open)));
}

export function PrList({ items = [], empty, loading }) {
  if (loading) return h(Skeleton, { shape: "rows", lines: 6 });
  if (!items.length) return empty ? h(Empty, empty) : null;
  return h("div", { className: "ui-prs" }, items.map((p, i) => h(PrItem, { key: p.repo + "#" + (p.number || i), ...p })));
}

const pct = (f) => (f * 100).toFixed(2) + "%";

export function Milestones({ label, total, track = [], items = [], empty }) {
  return h("div", { className: "ui-miles" },
    h("span", { className: "ui-label" }, label, total ? h(Fragment, null, " · ", h("span", { className: "ui-num" }, total)) : null),
    !items.length ? (empty ? h(Empty, empty) : null) : h(Fragment, null,
      h("div", { className: "ui-track", "aria-hidden": true }, track.map((m, i) => m.kind === "span"
        ? h("span", { key: i, className: "ui-track-span", style: { left: pct(m.at), width: pct(m.width) } })
        : h("span", { key: i, className: "ui-track-mark", "data-kind": m.kind || "point", style: { left: pct(m.at) } }))),
      h("ol", { className: "ui-milelist" }, items.map((m) => h("li", { className: "ui-mile", key: m.name },
        h("b", null, m.name, m.focus ? h(Star, {}) : null), h("span", null, m.when, m.days ? " · " + m.days : ""))))));
}

// Section fails on its own: an error thrown while drawing its children shows its error box, not a blank page.
class Boundary extends Component {
  constructor(props) { super(props); this.state = { failed: null }; }
  static getDerivedStateFromError(error) { return { failed: error }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return h(ErrorBox, { title: this.props.failTitle || "Can’t draw this section.", cause: String(this.state.failed.message || this.state.failed) });
  }
}

export function Section({ id, title, count, why, problem, empty, loading, more, children, failTitle }) {
  return h("section", { className: "ui-section", id, "aria-labelledby": id ? id + "-title" : undefined, "aria-busy": loading ? "true" : undefined },
    h("div", { className: "ui-section-head" },
      h("h2", { className: "ui-section-title", id: id ? id + "-title" : undefined }, title, count ? h(Fragment, null, " ", h(Count, count)) : null),
      why ? h("span", { className: "ui-why" }, why) : null),
    loading ? h(Skeleton, { shape: "rows", lines: 3 }) : h(Fragment, null,
      problem ? h(ErrorBox, problem) : null,
      children ? h(Boundary, { failTitle }, children) : empty && !problem ? h(Empty, empty) : null,
      more ? h("a", { className: "ui-section-more", href: more.href }, more.label) : null));
}

function Cell({ cell }) {
  return h(Fragment, null,
    cell.href ? h("a", { className: "ui-item", href: cell.href }, cell.text) : cell.id ? h("button", { className: "ui-id", type: "button", "data-ui-copy": cell.id, title: "Copy " + cell.id, onClick: () => navigator.clipboard && navigator.clipboard.writeText(cell.id) }, cell.id) : cell.text,
    cell.sub ? h("span", { className: "ui-item-sub" }, cell.sub) : null,
    cell.status ? h(Status, cell.status) : null, cell.pill ? h(Pill, cell.pill) : null, cell.star ? h(Star, cell.star) : null);
}

export function Table({ label, columns = [], rows = [], empty, loading, small }) {
  return h("div", { className: "ui-list", "data-size": small ? "sm" : undefined, role: label ? "region" : undefined, "aria-label": label, tabIndex: label ? 0 : undefined },
    loading ? h(Skeleton, { shape: "rows", lines: 4 }) : h(Fragment, null,
      h("table", null,
        h("thead", null, h("tr", null, columns.map((c) => h("th", { key: c.label, scope: "col", "data-num": c.num ? "" : undefined }, c.hidden ? h("span", { className: "ui-sr" }, c.label) : c.label)))),
        h("tbody", null, rows.map((r, i) => h("tr", { key: i }, r.error
          ? h("td", { colSpan: columns.length, "data-error": "" }, h("span", { className: "ui-fact-err" }, h(Icon, { name: "alert" }), r.error))
          : r.cells.map((c, j) => h("td", { key: j, "data-num": c.num ? "" : undefined }, h(Cell, { cell: c }))))))),
      !rows.length && empty ? h(Empty, empty) : null));
}

export function Ticket({ title, href, summary, tags = [], turn, age, id, focus }) {
  return h("article", { className: "ui-ticket", "data-focus": focus ? "" : undefined },
    h("div", { className: "ui-ticket-head" }, href ? h("a", { className: "ui-ticket-title", href }, title) : h("b", { className: "ui-ticket-title" }, title), focus ? h(Star, {}) : null),
    summary ? h("span", { className: "ui-ticket-summary" }, summary) : null,
    tags.length ? h("div", { className: "ui-ticket-tags" }, tags.map((t) => h(Pill, { key: t.label, variant: "tag", ...t }))) : null,
    h("div", { className: "ui-ticket-foot" },
      h("span", null, turn ? h(Fragment, null, "turn ", h("b", null, turn)) : null, age ? h(Fragment, null, " · ", h("span", { className: "ui-num" }, age)) : null),
      id ? h("button", { className: "ui-id", type: "button", title: "Copy " + id, onClick: () => navigator.clipboard && navigator.clipboard.writeText(id) }, id) : null));
}

export function Field({ id, name, label, type = "text", value, defaultValue, onChange, placeholder, hint, error, secret, saved, savedAction }) {
  const [shown, setShown] = useState(false);
  const described = error ? id + "-err" : hint ? id + "-hint" : undefined;
  const input = { id, name: name || id, placeholder, "aria-invalid": error ? "true" : undefined, "aria-describedby": described };
  let control;
  if (saved) control = h("div", { className: "ui-saved" }, h(Status, { tone: "good", label: saved }), savedAction ? h(Button, savedAction) : null);
  else if (secret) control = h("div", { className: "ui-input", "data-invalid": error ? "" : undefined },
    h("input", { ...input, type: shown ? "text" : "password", "data-secret": "", autoComplete: "off", spellCheck: false, autoCapitalize: "off", onChange }),
    h("button", { className: "ui-btn", "data-variant": "quiet", "data-size": "sm", type: "button", "aria-controls": id, "aria-pressed": String(shown), onClick: () => setShown(!shown) }, shown ? "Hide" : "Show"));
  else control = h("div", { className: "ui-input", "data-invalid": error ? "" : undefined }, h("input", { ...input, type, value, defaultValue, onChange }));
  return h("div", { className: "ui-field" }, h("label", { htmlFor: id }, label), control,
    error ? h("span", { className: "ui-err", id: id + "-err" }, error) : hint ? h("span", { className: "ui-hint", id: id + "-hint" }, hint) : null);
}

export function ViewToggle({ view = "cards", onView }) {
  const btn = (v, icon, label) => h("button", { type: "button", "data-view": v, "aria-pressed": String(view === v), onClick: () => onView && onView(v) }, h(Icon, { name: icon }), label);
  return h("div", { className: "ui-seg", role: "group", "aria-label": "View" }, btn("cards", "cards", "Cards"), btn("list", "list", "List"));
}

export function Toolbar({ search, filters = [], clear, count, view, onView, primary, onSubmit }) {
  return h("form", { className: "ui-toolbar", role: "search", onSubmit: (e) => { e.preventDefault(); onSubmit && onSubmit(new FormData(e.currentTarget)); } },
    search ? h("label", { className: "ui-search" }, h(Icon, { name: "search" }), h("input", { type: "search", name: search.name || "q", defaultValue: search.value, placeholder: search.placeholder, "aria-label": search.label || search.placeholder, onChange: search.onChange })) : null,
    filters.map((f) => h("select", { key: f.name, className: "ui-select", name: f.name, "aria-label": f.label, "data-active": f.active ? "" : undefined, defaultValue: (f.options.find((o) => o.selected) || {}).value, onChange: f.onChange },
      f.options.map((o) => h("option", { key: o.value, value: o.value }, o.label)))),
    clear ? h(Button, { variant: "quiet", size: "sm", label: clear.label || "Clear", href: clear.href, onClick: clear.onClick }) : null,
    h("span", { className: "ui-grow" }),
    count ? h("span", { className: "ui-toolbar-count" }, count) : null,
    onView ? h(ViewToggle, { view, onView }) : null,
    primary ? h(Button, primary) : null);
}

export function Tabs({ label, items = [], onSelect }) {
  return h("div", { className: "ui-tabs", role: "tablist", "aria-label": label },
    items.map((t) => t.href
      ? h("a", { key: t.label, className: "ui-tab", role: "tab", href: t.href, "aria-selected": String(!!t.selected), "aria-current": t.selected ? "page" : undefined, tabIndex: t.selected ? undefined : -1 }, t.label, t.count ? h(Fragment, null, " ", h(Count, t.count)) : null)
      : h("button", { key: t.label, className: "ui-tab", role: "tab", type: "button", "aria-controls": t.panel, "aria-selected": String(!!t.selected), tabIndex: t.selected ? undefined : -1, onClick: () => onSelect && onSelect(t) }, t.label, t.count ? h(Fragment, null, " ", h(Count, t.count)) : null)));
}

export function Crumb({ items = [] }) {
  return h("nav", { "aria-label": "Breadcrumb" }, h("ol", { className: "ui-crumb" }, items.map((l, i) =>
    h("li", { key: i }, l.current || i === items.length - 1 ? h("span", { "aria-current": "page" }, l.label) : h("a", { href: l.href }, l.label)))));
}

// Dialog and Drawer use the native <dialog>: it traps focus and closes on Escape. `open` shows it as a modal.
function useModal(open, onClose) {
  return (el) => {
    if (!el) return;
    if (open && !el.open && el.showModal) el.showModal();
    if (!open && el.open) el.close();
    el.onclose = onClose || null;
  };
}

export function Dialog({ id, title, text, cancel = "Cancel", confirm, open, onClose, onConfirm, children }) {
  return h("dialog", { className: "ui-dialog", id, "aria-labelledby": id + "-title", ref: useModal(open, onClose) },
    h("form", { method: "dialog", onSubmit: (e) => { if (e.nativeEvent.submitter && e.nativeEvent.submitter.value === "confirm" && onConfirm) onConfirm(); } },
      h("h2", { className: "ui-dialog-title", id: id + "-title" }, title), text ? h("p", { className: "ui-dialog-text" }, text) : null, children,
      h("div", { className: "ui-dialog-acts" }, h("button", { className: "ui-btn", type: "submit", value: "cancel" }, cancel), h(Button, { type: "submit", value: "confirm", ...confirm }))));
}

// words is a button's text without its shortcut (<kbd>), as kit.js reads it.
function words(b) {
  const t = b.textContent.trim(), k = b.querySelector("kbd");
  return k && k.textContent && t.endsWith(k.textContent) ? t.slice(0, -k.textContent.length).trim() : t;
}

// ConfirmForm asks question in the kit's Dialog before it is sent as it is, as data-ui-confirm does; onSubmit, when given, gets the confirmed data.
export function ConfirmForm({ id, question, label, confirmName, onSubmit, children, ...rest }) {
  const form = useRef(null);
  const confirmed = useRef(false);
  const [asking, setAsking] = useState(null);
  const [sending, setSending] = useState(null);
  const [typed, setTyped] = useState("");
  useEffect(() => {
    const first = asking && document.getElementById(id).querySelector(confirmName ? "input:not([type])" : "button[value='cancel']");
    if (first) first.focus();
  }, [asking, id, confirmName]);
  useEffect(() => {
    if (!sending) return;
    confirmed.current = true;
    try {
      if (sending.submitter) form.current.requestSubmit(sending.submitter);
      else form.current.requestSubmit();
    } finally {
      confirmed.current = false;
      setSending(null);
    }
  }, [sending]);
  const submit = (e) => {
    const submitter = e.nativeEvent.submitter || null;
    if (!confirmed.current) {
      e.preventDefault();
      setTyped("");
      setAsking({ submitter });
      return;
    }
    if (!onSubmit) return;
    e.preventDefault();
    onSubmit(new FormData(e.currentTarget, submitter));
  };
  const pressed = asking && asking.submitter;
  const named = !confirmName || typed.trim() === confirmName;
  const confirm = { label: label || (pressed && words(pressed)) || "Confirm", variant: pressed && pressed.getAttribute("data-variant") === "danger" ? "danger" : "primary", disabled: !named };
  const enter = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (named) e.currentTarget.form.querySelector("button[value='confirm']").click();
  };
  return h(Fragment, null,
    h("form", { ...rest, ref: form, onSubmit: submit }, children),
    h(Dialog, { id, title: question, confirm, open: !!asking, onClose: () => setAsking(null), onConfirm: () => named && setSending({ submitter: pressed }) },
      confirmName ? h("div", { className: "ui-field" }, h("label", { htmlFor: id + "-name" }, "Type ", h("code", null, confirmName), " to go ahead"),
        h("div", { className: "ui-input" }, h("input", { id: id + "-name", value: typed, onChange: (e) => setTyped(e.target.value), onKeyDown: enter, autoComplete: "off", spellCheck: false, autoCapitalize: "off" }))) : null));
}

// The action types every change belongs to; resolveConfirm says how a change asks: app, this app's value for its type, else def ("yes-no", or "name" for a change to the system itself).
export const actionTypes = ["create", "edit", "move", "focus", "archive", "close", "delete", "settings", "connect", "run"];
const isStyle = (s) => s === "name" || s === "yes-no" || s === "never";
export function resolveConfirm(app, def = "yes-no") {
  if (isStyle(app)) return { style: app, source: "this app" };
  return { style: isStyle(def) ? def : "yes-no", source: "default" };
}

const styleWords = { name: "Type the name", "yes-no": "Ask y/N", never: "Don’t ask" };
// systemNote follows the words of a system type whose changes to the system still ask the name, as kit.SystemNote.
const systemNote = " · name for changes to the system";

// ConfirmSettings is the form for how each action type asks in this app (system: the types with a change to the system itself); it posts confirm.<type>, a style or default, or gives onSubmit the FormData.
export function ConfirmSettings({ action, types = actionTypes, app = {}, system = [], hidden = [], save, onSubmit }) {
  const submit = onSubmit ? (e) => { e.preventDefault(); onSubmit(new FormData(e.currentTarget)); } : undefined;
  const choices = [...Object.entries(styleWords), ["default", "Use the default"]];
  return h("form", { className: "ui-confirm-settings", method: "post", action, onSubmit: submit },
    types.map((t) => {
      const now = resolveConfirm(app[t]);
      const checked = isStyle(app[t]) ? app[t] : "default";
      return h("fieldset", { key: t + ":" + checked, className: "ui-choice" }, h("legend", null, t), // a new app value draws its radios again
        h("span", { className: "ui-choice-now" }, styleWords[now.style], system.includes(t) && (now.source === "default" || now.style === "never") ? systemNote : "", " ", h(Pill, { variant: "tag", label: now.source })),
        h("span", { className: "ui-choice-opts" }, choices.map(([value, text]) =>
          h("label", { key: value }, h("input", { type: "radio", name: "confirm." + t, value, defaultChecked: checked === value }), text))));
    }),
    hidden.map((x) => h("input", { key: x.name, type: "hidden", name: x.name, value: x.value })),
    h("div", { className: "ui-dialog-acts" }, h(Button, { label: "Save", variant: "primary", type: "submit", ...save })));
}

// Locations says where the app keeps its files: each path shows home as ~ and copies whole on click.
export function Locations({ home, items = [] }) {
  const root = home ? home.replace(/\/$/, "") : "";
  const short = (p) => (root && (p === root || p.startsWith(root + "/")) ? "~" + p.slice(root.length) : p);
  return h("div", { className: "ui-locations" }, h("h3", { className: "ui-locations-title" }, "Where things are kept"),
    h("dl", null, items.map((l) => h("div", { key: l.label }, h("dt", null, l.label),
      h("dd", null, h("button", { className: "ui-id", type: "button", "data-ui-copy": l.path, title: "Copy " + l.path, onClick: () => navigator.clipboard && navigator.clipboard.writeText(l.path) }, short(l.path)),
        l.note ? h("span", { className: "ui-hint" }, l.note) : null)))));
}

// The words of each license state, as the "ui/license" partial draws them.
const licenseWords = {
  free: { title: "Enterprise features are locked", line: "Every free feature works. Enterprise features are locked until a license opens them; what they made stays readable." },
  trial: { title: "Trial: every enterprise feature is open", line: "Until the trial ends you can use everything, and each enterprise feature is marked as enterprise. After that, free features keep working and enterprise ones lock again." },
  licensed: { title: "Licensed", line: "The active license names the enterprise features it opens. When it ends, they lock again; what they made stays readable." },
};
const badgeWords = { free: "Free", trial: "Trial", licensed: "Licensed" };
const placeWords = { org: "org", app: "this app" };
const refusedWords = { signature: "its signature does not match what it holds", untrusted_key: "it is signed by a key this build does not trust", other_build: "it is signed with the key of the other build", unreadable: "it cannot be read or is not a license", wrong_place: "it is kept in the place of another kind of license", id_mismatch: "its id differs from the id it was signed with", retired_kind: "it is of a kind of license this app no longer reads" };
const fromWords = { license: "license", trial: "trial" };
const byWords = { license: "needs a license or trial", switch: "switched off in config", default: "starts off" };
const Tier = ({ enterprise }) => (enterprise ? h("span", { className: "ui-license-tier", "data-tier": "enterprise" }, "Enterprise") : h("span", { className: "ui-license-tier" }, "Free"));
const dot = (t, word, warn) => h("span", { className: "ui-status", "data-tone": warn ? "warn" : undefined }, h("span", { className: "ui-dot", "data-tone": t }), word);

function featureWhy(f) {
  if (f.on && f.missing && f.missing.length) return h("span", { className: "ui-license-broken" }, "On, but not working:", f.missing.map((v, i) => h(Fragment, { key: v.name }, i ? ";" : "", " ", h("code", { title: v.purpose }, v.name), " is not set")));
  if (f.on) return f.startsOff ? "switched on in config" : "on by default";
  if (f.by === "env") return f.variable ? h(Fragment, null, "switched off on this machine by ", h("code", null, f.variable)) : "switched off on this machine";
  return byWords[f.by] || f.by;
}

// problemOf is the words of a failed answer: its first problem's detail, else the status the server answered.
const problemOf = (res, answer) => {
  const p = answer && answer.errors && answer.errors[0];
  return (p && (p.detail || p.message)) || "The server answered " + res.status + (res.statusText ? " " + res.statusText : "");
};

// postGated posts (or sends with method, such as the config file's PUT) to a route behind serve's confirm gate (mankit's feature switches, license add and config door) and reads the answer: a 428 Question ({ question }),
// a problem's detail with its status and the answer's errors ({ problem, status, errors }, such as refused feature_locked) or the answer that went through ({ data }); confirm is the Question's id, sent with the yes, and body, when given, goes as JSON.
async function postGated(url, confirm, body, method = "POST", remember = false) {
  let res;
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  try {
    res = await fetch(confirm ? url + (url.includes("?") ? "&" : "?") + "confirm=" + encodeURIComponent(confirm) + (remember ? "&remember=yes" : "") : url, { method, credentials: "same-origin", headers, body });
  } catch (err) {
    return { problem: "The page could not reach the server (" + err.message + ")" };
  }
  const answer = await res.json().catch(() => null);
  if (res.status === 428 && answer && answer.kind === "Question" && answer.data && answer.data.id) return { question: answer.data };
  if (!res.ok) return { problem: problemOf(res, answer), status: res.status, errors: (answer && answer.errors) || [] };
  return { data: answer && answer.data };
}

// readCommands reads GET /api/commands's data (mankit/v4 commands), as kit.js does: the app's command and its commands, each saying whether this machine made it CLI only (ADR-S04),
// or none when it fails, as on an older server with no such route, so nothing is disabled.
const noCommands = { command: "", commands: [] };
async function readCommands() {
  try {
    const res = await fetch("/api/commands", { credentials: "same-origin", headers: { Accept: "application/json" } });
    const answer = res.ok ? await res.json() : null;
    const data = answer && answer.kind === "CommandList" && answer.data;
    return data && Array.isArray(data.commands) ? { command: data.command || "", commands: data.commands } : noCommands;
  } catch {
    return noCommands;
  }
}

// useCliOnly is what a part disables as CLI only: from commands (GET /api/commands's data) as given by the section it sits in, or by the app, else read when need says the part has such an action.
// A command is CLI only when its entry says cliOnly; one not listed is not. data is the answer, to hand to the part's own parts; commands are the CLI-only names;
// refuse(cmd) adds a command a click was refused for (403 cli_only), as the list was read before the machine made it CLI only.
function useCliOnly(commands, need) {
  const [read, setRead] = useState(noCommands);
  const [later, setLater] = useState([]);
  useEffect(() => {
    if (!commands && need) readCommands().then(setRead);
  }, [need]);
  const data = commands || read;
  const names = data.commands.filter((c) => c && c.cliOnly).map((c) => c.name);
  return { data, command: data.command, commands: [...names, ...later], refuse: (cmd) => setLater((l) => (l.includes(cmd) ? l : [...l, cmd])) };
}

// cliOnlyRefused says whether got, a problem from useGate, is a refusal as CLI only.
const cliOnlyRefused = (got) => got.status === 403 && got.errors[0] && got.errors[0].reason === "cli_only";

// CliOnly is the line after an action this machine made CLI only, as kit.js draws it: the variable that makes it so, as the answer gives it (cli, useCliOnly's), and run the command, with the app's command before it, in a terminal.
// id describes the actions it covers.
const CliOnly = ({ id, cli, cmd }) => {
  const entry = cli.data.commands.find((c) => c && c.name === cmd);
  const variable = entry && entry.variable;
  return h("p", { className: "ui-cli-only", id }, "CLI only on this machine", variable ? [", as ", h("code", { key: "v" }, variable), " says"] : null, ": run " + (cli.command ? "" : "the app's "),
    h("code", null, cli.command ? cli.command + " " + cmd : cmd), " in a terminal");
};

// useGate is a part's posts through serve's gate (postGated), as kit.js's post does: send(req) posts req.url with req.body and ignores presses while a post is out (busy is req.key);
// a Question asks in the kit's Dialog (req.label on the yes, req.name to type for type_name) and posts again with confirm=<its id>; one that names its action and is no change to the system itself
// offers Remember my answer, which adds remember=yes, so the gate stops asking for that type; a problem is req.refused's to draw when it says so, else its detail is kept to show; req.done gets what went through, and req.cancelled a Question closed without its yes, or a press while a post is out.
// A refusal as CLI only (403 cli_only) calls req.cliOnly first, so the part marks the action CLI only from then on.
function useGate(id) {
  const out = useRef(false);
  const [busy, setBusy] = useState(null);
  const [asking, setAsking] = useState(null);
  const [problem, setProblem] = useState("");
  const [typed, setTyped] = useState("");
  const [remembered, setRemembered] = useState(false);
  const yes = useRef(false);
  const send = async (req, confirm, remember) => {
    if (out.current) return req.cancelled && req.cancelled();
    out.current = true;
    setBusy(req.key);
    setProblem("");
    const got = await postGated(req.url, confirm, req.body, req.method, remember);
    out.current = false;
    setBusy(null);
    if (got.question) {
      yes.current = false;
      setTyped("");
      setRemembered(false);
      return setAsking({ req, q: got.question });
    }
    if (got.problem) {
      if (req.cliOnly && cliOnlyRefused(got)) req.cliOnly();
      return req.refused && req.refused(got) ? undefined : setProblem(got.problem);
    }
    req.done(got.data);
  };
  const name = asking && asking.q.style === "type_name" ? asking.req.name : "";
  const named = !name || typed.trim() === name;
  const offer = asking && !!asking.q.action && !asking.q.system;
  const dialog = asking ? h(Dialog, { id, title: asking.q.detail, open: true, confirm: { label: asking.req.label, variant: "primary", disabled: !named },
    // A form's yes closes the dialog too, so only a close without it is a no.
    onClose: () => { if (!yes.current && asking.req.cancelled) asking.req.cancelled(); setAsking(null); },
    onConfirm: () => { if (!named) return; yes.current = true; send(asking.req, asking.q.id, offer && remembered); } },
    name ? h("div", { className: "ui-field" }, h("label", { htmlFor: id + "-name" }, "Type ", h("code", null, name), " to go ahead"),
      h("div", { className: "ui-input" }, h("input", { id: id + "-name", value: typed, onChange: (e) => setTyped(e.target.value), autoComplete: "off", spellCheck: false, autoCapitalize: "off" }))) : null,
    offer ? h("label", { className: "ui-check" }, h("input", { type: "checkbox", checked: remembered, onChange: (e) => setRemembered(e.target.checked) }), h("span", null, "Remember my answer")) : null) : null;
  return { send, busy, problem, setProblem, dialog };
}

const said = (problem) => (problem ? h("div", { className: "ui-box", "data-tone": "bad", role: "alert" }, problem) : null);

// FeatureSwitch is a feature row's on/off switch, drawn from license show's row; a row a license locks (by: license, as the State column says) has a locked switch that says why and can still take focus,
// and a row this machine holds off (by: env) a greyed one that names its variable, as the row gives it, and posts nothing.
// cliOnly is the id of the CLI-only line that describes it, when its command is CLI only.
function FeatureSwitch({ feature: f, busy, cliOnly, onPress }) {
  const name = f.title || f.id;
  if (cliOnly) {
    return h("button", { className: "ui-license-switch", type: "button", role: "switch", "aria-checked": String(f.on), "aria-disabled": "true", title: "CLI only on this machine", "aria-describedby": cliOnly, onClick: () => {} }, h("span", { className: "ui-sr" }, name));
  }
  if (f.by === "env") {
    return h("button", { className: "ui-license-switch", type: "button", role: "switch", "aria-checked": String(f.on), "aria-disabled": "true", title: "Off on this machine" + (f.variable ? ": " + f.variable : ""), onClick: () => {} }, h("span", { className: "ui-sr" }, name));
  }
  if (f.by === "license") {
    return h("button", { className: "ui-license-switch", type: "button", role: "switch", "aria-checked": String(f.on), "aria-disabled": "true", title: "Locked: " + featureWhy(f), onClick: () => {} }, h(Icon, { name: "lock" }), h("span", { className: "ui-sr" }, name));
  }
  return h("button", { className: "ui-license-switch", type: "button", role: "switch", "aria-checked": String(f.on), "aria-busy": busy ? "true" : undefined, onClick: onPress }, h("span", { className: "ui-sr" }, name));
}

// LicenseFeatures is the features table of license show: its features and counts as given, and with switches an on/off switch per row.
// A switch posts to mankit's POST /api/features/<id>/enable or /disable; serve's Question (428) asks in the kit's Dialog and the post goes again with confirm=<its id>;
// a problem's detail shows in the table; a switch that went through calls switches.onSwitched with the feature list, else reloads the page. While a post is out, its switch is aria-busy and presses are ignored.
// A switch whose command (feature enable or disable) GET /api/commands says is CLI only is disabled, and a line under the table says to run it in a terminal with the app's command; commands, when given, is that answer's data.
export function LicenseFeatures({ features = [], counts = {}, switches, commands }) {
  const uid = useId();
  const gate = useGate(uid + "switch");
  const cli = useCliOnly(commands, !!switches);
  const cmdOf = (f) => "feature " + (f.on ? "disable" : "enable");
  const switchable = (f) => switches && f.by !== "license" && f.by !== "env";
  const refused = [...new Set(features.filter(switchable).map(cmdOf))].filter((c) => cli.commands.includes(c));
  const lineId = (c) => uid + c.replace(" ", "-");
  const press = (f) => gate.send({ key: f.id, cliOnly: () => cli.refuse(cmdOf(f)), url: "/api/features/" + f.id + "/" + (f.on ? "disable" : "enable"), label: "Switch " + (f.on ? "off" : "on"), name: f.id,
    done: (list) => (switches && switches.onSwitched ? switches.onSwitched(list) : window.location.reload()) });
  return h("div", { className: "ui-list ui-license-features", role: "region", "aria-label": "Features", tabIndex: 0 },
    h("div", { className: "ui-license-head" }, h("h3", null, "Features"),
      h("span", null, `${counts.free ?? 0} free`), h("span", null, `${counts.enterprise ?? 0} enterprise`), h("span", null, `${counts.on ?? 0} on`), h("span", null, `${counts.locked ?? 0} locked`)),
    h("table", null,
      h("thead", null, h("tr", null, ["Feature", "Tier", "State", "Why", "Unlocked by", ...(switches ? ["Switch"] : [])].map((c) => h("th", { key: c, scope: "col" }, c)))),
      h("tbody", null, features.map((f) => {
        const ent = f.tier === "enterprise";
        return h("tr", { key: f.id },
          h("td", null, h("code", { className: "ui-license-id", title: f.title || undefined }, f.id), f.covers ? h("span", { className: "ui-item-sub" }, f.covers) : null),
          h("td", null, h(Tier, { enterprise: ent })),
          h("td", null, f.on ? dot(f.missing && f.missing.length ? "warn" : "good", "On") : f.by === "license" ? dot("warn", "Locked", true) : dot("none", "Off")),
          h("td", null, featureWhy(f)),
          h("td", null, ent ? fromWords[f.from] || "none" : "free, no license needed", ent && f.until ? h(Fragment, null, " · until ", h("code", null, f.until)) : null),
          switches ? h("td", null, h(FeatureSwitch, { feature: f, busy: gate.busy === f.id, cliOnly: switchable(f) && refused.includes(cmdOf(f)) ? lineId(cmdOf(f)) : "", onPress: () => press(f) })) : null);
      }))),
    refused.map((c) => h(CliOnly, { key: c, id: lineId(c), cli, cmd: c })),
    h("p", { className: "ui-license-note" }, "Locked means the feature is enterprise and no valid license or trial names it. What it already made stays readable. Free features never need a license."),
    said(gate.problem),
    gate.dialog);
}

// LicenseAdd is the add-license part, as "ui/license-add" draws it: a button that opens a form to pick a license file or paste it, kept for this app or for every app it names.
// It posts the file as the body to mankit's POST /api/licenses (?org=true for every app it names) the way a switch posts: serve's Question asks in the kit's Dialog, a refusal's detail shows in the form,
// and a license that was taken calls onAdded with license show's answer, else reloads the page. When GET /api/commands says license add is CLI only (commands, when given, is that answer's data), its button is disabled and a line says to run it in a terminal.
export function LicenseAdd({ id = "license-add", label = "Add a license", variant, open, onAdded, commands }) {
  const gate = useGate(id + "-ask");
  const cli = useCliOnly(commands, true);
  const refused = cli.commands.includes("license add");
  const file = useRef(null);
  const pasted = useRef(null);
  const org = useRef(null);
  const [both, setBoth] = useState(false);
  const mixed = () => setBoth(!!(file.current.files && file.current.files[0] && pasted.current.value.trim()));
  const submit = async (e) => {
    e.preventDefault();
    if (gate.busy || refused) return;
    const picked = file.current.files && file.current.files[0];
    let text;
    try {
      text = picked ? await picked.text() : pasted.current.value;
    } catch (err) {
      return gate.setProblem("The file could not be read (" + err.message + ")");
    }
    if (!text.trim()) return gate.setProblem("Pick a license file or paste it first.");
    gate.send({ key: "add", cliOnly: () => cli.refuse("license add"), url: "/api/licenses" + (org.current.checked ? "?org=true" : ""), body: text, label: "Add the license", name: "license",
      done: (show) => (onAdded ? onAdded(show) : window.location.reload()) });
  };
  return h("details", { className: "ui-license-add", open },
    h("summary", { className: "ui-btn", "data-variant": variant || undefined }, label),
    h("form", { className: "ui-license-add-form", method: "dialog", "aria-label": "Add a license", "aria-busy": gate.busy ? "true" : undefined, onSubmit: submit },
      h("noscript", null, h("p", { className: "ui-license-add-hint" }, "Adding a license needs JavaScript.")),
      h("div", { className: "ui-field" }, h("label", { htmlFor: id + "-file" }, "License file"), h("input", { id: id + "-file", type: "file", accept: ".license,.json,application/json", ref: file, onChange: mixed })),
      h("div", { className: "ui-field" }, h("label", { htmlFor: id + "-text" }, "Or paste it"), h("textarea", { className: "ui-license-add-text", id: id + "-text", rows: 4, spellCheck: false, autoComplete: "off", ref: pasted, onInput: mixed })),
      h("p", { className: "ui-license-add-hint", hidden: !both }, "The picked file is used; the pasted text is ignored."),
      h("fieldset", { className: "ui-license-add-place" }, h("legend", null, "Keep it"),
        h("label", { className: "ui-check" }, h("input", { type: "radio", name: id + "-place", value: "app", defaultChecked: true }), h("span", null, "for this app")),
        h("label", { className: "ui-check" }, h("input", { type: "radio", name: id + "-place", value: "org", ref: org }), h("span", null, "for every app it names"))),
      h("div", { className: "ui-license-acts" }, h("button", { className: "ui-btn", type: "submit", "data-variant": "primary", "aria-busy": gate.busy ? "true" : undefined, disabled: refused || undefined, "aria-describedby": refused ? id + "-cli" : undefined }, "Add the license")),
      refused ? h(CliOnly, { id: id + "-cli", cli, cmd: "license add" }) : null,
      said(gate.problem)),
    gate.dialog);
}

// License is the License and features section of a Settings page: the app's license show (show) and license list (list) as given, the build's version, the add-license part's props (add) and the app's buttons.
// It reads GET /api/commands once for its parts, unless commands gives that answer's data.
export function License({ show = {}, list = {}, version, switches, add, actions = [], commands }) {
  const cli = useCliOnly(commands, !!(add || switches));
  const { state, endedOn, sentence, warn, build = {}, license, features = [], counts } = show;
  const { licenses = [], refused = [] } = list;
  const w = licenseWords[state] || { title: state, line: "" };
  const fact = (dt, dd) => h("div", { key: dt }, h("dt", null, dt), h("dd", null, dd));
  const code = (v) => (v ? h(Fragment, null, " ", h("code", null, v)) : null);
  const lines = (l) => Object.keys(l.lines || {}).filter(Boolean).sort().flatMap((p) => l.lines[p].map((n) => p.slice(0, 1).toUpperCase() + p.slice(1) + " " + n));
  const until = (l) => l.until ? h(Fragment, null, h("code", null, l.until), l.ended ? " (ended)" : null) : "never ends";
  const place = (p) => placeWords[p] || p;
  const meter = (key, of, left, tone, words) => h("div", { key, className: "ui-license-count" }, h("meter", { className: "ui-license-meter", min: 0, max: of, value: left, "data-tone": tone, "aria-label": words }), h("span", null, words));
  return h("section", { className: "ui-license", "aria-label": "License and features", "data-state": state },
    h("div", { className: "ui-license-card", "data-tone": warn ? "warn" : state === "trial" ? "info" : undefined },
      h("div", { className: "ui-license-main" },
        h("div", { className: "ui-license-top" }, h(LicenseBadge, { state, warn }),
          build.release ? null : h(Pill, { tone: "warn", label: "Dev build" }), h("b", { className: "ui-license-title" }, sentence || (endedOn ? h(Fragment, null, "License ended on ", h("code", null, endedOn)) : w.title))),
        h("p", { className: "ui-license-line" }, w.line),
        build.release ? null : h("p", { className: "ui-license-line" }, "This build is not a release, so it accepts only dev-key licenses and keeps its files in its -dev folders."),
        show.trial && show.trial.window ? meter("trial", show.trial.window.of, show.trial.daysLeft, warn ? "warn" : "info", `Trial: ${show.trial.daysLeft} of ${show.trial.window.of} days left`) : null,
        license && license.window ? meter("license", license.window.of, license.daysLeft, "warn", `${license.daysLeft} days left`) : null,
        licenses.length ? h("ul", { className: "ui-license-files", "aria-label": "Licenses" }, licenses.map((l) => h("li", { key: l.id },
          h("code", null, l.id), h("span", null, l.for), h(Pill, { label: place(l.place) }), l.active ? h(Pill, { tone: l.ended ? "warn" : "good", label: "Active" }) : null,
          lines(l).length ? h("span", null, lines(l).join(", ")) : null, h("span", { className: "ui-item-sub" }, l.until ? "until " : null, until(l))))) : null,
        refused.map((r, i) => h("p", { key: (r.id || r.file) + ":" + i, className: "ui-license-refused" }, h("span", { className: "ui-dot", "data-tone": "warn" }), h("span", null, "Not taken: ", r.id ? h(Fragment, null, h("code", null, r.id), " in ") : null, h("code", null, r.file), ": ", refusedWords[r.reason] || r.reason)))),
      h("dl", { className: "ui-license-facts" },
        license ? [fact("For", license.for), fact("Place", place(license.place)), lines(license).length ? fact("Lines", lines(license).join(", ")) : null, fact("Until", until(license)), fact("Signed by key", h("code", null, license.keyId))]
          : [fact("For", "—"), fact("Place", "—"), fact("Until", "—"), fact("Signed by key", "—")],
        show.trial ? fact("Trial", show.trial.ended ? h(Fragment, null, "ended on ", h("code", null, show.trial.until)) : h(Fragment, null, `${show.trial.daysLeft} days left · until `, h("code", null, show.trial.until))) : null,
        fact("This build", build.release ? h(Fragment, null, "release", code(version), " (prod)") : h(Fragment, null, "PREVIEW", code(version)))),
      add || actions.length ? h("div", { className: "ui-license-acts" }, add ? h(LicenseAdd, { id: "license-add-section", ...add, commands: cli.data }) : null,
        actions.map((a) => h(Button, { key: a.label, ...a }))) : null),
    features.length ? h(LicenseFeatures, { features, counts, switches, commands: cli.data }) : null);
}

// lineErrors are a refused save's problems as the Config file section lists them: each place of each problem with that problem's own detail, line 0 for a place with none.
const lineErrors = (errors) => errors.flatMap((p) => {
  const detail = p.detail || p.message || "";
  const places = Array.isArray(p.at) && p.at.length ? p.at : [null];
  return places.map((a) => ({ line: (a && a.line) || 0, detail }));
});

// readConfig reads the config file from mankit's GET /api/config: { file }, its data, or { problem }, the detail of what failed, which points to config apply.
async function readConfig() {
  let res;
  try {
    res = await fetch("/api/config", { credentials: "same-origin", headers: { Accept: "application/json" } });
  } catch (err) {
    return { problem: "The page could not reach the server (" + err.message + ")" };
  }
  const answer = await res.json().catch(() => null);
  if (res.ok && answer && answer.kind === "ConfigFile" && answer.data) return { file: answer.data };
  return { problem: problemOf(res, answer) };
}

// checkPause is how long typing rests before the text is checked, or its new header's schema read, so the server is not asked at every key.
const checkPause = 300;

// readBundle reads a schema bundle ({ schema, schemas, ... }) from url, answered as kind, or null when it fails, as on an older app with no such route, so the editor stays plain.
async function readBundle(url, kind) {
  try {
    const res = await fetch(url, { credentials: "same-origin", headers: { Accept: "application/json" } });
    const answer = res.ok ? await res.json() : null;
    const data = answer && answer.kind === kind && answer.data;
    return data && typeof data.schema === "string" && data.schemas && typeof data.schemas === "object" ? data : null;
  } catch {
    return null;
  }
}

// checkAt asks url for text's problems ({ problems: [{ line, detail }] }), answered as kind; a refusal with problems (such as a header that names another kind than the one asked) is { refused: its detail };
// anything else that fails is null. Neither turns Save off, as the browser validates nothing. It changes nothing, so it never asks.
async function checkAt(url, kind, text) {
  try {
    const res = await fetch(url, { method: "POST", credentials: "same-origin", headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
    const answer = await res.json().catch(() => null);
    if (!res.ok) return answer && Array.isArray(answer.errors) && answer.errors.length ? { refused: problemOf(res, answer) } : null;
    const data = answer && answer.kind === kind && answer.data;
    return data && Array.isArray(data.problems) ? { problems: data.problems.map((p) => ({ line: p.line || 0, detail: p.detail || "" })) } : null;
  } catch {
    return null;
  }
}

// headerOf is the document a text names in its header: "<apiVersion>:<kind>", or the kind alone (the app's default version), or "" for a headerless text.
function headerOf(text) {
  const doc = parseDocument(text);
  if (!isMap(doc.contents)) return "";
  const word = (key) => {
    const v = doc.get(key);
    return typeof v === "string" ? v.trim() : "";
  };
  const kind = word("kind");
  return kind ? (word("apiVersion") ? word("apiVersion") + ":" + kind : kind) : "";
}

// byKind is the app's schema and check routes for a document (mankit's GET <base>?kind=<apiVersion>:<kind>, POST <base>/check, contracts' DocumentSchema and DocumentCheck).
// The app's kind is sent on both, header or not, so the server decides when the header names another; without it the text's header names the schema, and with neither there is none.
// key names the schema, so a new header reads it again.
const byKind = (base, kind) => (text) => {
  const key = kind || headerOf(text);
  const ask = kind ? "?kind=" + encodeURIComponent(kind) : "";
  return key ? { key, read: () => readBundle(base + "?kind=" + encodeURIComponent(key), "DocumentSchema"), check: (t) => checkAt(base + "/check" + ask, "DocumentCheck", t) } : null;
};

const own = (o, k) => !!o && typeof o === "object" && Object.hasOwn(o, k);
const unique = (values) => [...new Map(values.map((v) => [JSON.stringify(v), v])).values()];

// typeIs says whether v is of the JSON schema type t.
const typeIs = (t, v) => ({ object: !!v && typeof v === "object" && !Array.isArray(v), array: Array.isArray(v), string: typeof v === "string", number: typeof v === "number",
  integer: Number.isInteger(v), boolean: typeof v === "boolean", null: v === null })[t] ?? true;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// schemaAt lists every schema of the bundle that speaks about path, following $ref by $id and JSON pointer and taking in allOf, anyOf and oneOf;
// of an if it takes the then or the else that holds for the value at that place (value is the whole document's), so only the fields that apply are shown.
// It only finds what to show (G-STACK-7): whether the text is valid is the server's to say.
function schemaAt(bundle, path, value) {
  const idOf = (ref, base) => {
    try {
      return new URL(ref, base).href;
    } catch {
      return ref;
    }
  };
  // A file may sit under more than one address in the bundle, so a $ref's address is looked up as written first, then as resolved against the schema it is in.
  const resolve = (ref, base) => {
    const cut = ref.indexOf("#");
    const doc = cut < 0 ? ref : ref.slice(0, cut);
    const id = !doc ? base : own(bundle.schemas, doc) ? doc : idOf(doc, base);
    let s = own(bundle.schemas, id) ? bundle.schemas[id] : undefined;
    for (const part of cut < 0 ? [] : ref.slice(cut + 1).split("/").slice(1)) {
      const key = decodeURIComponent(part).replace(/~1/g, "/").replace(/~0/g, "~");
      s = own(s, key) ? s[key] : undefined;
    }
    return s && typeof s === "object" ? { s, base: id } : null;
  };
  // holds is whether v fits s, for the keywords an if is written with; one it does not know holds, and a place not written fits no const, enum or type.
  const holds = (s, base, v) => {
    if (typeof s === "boolean") return s;
    if (!s || typeof s !== "object") return true;
    if (typeof s.$id === "string") base = idOf(s.$id.split("#")[0], base);
    const to = typeof s.$ref === "string" && resolve(s.$ref, base);
    if (to && !holds(to.s, to.base, v)) return false;
    if (own(s, "const") && !same(s.const, v)) return false;
    if (Array.isArray(s.enum) && !s.enum.some((e) => same(e, v))) return false;
    if (s.type && (v === undefined || ![].concat(s.type).some((t) => typeIs(t, v)))) return false;
    // A place not written (or an empty text) is read as an empty map here, so a required key it lacks takes the else, as it will once the section exists.
    const o = v === undefined || v === null ? {} : v;
    if (typeIs("object", o)) {
      if (Array.isArray(s.required) && !s.required.every((k) => Object.hasOwn(o, k))) return false;
      if (s.properties && Object.entries(s.properties).some(([k, sub]) => Object.hasOwn(o, k) && !holds(sub, base, o[k]))) return false;
    }
    if (typeof v === "string" && typeof s.pattern === "string") {
      try {
        if (!new RegExp(s.pattern, "u").test(v)) return false;
      } catch {
        // A pattern this browser cannot read holds, as the server's check still judges the value.
      }
    }
    if (Array.isArray(s.allOf) && !s.allOf.every((b) => holds(b, base, v))) return false;
    if (Array.isArray(s.anyOf) && !s.anyOf.some((b) => holds(b, base, v))) return false;
    if (Array.isArray(s.oneOf) && s.oneOf.filter((b) => holds(b, base, v)).length !== 1) return false;
    return !(own(s, "not") && holds(s.not, base, v));
  };
  const flat = (s, base, out, seen, v) => {
    if (!s || typeof s !== "object" || seen.has(s)) return out;
    seen.add(s);
    if (typeof s.$id === "string") base = idOf(s.$id.split("#")[0], base);
    out.push({ s, base });
    const to = typeof s.$ref === "string" && resolve(s.$ref, base);
    if (to) flat(to.s, to.base, out, seen, v);
    for (const k of ["allOf", "anyOf", "oneOf"]) if (Array.isArray(s[k])) s[k].forEach((b) => flat(b, base, out, seen, v));
    if (own(s, "if")) flat(holds(s.if, base, v) ? s.then : s.else, base, out, seen, v);
    return out;
  };
  const under = ({ s }, key) => {
    if (typeof key === "number") return [(Array.isArray(s.prefixItems) && s.prefixItems[key]) || s.items];
    const hits = own(s.properties, key) ? [s.properties[key]] : [];
    for (const [re, sub] of Object.entries(s.patternProperties || {})) {
      try {
        if (new RegExp(re, "u").test(key)) hits.push(sub);
      } catch {
        // A pattern this browser cannot read matches nothing; the server's check still judges the key.
      }
    }
    return hits.length ? hits : [s.additionalProperties, s.unevaluatedProperties];
  };
  const root = resolve(bundle.schema, undefined);
  let v = value;
  let list = root ? flat(root.s, root.base, [], new Set(), v) : [];
  for (const key of path) {
    const seen = new Set();
    v = v !== null && typeof v === "object" ? v[key] : undefined;
    list = list.flatMap((at) => under(at, key).flatMap((sub) => flat(sub, at.base, [], seen, v)));
  }
  return list;
}

// facts is what the schemas of one place say, merged: its description, types, allowed values, examples and property names, required first.
function facts(list) {
  const text = (k) => list.map(({ s }) => s[k]).find((v) => typeof v === "string") || "";
  const required = new Set(list.flatMap(({ s }) => (Array.isArray(s.required) ? s.required : [])));
  const names = [...new Set(list.flatMap(({ s }) => (s.properties && typeof s.properties === "object" ? Object.keys(s.properties) : [])))];
  return {
    description: text("description") || text("title"),
    types: [...new Set(list.flatMap(({ s }) => [].concat(s.type || [])))],
    values: unique(list.flatMap(({ s }) => [...(Array.isArray(s.enum) ? s.enum : []), ...(own(s, "const") ? [s.const] : [])])),
    examples: unique(list.flatMap(({ s }) => (Array.isArray(s.examples) ? s.examples : []))),
    names: [...names.filter((n) => required.has(n)), ...names.filter((n) => !required.has(n))],
    required,
  };
}

// valueOf is the document's value for choosing an if's branch; a text yaml cannot turn into one (a broken alias) chooses as if empty.
function valueOf(doc) {
  try {
    return doc.toJS();
  } catch {
    return undefined;
  }
}

// readYaml is a text read once for the help that follows the caret and the pointer: its document, its lines and its value.
function readYaml(text) {
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines });
  return { lines, doc, value: valueOf(doc) };
}

// yamlHere gives the caret's note and suggestions (put in from `from`); a line still being typed has no node yet, so its place comes from indentation.
// appValues(path) gives the app's values for a place whose schema lists none; appKeys(path) the keys the app knows there, after the schema's.
function yamlHere(text, caret, bundle, appValues, appKeys, read = readYaml(text)) {
  const { lines, doc, value } = read;
  const at = (path) => schemaAt(bundle, path, value);
  const entries = [];
  const walk = (node, path) => {
    if (isMap(node)) {
      node.items.forEach((pair) => {
        if (!isScalar(pair.key) || !pair.key.range) return;
        const key = String(pair.key.value);
        entries.push({ path: [...path, key], at: pair.key.range[0], end: pair.key.range[1], node: pair.key });
        walk(pair.value, [...path, key]);
      });
    } else if (isSeq(node)) {
      node.items.forEach((item, i) => {
        if (item && item.range) entries.push({ path: [...path, i], at: item.range[0], item: true });
        walk(item, [...path, i]);
      });
    }
  };
  walk(doc.contents, []);
  const start = text.lastIndexOf("\n", caret - 1) + 1;
  const stop = text.indexOf("\n", caret) < 0 ? text.length : text.indexOf("\n", caret);
  const before = text.slice(start, caret);
  const typed = before.match(/[^\s:,[\]{}]*$/)[0];
  const word = typed === "-" ? "" : typed;
  const from = caret - word.length;
  const fits = (label) => label.toLowerCase().startsWith(word.toLowerCase());
  const onLine = entries.filter((e) => e.at >= start && e.at <= caret);
  const here = onLine[onLine.length - 1];
  const keysOf = (path) => {
    const node = path.length ? doc.getIn(path, true) : doc.contents;
    return new Set(isMap(node) ? node.items.filter((p) => isScalar(p.key) && p.key.range && (p.key.range[0] < start || p.key.range[0] > stop)).map((p) => String(p.key.value)) : []);
  };
  const keys = (path) => {
    const said = facts(at(path));
    const written = keysOf(path);
    const known = ((appKeys && appKeys(path)) || []).filter((o, i, all) => o && typeof o.value === "string" && !said.names.includes(o.value) && all.findIndex((x) => x && x.value === o.value) === i);
    return [...said.names.filter((n) => !written.has(n) && fits(n)).map((n) => {
      const its = facts(at([...path, n]));
      return { label: n, insert: n + ": ", description: its.description, type: its.types.join(" or ") };
    }), ...known.filter((o) => !written.has(o.value) && (fits(o.value) || fits(o.label || ""))).map((o) => ({ label: o.label || o.value, insert: o.value + ": ", description: o.doc || "", swatch: o.swatch, icon: o.icon, type: "" }))];
  };
  const values = (path) => {
    const said = facts(at(path));
    const space = before.endsWith(":") ? " " : "";
    const app = (!said.values.length && appValues && appValues(path)) || [];
    const type = said.types.join(" or ");
    return [...app.filter((o) => fits(o.value) || fits(o.label || "")).map((o) => ({ label: o.label || o.value, insert: space + o.value, description: o.doc || "", swatch: o.swatch, icon: o.icon, type })), ...unique([...said.values, ...said.examples]).filter((v) => v === null || typeof v !== "object").map((v) => stringify(v).trimEnd())
      // A multi-line value is a block scalar, which cannot be put in at the caret on one line.
      .filter((label) => !label.includes("\n") && fits(label)).map((label) => ({ label, insert: space + label, description: "", type }))];
  };
  let path = null;
  let suggestions = [];
  if (here && !here.item && text.slice(here.end, caret).includes(":")) {
    path = here.path;
    suggestions = values(path);
  } else if (here && here.item) {
    path = here.path;
    suggestions = [...values(path), ...keys(path)];
  } else if (!text.slice(start, stop).includes(":")) {
    const indent = before.match(/^\s*/)[0].length;
    const col = (e) => lines.linePos(e.at).col - 1 - (e.item ? 1 : 0);
    const parent = entries.filter((e) => e.at < start && col(e) < indent).pop();
    suggestions = keys(parent ? parent.path : []);
  } else if (here) {
    path = here.path;
  }
  const said = path && facts(at(path));
  const note = said && (said.description || said.types.length || said.values.length) ? { path: path.join("."), types: said.types, description: said.description, values: said.values.map((v) => stringify(v).trimEnd()) } : null;
  return { note, suggestions, from, word };
}

// yamlKeyAt is what a pointer resting on a key (or the caret in or just after one, with reach 1) shows: the key, its types, the schema's description and its first example; null off a key or where the schema says nothing.
function yamlKeyAt(text, offset, bundle, reach = 0, read = readYaml(text)) {
  const { doc, value } = read;
  let found = null;
  const walk = (node, path) => {
    if (isMap(node)) {
      node.items.forEach((pair) => {
        if (!isScalar(pair.key) || !pair.key.range) return;
        const at = [...path, String(pair.key.value)];
        if (offset >= pair.key.range[0] && offset < pair.key.range[1] + reach) found = at;
        walk(pair.value, at);
      });
    } else if (isSeq(node)) node.items.forEach((item, i) => walk(item, [...path, i]));
  };
  walk(doc.contents, []);
  if (!found) return null;
  const said = facts(schemaAt(bundle, found, value));
  if (!said.description && !said.types.length) return null;
  return { key: String(found[found.length - 1]), types: said.types, description: said.description, example: said.examples.length ? stringify(said.examples[0]).trimEnd() : "" };
}

// A line's letters take cells of the text's mono font: a tab reaches the next stop of tabCells (the text's tab-size), a wide letter (CJK, emoji) takes two.
const tabCells = 2;
const wideLetter = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}/u;
const cellsOf = (c, n) => (c === "\t" ? tabCells - (n % tabCells) : wideLetter.test(c) ? 2 : 1);
// cellsTo is how many cells a line's first col letters take; colAt is the letter at a cell, -1 past the line's end.
function cellsTo(line, col) {
  let n = 0;
  for (const c of line.slice(0, col)) n += cellsOf(c, n);
  return n;
}
function colAt(line, cells) {
  let n = 0;
  let i = 0;
  for (const c of line) {
    const w = cellsOf(c, n);
    if (cells < n + w) return i;
    n += w;
    i += c.length;
  }
  return -1;
}

// YamlLine is one coloured line, drawn again only when its letters, their colours, its error or its fold change.
const YamlLine = memo(function YamlLine({ first, tokens, bad, fold }) {
  const under = bad ? badOf(tokens) : null;
  return h(Fragment, null, first ? null : "\n",
    tokens.map((t, j) => (t.kind === "plain" ? t.text : h("span", { key: j, className: "ui-yh-" + t.kind + (under && under.has(j) ? " ui-yh-bad" : "") }, t.text))),
    fold ? h("span", { className: "ui-yh-fold" }, fold) : null);
}, (a, b) => a.sign === b.sign && a.first === b.first && a.bad === b.bad && a.fold === b.fold);

// badOf is which of a line's tokens an error underlines: its value, else its key, else what the line holds; never its spaces, punctuation or comment.
function badOf(tokens) {
  const colon = tokens.findIndex((t) => t.kind === "punct" && t.text === ":");
  const words = (from, to, kinds) => tokens.map((t, i) => (i >= from && i < to && kinds.includes(t.kind) ? i : -1)).filter((i) => i >= 0);
  const value = colon < 0 ? [] : words(colon + 1, tokens.length, ["string", "number", "literal", "text"]);
  if (value.length) return new Set(value);
  return new Set(colon < 0 ? words(0, tokens.length, ["key", "string", "number", "literal", "text"]) : words(0, colon, ["key"]));
}

// changesOf counts the lines changed between two texts: of the larger side, those not in the longest common run of lines, so an edited line is one change.
function changesOf(was, now) {
  const a = was.split("\n");
  const b = now.split("\n");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const x = a.slice(head, a.length - tail);
  const y = b.slice(head, b.length - tail);
  // A long middle is counted by its larger side, as the common run of it would cost too much to find.
  if (x.length * y.length > 250000) return Math.max(x.length, y.length);
  let row = new Array(y.length + 1).fill(0);
  for (const line of x) {
    const next = [0];
    for (let j = 0; j < y.length; j++) next.push(line === y[j] ? row[j] + 1 : Math.max(row[j + 1], next[j]));
    row = next;
  }
  return Math.max(x.length, y.length) - row[y.length];
}

// hexColour is the one colour spelling a colour picker can show and write.
const hexColour = /^#[0-9a-f]{6}$/i;
// isColour is a colour place: format "color", or a pattern that takes "#a0b1c2" but neither "#zzzzzz" nor "a0b1c2", as schemas write hex colours.
function isColour(list) {
  return list.some(({ s }) => {
    if (s.format === "color") return true;
    if (typeof s.pattern !== "string") return false;
    try {
      const re = new RegExp(s.pattern, "u");
      return re.test("#a0b1c2") && !re.test("#zzzzzz") && !re.test("a0b1c2");
    } catch {
      // A pattern this browser cannot read makes no colour field; the text field still writes the value.
      return false;
    }
  });
}

// kindOf is how the form draws a place: from what its schemas say, else from what the text holds there.
function kindOf(list, said, node) {
  const has = (t) => said.types.includes(t);
  if (said.values.length) return "choice";
  if (has("object") || said.names.length || (!said.types.length && isMap(node))) return "section";
  if (has("array") || (!said.types.length && isSeq(node))) return "list";
  if (has("boolean")) return "switch";
  return isColour(list) ? "colour" : "text";
}

// blank is a new list item's first value, so the item draws as its kind at once.
function blank(list) {
  const said = facts(list);
  return { section: {}, list: [], switch: false, choice: said.values[0], colour: "", text: "" }[kindOf(list, said, null)];
}

// asTyped writes a number the field put in as the user typed it ("1e3", "1.50"); yaml would write it as its own, and it is never used to read.
const asTyped = { identify: (v) => typeof v === "number", default: true, tag: "tag:yaml.org,2002:float", format: "AS-TYPED", test: /(?!)/, resolve: Number, stringify: ({ source }) => source };

// typed is a text field's value: undefined for an emptied number field, which is then not set; where the schema takes a number, a YAML number as a Scalar that keeps
// the text typed, else a number where the text reads as one; else the text. The server's check judges it.
function typed(said, t) {
  if (!said.types.some((x) => x === "integer" || x === "number")) return t;
  const n = t.trim();
  if (n === "") return undefined;
  const read = parseDocument(n).contents;
  if (isScalar(read) && Number.isFinite(read.value) && (said.types.includes("number") || Number.isInteger(read.value))) return read;
  // "1." is still being typed, so only a text that ends in a digit is a number.
  return Number.isFinite(Number(n)) && /\d$/.test(n) ? Number(n) : t;
}

// unset is a place with nothing written ("confirm:" with no value), the only one the form fills; any other value of the wrong shape stays as written.
const unset = (node) => !node || (isScalar(node) && node.value === null);

// room makes every unset parent of path a block mapping, or a block list for a number key, keeping its comment, so a field can be written there;
// and yaml keeps the flow style of an empty {} or [] (a new list item is written so), which would write its first field as "- { name: x }".
function room(d, path) {
  path.slice(0, -1).forEach((_, i) => {
    const at = path.slice(0, i + 1);
    const was = d.getIn(at, true);
    if (unset(was)) {
      const made = d.createNode(typeof path[i + 1] === "number" ? [] : {});
      made.commentBefore = [was?.commentBefore, was?.comment].filter(Boolean).join("\n") || undefined;
      d.setIn(at, made);
    }
    const node = d.getIn(at, true);
    if (!node.items.length) node.flow = false;
  });
}

// isMapOf is a section that takes keys the app names (patternProperties, or additionalProperties as a schema), so the form asks the key to add.
const isMapOf = (list) => list.some(({ s }) => (s.patternProperties && typeof s.patternProperties === "object") || (s.additionalProperties && typeof s.additionalProperties === "object"));
// segMost is the most values a choice shows side by side as a segmented control; more go in a select.
const segMost = 5;
// swatchOf draws a suggestion's colour.
const swatchOf = (colour) => h("i", { className: "ui-form-swatch", "aria-hidden": "true", style: { background: colour } });
// addOf is what a section's "+ add" says: the item named from its schema's title, else from the key in the singular when that is clear ("styles" a style), else nothing.
function addOf(title, key) {
  const one = typeof title === "string" && title ? title.toLowerCase() : typeof key === "string" && /[^su]s$/.test(key) && !/[^aeiou]is$/.test(key) ? (/ies$/.test(key) ? key.slice(0, -3) + "y" : /(x|ch|sh|ss)es$/.test(key) ? key.slice(0, -2) : key.slice(0, -1)) : "";
  return one ? "+ add " + (/^[aeiou]/.test(one) ? "an " : "a ") + one : "+ add";
}

// firstSentence is a description's first sentence, the hint under a field; the whole text is its help popup.
const firstSentence = (text) => (text.match(/^[\s\S]*?[.!?](?=\s|$)/) || [text])[0];
// glyphOf draws a value's icon, a short glyph the app gives.
const glyphOf = (icon) => h("span", { className: "ui-form-glyph", "aria-hidden": "true" }, icon);
// nameKeys are the fields that name a list item, first found first: its row shows it as the label.
const nameKeys = ["id", "name", "key", "title"];
// shortOf is a value told short for a list item's row: a text as written, a map as its "key: value" pairs, a list as its count.
const shortOf = (v) => (Array.isArray(v) ? v.length + (v.length === 1 ? " item" : " items") : v && typeof v === "object" ? Object.entries(v).map(([k, x]) => k + ": " + (x && typeof x === "object" ? "\u2026" : String(x))).join(", ") : String(v));
// itemOf is a list item's row: its name (the first named field, else fallback), the first other field in grey, the rest at the right.
function itemOf(v, fallback) {
  const o = v && typeof v === "object" && !Array.isArray(v) ? v : {};
  const by = nameKeys.find((k) => typeof o[k] === "string" || typeof o[k] === "number");
  const rest = Object.entries(o).filter(([k]) => k !== by).map(([k, x]) => k + " " + shortOf(x));
  if (!(v && typeof v === "object")) rest.push(v === null || v === undefined ? "" : shortOf(v));
  return { name: by ? String(o[by]) : fallback, small: rest.length > 1 ? rest[0] : "", sum: (rest.length > 1 ? rest.slice(1) : rest).filter(Boolean).join(" \u00b7 ") };
}

// Combo is a text field with the app's values in a list under it, each with its swatch and doc: typing narrows the list, the arrows choose, Enter puts the chosen in and Escape closes it.
function Combo({ id, value, options, described, onValue }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [active, setActive] = useState(0);
  const typed = value.toLowerCase();
  const list = all ? options : options.filter((o) => (o.value + " " + (o.label || "")).toLowerCase().includes(typed));
  const showing = open && list.length > 0;
  const chosen = Math.min(active, list.length - 1);
  const swatch = options.find((o) => o.value === value && o.swatch);
  const icon = options.find((o) => o.value === value && o.icon);
  const take = (o) => {
    onValue(o.value);
    setOpen(false);
  };
  const keys = (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!showing) return (setOpen(true), setAll(true), setActive(0));
      return setActive((chosen + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length);
    }
    // Enter with the list closed is not the editor's Save.
    if (!showing) return void (e.key === "Enter" && e.preventDefault());
    if (e.key === "Enter") {
      e.preventDefault();
      take(list[chosen]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };
  return h("div", { className: "ui-input ui-combo" }, swatch ? swatchOf(swatch.swatch) : null, icon ? glyphOf(icon.icon) : null,
    h("input", { id, type: "text", value, role: "combobox", "aria-expanded": String(showing), "aria-controls": showing ? id + "-values" : undefined, "aria-autocomplete": "list", "aria-activedescendant": showing ? id + "-value-" + chosen : undefined,
      "aria-describedby": described, spellCheck: false, autoComplete: "off", onKeyDown: keys, onBlur: () => setOpen(false),
      onChange: (e) => { onValue(e.target.value); setOpen(true); setAll(false); setActive(0); } }),
    h("button", { className: "ui-combo-open", type: "button", tabIndex: -1, "aria-label": "Show the values", onMouseDown: (e) => e.preventDefault(), onClick: () => { setOpen(!showing); setAll(true); setActive(0); } }, "\u25be"),
    showing ? h("ul", { className: "ui-combo-list", id: id + "-values", role: "listbox", "aria-label": "Values" }, list.map((o, i) => h("li", { key: i, id: id + "-value-" + i, role: "option", "aria-selected": String(i === chosen),
      onMouseDown: (e) => e.preventDefault(), onClick: () => take(o) }, o.swatch ? swatchOf(o.swatch) : null, o.icon ? glyphOf(o.icon) : null, h("code", null, o.value), o.label && o.label !== o.value ? h("span", null, o.label) : null,
    o.doc ? h("span", { className: "ui-combo-doc" }, o.doc) : null))) : null);
}

// DocumentForm draws the text as fields from its schema, each section a card headed by its title with its YAML key at the right; every change goes into the text through yaml's Document, so comments and order stay.
// values(path) gives the app's suggestions for a place whose schema lists no values; keys(path) the keys the app knows there, icons(path) a section's header glyph.
// A document of apiVersion, kind and spec (an envelope) shows spec's sections at the top, its fixed apiVersion and kind in the top line and metadata after them.
function DocumentForm({ id, name, text, bundle, values, keys: appKeys, icons, onText }) {
  const [naming, setNaming] = useState({ at: "", key: "" });
  // opened is the item open in each list of sections, by the list's path: one at a time.
  const [opened, setOpened] = useState({});
  const doc = parseDocument(text);
  const value = valueOf(doc);
  const at = (path) => schemaAt(bundle, path, value);
  const envelope = ["apiVersion", "kind", "spec"].every((k) => facts(at([])).names.includes(k));
  const topPath = envelope ? ["spec"] : [];
  const change = (write) => {
    const next = parseDocument(text, { customTags: [asTyped] });
    write(next);
    onText(String(next));
  };
  const put = (path, value) => change((d) => {
    room(d, path);
    // A Scalar is a value as typed, written from its source: a YAML number, or an emptied list item.
    const [v, source] = isScalar(value) ? [value.value, value.source] : [value];
    let node = d.getIn(path, true);
    if (!isScalar(node)) d.setIn(path, (node = d.createNode(v)));
    // An empty text can only be written quoted, a style its first letters should not keep.
    if (node.value === "") node.type = undefined;
    node.value = v;
    if (source !== undefined) Object.assign(node, { source, format: asTyped.format });
  });
  const remove = (path) => change((d) => d.deleteIn(path));
  const add = (path, item) => change((d) => {
    room(d, [...path, 0]);
    d.getIn(path, true).items.push(d.createNode(item));
  });
  const addKey = (path, key) => change((d) => {
    room(d, [...path, key]);
    d.setIn([...path, key], d.createNode(blank(at([...path, key]))));
  });
  // titleOf is the title the schemas give a place, if any.
  const titleOf = (list) => list.map(({ s }) => s.title).find((v) => typeof v === "string");
  // keyOf is the YAML key shown beside a title, small and mono; a list item has none.
  // A map's or list's key says how many it holds ("rules · 30").
  const keyOf = (path, numbered, count) => (!numbered && path.length ? h("code", { className: "ui-form-key" }, String(path[path.length - 1]), count === undefined ? null : " · " + count) : null);
  // help is a description as a hint, its first sentence, with the whole text in a popup when there is more; described names the whole text.
  const help = (fid, text) => {
    if (!text) return { hint: null, more: null, described: undefined };
    const short = firstSentence(text);
    return { hint: h("span", { className: "ui-hint", id: fid + "-hint" }, short), more: short === text ? null : h("span", { className: "ui-form-help", id: fid + "-help", role: "tooltip" }, text),
      described: fid + (short === text ? "-hint" : "-help") };
  };
  // tile is the app's glyph for a section's header, if it gives one.
  const tile = (path) => {
    const glyph = icons && icons(path);
    return glyph ? h("span", { className: "ui-form-tile", "aria-hidden": "true" }, glyph) : null;
  };
  // card is a section's card: the header (its glyph, title, the YAML key at the right), its hint, then its rows.
  const card = (fid, path, title, key, said, ...rows) => h("fieldset", { key: fid, className: "ui-card ui-form-sec", id: fid, "aria-describedby": said.described },
    h("legend", { className: "ui-form-head" }, tile(path), title), key, said.hint, said.more, ...rows);
  // The top's card is a group, not a fieldset, as it holds the document rather than one of its sections.
  const top = (fid, title, said, ...rows) => h("div", { key: fid, className: "ui-card ui-form-sec", id: fid, role: "group", "aria-labelledby": fid + "-head", "aria-describedby": said.described },
    h("div", { className: "ui-form-head", id: fid + "-head" }, title), said.hint, said.more, ...rows);
  // fixed is an envelope's apiVersion or kind: as written, else the one value its schema allows.
  const fixed = (k) => {
    const node = doc.get(k, true);
    if (isScalar(node) && node.value !== null) return String(node.value);
    const one = facts(at([k])).values;
    return one.length === 1 ? String(one[0]) : "";
  };
  // place draws the field at path; a numbered label (a list item's) wins over the schema's title, so items differ, and so does a map entry's key, its schema's title then said beside it ("a style").
  const place = (path, label, numbered, entry) => {
    const list = at(path);
    const said = facts(list);
    const node = path.length ? doc.getIn(path, true) : doc.contents;
    const kind = kindOf(list, said, node);
    const fid = id + "-at-" + path.join("-").replace(/[^\w-]/g, "_");
    const title = (!numbered && !entry && titleOf(list)) || label;
    const kind$ = entry && titleOf(list) ? (/^[aeiou]/i.test(titleOf(list)) ? "an " : "a ") + titleOf(list).toLowerCase() : "";
    // facts falls back to the title for a description, which is no hint under the label that says it.
    const about = help(fid, said.description && ![title, titleOf(list)].includes(said.description) ? said.description : "");
    const { hint, more, described } = about;
    // A number shows as written, so "1e3" or "1.50" stays in the field as typed.
    const value = isScalar(node) && node.value !== null && node.value !== undefined ? String(typeof node.value === "number" && node.source ? node.source : node.value) : "";
    const field = (...control) => h("div", { key: fid, className: "ui-field ui-form-row" }, h("label", { htmlFor: fid, id: fid + "-label" }, title), keyOf(path, numbered), ...control, hint, more);
    // A section or list written as another shape is not the form's to overwrite, so it is shown with no fields, as a choice shows a value it does not know.
    const asWritten = (fits) => (unset(node) || fits(node) ? null : h("span", { className: "ui-hint" }, "As written in YAML; edit it there."));
    if (kind === "section") {
      const kept = asWritten(isMap);
      const written = isMap(node) ? node.items.filter((p) => isScalar(p.key)).map((p) => String(p.key.value)) : [];
      // The app's keys come after the schema's, each once.
      const known = [...new Map(((appKeys && appKeys(path)) || []).filter((o) => o && typeof o.value === "string" && !said.names.includes(o.value)).map((o) => [o.value, o])).values()];
      const keys = [...said.names, ...written.filter((k) => !said.names.includes(k) && (at([...path, k]).length || known.some((o) => o.value === k)))];
      if (!path.length && envelope) {
        // An envelope's apiVersion and kind are fixed, so they are shown, not offered; spec's sections come first and metadata after them.
        const line = h("div", { key: fid + "-doc", className: "ui-form-doc", id: fid }, hint, more,
          h("span", { className: "ui-form-fixed" }, ["kind", "apiVersion"].map((k) => (fixed(k) ? h("code", { key: k, title: k }, fixed(k)) : null))));
        const others = keys.filter((k) => !["apiVersion", "kind", "spec", "metadata"].includes(k)).map((k) => place([k], k));
        return [line, ...[].concat(place(["spec"], "spec")), keys.includes("metadata") ? place(["metadata"], "metadata") : null, ...others];
      }
      const fields = kept || keys.map((k) => place([...path, k], k, false, isMapOf(list) && !said.names.includes(k)));
      const where = JSON.stringify(path);
      const asking = naming.at === where;
      const named = naming.key.trim();
      const adding = kept || !isMapOf(list) ? null : asking
        ? h("div", { className: "ui-form-adding" }, h("div", { className: "ui-input" }, h("input", { type: "text", value: naming.key, "aria-label": "Key to add to " + title, autoFocus: true, spellCheck: false, autoComplete: "off",
          onChange: (e) => setNaming({ at: where, key: e.target.value }),
          // Enter in the key adds it, as a form would; the editor's own form must not take it for Save.
          // Escape puts the key away, as Cancel does.
          onKeyDown: (e) => {
            if (e.key === "Escape") return (e.preventDefault(), e.stopPropagation(), setNaming({ at: "", key: "" }));
            if (e.key === "Enter") { e.preventDefault(); if (named && !written.includes(named)) { addKey(path, named); setNaming({ at: "", key: "" }); } }
          } })),
        h(Button, { label: "Add", size: "sm", disabled: !named || written.includes(named), onClick: () => { addKey(path, named); setNaming({ at: "", key: "" }); } }),
        h(Button, { label: "Cancel", variant: "quiet", size: "sm", onClick: () => setNaming({ at: "", key: "" }) }))
        : h("div", { className: "ui-form-add" }, h(Button, { label: addOf(list.map(({ s }) => s.additionalProperties && s.additionalProperties.title).find((v) => typeof v === "string"), path[path.length - 1]), variant: "quiet", size: "sm",
          "aria-label": "Add a key to " + title, onClick: () => setNaming({ at: where, key: "" }) }));
      // A key the app knows and the text lacks is one press away.
      const more$ = kept ? [] : known.filter((o) => !written.includes(o.value)).map((o) => h("div", { key: "add-" + o.value, className: "ui-form-add" },
        h(Button, { label: "+ add " + (/^[aeiou]/i.test(o.value) ? "an " : "a ") + o.value, variant: "quiet", size: "sm", title: o.doc || undefined, "aria-label": "Add " + o.value + " to " + (title || name), onClick: () => addKey(path, o.value) })));
      if (same(path, topPath)) {
        // The top's own fields are one card under the document's title, before its sections.
        const loose = [...(Array.isArray(fields) ? fields.filter((f) => f.type !== "fieldset") : []), ...more$];
        const cards = Array.isArray(fields) ? fields.filter((f) => f.type === "fieldset") : [fields];
        return [loose.length || adding ? top(fid, envelope ? name : titleOf(list) || name, envelope ? help(fid, "") : about, ...loose, adding) : null, ...cards];
      }
      return card(fid, path, title, kind$ ? h("code", { className: "ui-form-key" }, kind$) : keyOf(path, numbered, isMapOf(list) && !kept ? written.length : undefined), about, fields, ...more$, adding);
    }
    if (kind === "list") {
      const kept = asWritten(isSeq);
      const items = isSeq(node) ? node.items : [];
      const next = at([...path, items.length]);
      const named = (i) => (titleOf(at([...path, i])) || "Item") + " " + (i + 1);
      // A list of sections is one row per item, its name, the first other field in grey and the rest at the right; a press opens its fields under it.
      const rowed = !kept && (items.length ? items.every((n) => isMap(n) || unset(n)) : kindOf(next, facts(next), null) === "section");
      const where = JSON.stringify(path);
      const open = opened[where] ?? -1;
      const shown = rowed ? items.map((_, i) => {
        const row = itemOf(isMap(items[i]) ? items[i].toJSON() : null, named(i));
        const iid = fid + "-" + i;
        const on = open === i;
        return h("div", { key: i, className: "ui-form-item" },
          h("button", { type: "button", className: "ui-form-item-row", id: iid + "-row", "aria-expanded": String(on), "aria-controls": on ? id + "-at-" + [...path, i].join("-").replace(/[^\w-]/g, "_") : undefined,
            onClick: () => setOpened({ ...opened, [where]: on ? -1 : i }) },
          h("span", { className: "ui-form-item-name" }, row.name, row.small ? h("small", null, row.small) : null),
          row.sum ? h("span", { className: "ui-form-item-sum" }, row.sum) : null, h("span", { className: "ui-form-item-arrow", "aria-hidden": "true" }, on ? "▾" : "▸")),
          on ? place([...path, i], named(i), true) : null);
      }) : kept || items.map((_, i) => place([...path, i], named(i), true));
      return card(fid, path, title, keyOf(path, numbered, kept ? undefined : items.length), about, shown,
        kept ? null : h("div", { className: "ui-form-add" }, h(Button, { label: addOf(titleOf(next), path[path.length - 1]), variant: "quiet", size: "sm", "aria-label": "Add to " + title,
          onClick: () => { add(path, blank(next)); if (rowed) setOpened({ ...opened, [where]: items.length }); } })));
    }
    if (kind === "switch") {
      const on = isScalar(node) && node.value === true;
      return field(h("button", { className: "ui-license-switch", type: "button", role: "switch", id: fid, "aria-checked": String(on), "aria-describedby": described, onClick: () => put(path, !on) }));
    }
    if (kind === "choice") {
      const chosen = isScalar(node) ? said.values.findIndex((v) => v === node.value) : -1;
      const other = node && chosen < 0;
      // A const is the one value the place may hold, so it has nothing to clear.
      const constant = said.values.length === 1 && list.some(({ s }) => own(s, "const"));
      if (said.values.length <= segMost) {
        // A few values side by side, a radio group: one tab stop (the chosen value, else the first), the arrows move and choose, and Clear unsets.
        // A value the schema does not list shows as written.
        const roam = (e) => {
          const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
          if (!step) return;
          e.preventDefault();
          const all = [...e.currentTarget.querySelectorAll("[role=radio]:not([disabled])")];
          const next = all[(all.indexOf(e.target) + step + all.length) % all.length];
          next.focus();
          next.click();
        };
        return field(h("div", { className: "ui-form-choice" }, h("div", { className: "ui-form-segs", role: "radiogroup", id: fid, "aria-labelledby": fid + "-label", "aria-describedby": described, onKeyDown: roam },
          other ? h("button", { type: "button", role: "radio", "aria-checked": "true", disabled: true, title: "Not one of the schema's values" }, isScalar(node) ? value : "as written in YAML") : null,
          said.values.map((v, i) => {
            const shown = stringify(v).trimEnd();
            return h("button", { key: i, type: "button", role: "radio", "aria-checked": String(i === chosen), tabIndex: i === Math.max(chosen, 0) ? 0 : -1, "data-value": shown,
              onClick: () => (i === chosen ? undefined : put(path, v)) }, shown);
          })),
        node && !constant ? h(Button, { label: "Clear", variant: "quiet", size: "sm", "aria-label": "Clear " + title, onClick: () => remove(path) }) : null));
      }
      return field(h("select", { className: "ui-select", id: fid, "aria-describedby": described, value: other ? "other" : chosen < 0 ? "" : String(chosen),
        onChange: (e) => (e.target.value === "" ? remove(path) : put(path, said.values[Number(e.target.value)])) },
      h("option", { value: "" }, "Not set"),
      // A value the schema does not list stays shown as written; the server's check says what is wrong with it.
      other ? h("option", { value: "other", disabled: true }, isScalar(node) ? value : "as written in YAML") : null,
      said.values.map((v, i) => h("option", { key: i, value: String(i) }, stringify(v).trimEnd()))));
    }
    // The app's values for a place the schema lists none for are offered in the field, a colour's with its swatch.
    const offered = (values && values(path)) || [];
    const write = (text) => {
      const v = typed(said, text);
      if (v !== undefined) return put(path, v);
      // An emptied key is not set; an emptied list item stays, empty, so the items after it keep their place.
      return typeof path[path.length - 1] === "number" ? put(path, Object.assign(new Scalar(null), { source: "" })) : remove(path);
    };
    const input = offered.length ? h(Combo, { id: fid, value, options: offered, described, onValue: write })
      : h("div", { className: "ui-input" }, h("input", { id: fid, type: "text", value, "aria-describedby": described, spellCheck: false, autoComplete: "off", onChange: (e) => write(e.target.value) }));
    if (kind === "colour") {
      const short = /^#[0-9a-f]{3}$/i.test(value) ? "#" + [...value.slice(1)].map((c) => c + c).join("") : value;
      // A picker always holds a colour, so one it cannot show (none set) is drawn empty rather than as black.
      const shown = hexColour.test(short);
      return field(h("div", { className: "ui-check" }, h("input", { type: "color", className: "ui-config-colour", "data-empty": shown ? undefined : "", value: shown ? short : "#000000", "aria-label": title + " colour", onChange: (e) => put(path, e.target.value) }), input));
    }
    return field(input);
  };
  return h("div", { className: "ui-section", id: id + "-form", role: "group", "aria-label": name + " as a form" }, place([], ""));
}

// editorHead is the editor's one head row: its title (mono when it is the file's name), where the text is kept, then at the right the Form/YAML switch and the app's own controls.
const editorHead = (title, path, file, ...tools) => h("div", { className: "ui-config-head" }, h("h3", file ? { className: "ui-config-file" } : null, title), path ? h("code", { className: "ui-config-path" }, path) : null,
  tools.some(Boolean) ? h("div", { className: "ui-config-tools" }, ...tools) : null);

// YamlEditor edits one YAML document in a text area with line numbers; the app gives its text and writes it (onSave), the editor never writes on its own.
// It reads the schema by kind when the app gives it, else by the text's header (apiVersion and kind), from the app's GET <schemas>?kind=, again when the header changes, and checks the text through POST <schemas>/check
// (with ?kind= when given, so the server refuses a header that names another, shown as a note) after a pause in typing: problems mark their lines and keep Save off.
// With no schema (404, an older app) it is a plain editor; a failed or refused check never blocks. Save and Reload are off without onSave and onReload.
// onSave(text, replaces) gets the text and the text it replaces, and answers { text } (saved, as it is now), { errors } (a 400's problems, drawn at their at[].line), { changed } (a 409's detail,
// with Save again and Reload) or { problem }; onReload() answers { text } or { problem }, asked first when the text was edited. The schema also draws a Form view, unless form is false.
// keys(path) adds the keys the app knows for a place to the schema's, icons(path) gives a Form section's header glyph, and actions are the app's own controls at the right of the head.
// note, top, after and children are the app's own lines: under the head, first in the form, after the buttons, and after the form; saveOff names the line that says why Save is off.
// errors and changed are ConfigEditor's: a refused save drawn as the Go partial's cases do.
export function YamlEditor({ id = "document", title, path, name, what = name, text: given = "", schemas = "/api/schemas", kind, form: formOn = true, onSave, onReload, busy: held,
  values, keys: appKeys, icons, actions, onDirty, note, top, after, saveOff, errors: refused = [], changed: stale = "", children }) {
  const [base, setBase] = useState(given);
  const [text, setText] = useState(given);
  const [refusal, setRefusal] = useState({ text: given, errors: refused });
  const [changed, setChanged] = useState(stale);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const [dropping, setDropping] = useState(false);
  const area = useRef(null);
  const gutter = useRef(null);
  const marks = useRef(null);
  const lit = useRef(null);
  // folds are the first lines of the blocks folded away; the text area shows the rest, and its edits go back into the whole text.
  const [folds, setFolds] = useState(() => new Set());
  // live: folding and colours come once the page runs, so the first draw is the Go partial's, which has neither.
  const [live, setLive] = useState(false);
  useEffect(() => setLive(true), []);
  const [schema, setSchema] = useState({ key: "", bundle: null });
  const [checked, setChecked] = useState(null);
  const [caret, setCaret] = useState(null);
  const [view, setView] = useState("yaml");
  const [unread, setUnread] = useState(null);
  // active is the suggestion Enter or Tab would put in; asked is whether the suggestions are wanted: a word typed or Ctrl+Space asks, a caret move, Escape or leaving puts them away.
  // inside is whether the text area has the focus; hover is the text under the pointer.
  const [active, setActive] = useState(0);
  const [asked, setAsked] = useState(false);
  const [inside, setInside] = useState(false);
  const [hover, setHover] = useState(null);
  // scroll is the text's last scroll, kept so a scroll draws a shown popup again at its line.
  const [scroll, setScroll] = useState({ top: 0, left: 0 });
  const pointer = useRef(null);
  const checks = useRef(0);
  const moveTo = useRef(null);
  const route = useMemo(() => byKind(schemas, kind)(text), [schemas, kind, text]);
  const key = route ? route.key : "";
  // A schema read for another header is not this text's, so the editor is plain until its own comes.
  const bundle = route && schema.key === key ? schema.bundle : null;
  useEffect(() => {
    if (!route) return;
    let live = true;
    const read = () => route.read().then((got) => live && setSchema({ key, bundle: got }));
    // The first schema is read at once; a header being typed is read when typing rests.
    const first = schema.key === "";
    if (first) read();
    const wait = first ? null : setTimeout(read, checkPause);
    return () => { live = false; clearTimeout(wait); };
  }, [key]);
  useEffect(() => {
    if (!bundle) return;
    const n = ++checks.current;
    const wait = setTimeout(async () => {
      const got = await route.check(text);
      if (n === checks.current) setChecked(got && { text, ...got });
    }, checkPause);
    return () => clearTimeout(wait);
  }, [bundle, text]);
  const showing = bundle && formOn ? view : "yaml";
  useEffect(() => {
    if (moveTo.current === null || !area.current) return;
    area.current.focus();
    area.current.setSelectionRange(...moveTo.current);
    moveTo.current = null;
  }, [text, showing, folds]);
  const dirty = text !== base;
  // The app hears whether the text differs from the one given or saved, so it can ask before it closes.
  useEffect(() => { if (onDirty) onDirty(dirty); }, [dirty]);
  const show = (loaded) => {
    setBase(loaded);
    setText(loaded);
    setFolds(new Set());
    setRefusal({ text: "", errors: [] });
    setChanged("");
  };
  const load = async () => {
    const got = onReload ? await onReload() : undefined;
    if (got && typeof got.text === "string") show(got.text);
    else if (got && got.problem) setProblem(got.problem);
  };
  const reload = () => (dirty ? setDropping(true) : load());
  // A refusal belongs to the text that was sent, so it goes as soon as the text differs.
  const errors = refusal.text === text ? refusal.errors : [];
  const problems = (checked && checked.text === text && checked.problems) || [];
  const checkRefused = checked && checked.text === text ? checked.refused : "";
  const blocked = problems.length > 0;
  const busy = held === undefined ? saving : held;
  const save = async (e) => {
    e.preventDefault();
    if (busy || saveOff || blocked || !onSave) return;
    // Save again leaves with its box, so the focus goes to the text rather than to nowhere.
    if (changed && area.current) area.current.focus();
    setRefusal({ text: "", errors: [] });
    setChanged("");
    setProblem("");
    const sent = text;
    setSaving(true);
    let got;
    try {
      got = await onSave(sent, base);
    } catch (err) {
      got = { problem: err.message };
    }
    setSaving(false);
    if (!got) return;
    if (typeof got.text === "string") return show(got.text);
    if (got.changed) return setChanged(got.changed);
    if (Array.isArray(got.errors) && got.errors.length) return setRefusal({ text: sent, errors: lineErrors(got.errors) });
    if (got.problem) setProblem(got.problem);
  };
  const jump = (n) => {
    const rows = text.split("\n");
    const start = rows.slice(0, n - 1).reduce((at, r) => at + r.length + 1, 0);
    moveTo.current = [start, start + (rows[n - 1] || "").length];
    // A line is shown only in YAML and may be folded away; the effect selects it once the whole text is drawn.
    if (folds.size) setFolds(new Set());
    if (showing !== "yaml") return setView("yaml");
    if (folds.size) return;
    area.current.focus();
    area.current.setSelectionRange(...moveTo.current);
    moveTo.current = null;
  };
  // A text yaml cannot read has no fields to draw, so the switch says where yaml stopped (the fault is there or before) and stays on YAML.
  const switchTo = (to) => {
    const wrong = to === "form" && parseDocument(text).errors[0];
    setUnread(wrong ? { text, line: (wrong.linePos && wrong.linePos[0].line) || 0 } : null);
    // The form writes the text anew, so folds made before it would fold other lines.
    if (!wrong && to === "form") setFolds(new Set());
    setView(wrong ? "yaml" : to);
  };
  // Reload or a save answer can put such a text in while Form shows, so Form falls back to YAML the same way.
  if (showing === "form" && parseDocument(text).errors.length) switchTo("form");
  const viewButton = (to, label) => h("button", { type: "button", "aria-pressed": String(showing === to), "aria-controls": id + (to === "form" ? "-form" : "-text"), onClick: () => switchTo(to) }, label);
  const at = {};
  [...errors, ...problems].forEach((e) => { if (e.line) at[e.line] = at[e.line] ? at[e.line] + "; " + e.detail : e.detail; });
  const busyMark = busy ? "true" : undefined;
  // The lines, the rows and their colours are worked out again only when the text or the folds change, not on a caret or pointer move.
  const lines = useMemo(() => text.split("\n"), [text]);
  const rows = useMemo(() => foldRows(lines, folds), [lines, folds]);
  const shown = useMemo(() => viewText(rows), [rows]);
  const tokens = useMemo(() => (live ? highlightYaml(shown) : []), [live, shown]);
  const read = useMemo(() => (live && bundle ? readYaml(text) : null), [live, bundle, text]);
  const track = (e) => {
    if (e.target.selectionStart === caret) return;
    setCaret(e.target.selectionStart);
    setActive(0);
    setAsked(false);
  };
  // A change asks for the suggestions when it leaves a word before the caret, as typing one does; a new line, a space or a colon puts them away.
  const typed = (e) => {
    edit(e.target.value);
    track(e);
    setAsked(/[^\s:,[\]{}-]$/.test(e.target.value.slice(0, e.target.selectionStart)));
  };
  // caret is in the shown text; the schema's help reads the whole text at the same place.
  const textCaret = caret === null ? null : textOffset(text, folds, Math.min(caret, shown.length));
  const here = useMemo(() => {
    try {
      return read && showing === "yaml" && textCaret !== null ? yamlHere(text, textCaret, bundle, values, appKeys, read) : null;
    } catch {
      // The note and suggestions are help only, so a schema they cannot read leaves the editor as without one.
      return null;
    }
  }, [read, showing, textCaret, values, appKeys]);
  // A suggestion that is already what was typed offers nothing, and would take Enter from the new line.
  const offers = here ? here.suggestions.filter((sg) => sg.insert.trim() !== here.word) : [];
  const open = live && asked && offers.length > 0;
  const chosen = open ? Math.min(active, offers.length - 1) : 0;
  const pick = (s) => {
    // The caret's line is shown, so a suggestion moves the caret by the same amount in both texts.
    const after = caret - (textCaret - here.from) + s.insert.length;
    moveTo.current = [after, after];
    setText(text.slice(0, here.from) + s.insert + text.slice(textCaret));
    setCaret(after);
    setActive(0);
    setAsked(false);
  };
  // cancel puts back the text the editor was given or last saved, asking nothing.
  const cancel = () => {
    setText(base);
    setFolds(new Set());
    setRefusal({ text: "", errors: [] });
    setChanged("");
  };
  const edit = (next) => {
    const got = foldedEdit(text, folds, next);
    setText(got.text);
    setFolds(got.folds);
  };
  const fold = (line, closed) => {
    const next = new Set(folds);
    if (closed) next.add(line);
    else next.delete(line);
    setFolds(next);
    return next;
  };
  // keys: Ctrl or Cmd with / comments the lines out or back in, with Alt and [ folds the block the caret is in, and with Alt and ] opens the fold on the caret's line.
  // Ctrl+Space asks for the suggestions. With them open, the arrows choose one, Enter or Tab puts it in and Escape puts the list away (and nothing else);
  // with them closed, Enter and Tab are the text area's own.
  const keys = (e) => {
    if (live && e.ctrlKey && !e.altKey && !e.metaKey && (e.key === " " || e.code === "Space")) {
      e.preventDefault();
      return setAsked(true);
    }
    if (open && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        return setActive((chosen + (e.key === "ArrowDown" ? 1 : offers.length - 1)) % offers.length);
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        return pick(offers[chosen]);
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        return setAsked(false);
      }
    }
    if (!(e.ctrlKey || e.metaKey)) return;
    const box = e.currentTarget;
    if (e.key === "/" && !e.altKey) {
      e.preventDefault();
      const got = toggleComment(shown, box.selectionStart, box.selectionEnd);
      moveTo.current = [got.selStart, got.selEnd];
      edit(got.text);
      return;
    }
    if (!e.altKey || (e.code !== "BracketLeft" && e.code !== "BracketRight")) return;
    e.preventDefault();
    const row = rows[rowAtViewOffset(shown, box.selectionStart)];
    const line = e.code === "BracketLeft" ? headerFor(lines, row.line) : row.fold === "closed" ? row.line : null;
    if (line === null) return;
    const next = fold(line, e.code === "BracketLeft");
    const to = viewOffsetOfLine(foldRows(lines, next), line);
    moveTo.current = [to, to];
  };
  const scrolled = (e) => {
    for (const r of [gutter, marks, lit]) if (r.current) r.current.scrollTop = e.target.scrollTop;
    if (lit.current) lit.current.scrollLeft = e.target.scrollLeft;
    if (popped) setScroll({ top: e.target.scrollTop, left: e.target.scrollLeft });
  };
  // metrics is the size of one letter and line and the text's padding, read from the page; with no layout (a test's DOM) they are the kit's at 12px.
  const metrics = () => {
    const box = area.current;
    const one = box && box.parentNode.querySelector(".ui-config-measure");
    const style = box && box.ownerDocument.defaultView.getComputedStyle(box);
    return { ch: (one && one.offsetWidth / 10) || 7.2, lh: (one && one.offsetHeight) || 19.2, top: parseFloat(style && style.paddingTop) || 8, left: parseFloat(style && style.paddingLeft) || 10, x: (box && box.offsetLeft) || 0,
      scrollTop: box ? box.scrollTop : scroll.top, scrollLeft: box ? box.scrollLeft : scroll.left, height: (box && box.clientHeight) || 0, width: (box && box.offsetWidth) || 0 };
  };
  // spot is where a place in the shown text is drawn, under its line (or over it), for a popup to stand there; it is kept inside the text's box.
  const spot = (row, col, over) => {
    const m = metrics();
    const line = rows[row] ? rows[row].text : "";
    const y = Math.max(0, Math.min(m.top + row * m.lh - m.scrollTop, m.height ? m.height - m.lh : Infinity));
    const x = Math.max(0, m.x + m.left + cellsTo(line, col) * m.ch - m.scrollLeft);
    return { left: "max(0px, min(" + x + "px, calc(100% - 18rem)))", ...(over ? { bottom: "calc(100% - " + y + "px)" } : { top: y + m.lh + "px" }) };
  };
  // pointed: the pointer over the text names a row and column of the shown text, read once a frame and kept only when they change.
  const pointed = (e) => {
    const el = e.currentTarget;
    const first = pointer.current === null;
    pointer.current = { el, x: e.clientX, y: e.clientY };
    const view = el.ownerDocument.defaultView;
    const run = () => {
      const { el: on, x: px, y: py } = pointer.current;
      pointer.current = null;
      const m = metrics();
      const r = on.getBoundingClientRect();
      const row = Math.floor((py - r.top - m.top + on.scrollTop) / m.lh);
      const cells = Math.floor((px - r.left - m.left + on.scrollLeft) / m.ch);
      const col = row >= 0 && row < rows.length && cells >= 0 ? colAt(rows[row].text, cells) : -1;
      const next = col >= 0 ? { row, col } : null;
      setHover((was) => ((next && was && next.row === was.row && next.col === was.col) || (!next && !was) ? was : next));
    };
    if (!view.requestAnimationFrame) return run();
    if (first) view.requestAnimationFrame(run);
  };
  const viewStart = (row) => rows.slice(0, row).reduce((n, r) => n + r.text.length + 1, 0);
  const caretRow = caret === null ? -1 : rowAtViewOffset(shown, Math.min(caret, shown.length));
  // underOf is the letters an error underlines on a shown row ({ from, to }), as badOf picks its tokens; null on a row with no error.
  const underOf = (row) => {
    const line = tokens[row];
    if (!line || !rows[row] || !at[rows[row].line + 1]) return null;
    const bad = badOf(line);
    let col = 0;
    let from = -1;
    let to = -1;
    line.forEach((t, j) => {
      if (bad.has(j)) [from, to] = [from < 0 ? col : from, col + t.text.length];
      col += t.text.length;
    });
    return from < 0 ? null : { from, to };
  };
  // The error popup shows while the pointer rests on its underline, else for the caret's own line while no suggestions show.
  const hoverUnder = live && hover ? underOf(hover.row) : null;
  const byPointer = Boolean(hoverUnder && hover.col >= hoverUnder.from && hover.col < hoverUnder.to);
  const wrongRow = !live ? undefined : byPointer ? hover.row : !open && caretRow >= 0 && caretRow < rows.length && at[rows[caretRow].line + 1] ? caretRow : undefined;
  // The tip is the key under the pointer, else (for the keyboard) the key the caret is in or just after while no suggestions show.
  const pointedAt = hover && rows[hover.row] && !byPointer ? textOffset(text, folds, viewStart(hover.row) + hover.col) : null;
  const tip = useMemo(() => {
    try {
      if (!read) return null;
      if (pointedAt !== null) {
        const got = yamlKeyAt(text, pointedAt, bundle, 0, read);
        return got && { ...got, row: hover.row, col: hover.col };
      }
      if (inside && !open && textCaret !== null && caretRow >= 0) {
        const got = yamlKeyAt(text, textCaret, bundle, 1, read);
        return got && { ...got, row: caretRow, col: rows[caretRow].text.match(/^\s*(?:-\s+)?/)[0].length };
      }
    } catch {
      // A tip is help only.
    }
    return null;
  }, [read, pointedAt, inside, open, textCaret, caretRow]);
  // The error popup stands under its line from the error's column, or over it when the caret's line (or the caret's tip) is below, so it never covers the caret's line or the suggestions under it.
  const wrongSpot = wrongRow === undefined ? null : spot(wrongRow, (underOf(wrongRow) || { from: rows[wrongRow].text.match(/^\s*/)[0].length }).from, caretRow > wrongRow || Boolean(tip && tip.row === wrongRow));
  const errorCount = errors.length + problems.length;
  const checkedNow = bundle && checked && checked.text === text;
  const edits = useMemo(() => (live && dirty ? changesOf(base, text) : 0), [live, dirty, base, text]);
  const popped = open || Boolean(tip) || wrongRow !== undefined;
  const badKey = JSON.stringify(at);
  // The gutter's numbers and fold buttons, like the colours, are drawn again only when the rows or the errors change.
  const gutterLines = useMemo(() => h("ol", { className: "ui-config-lines", "aria-hidden": "true", ref: gutter }, rows.map((r) => h("li", { key: r.line, "data-tone": at[r.line + 1] ? "bad" : undefined, title: at[r.line + 1] }, String(r.line + 1)))), [rows, badKey]);
  const foldMarks = useMemo(() => h("div", { className: "ui-config-folds", ref: marks }, rows.map((r) => (r.fold === "none" ? h("span", { key: r.line }) : h("button", { key: r.line, type: "button", tabIndex: -1, "aria-expanded": String(r.fold === "open"),
          "aria-label": (r.fold === "closed" ? "Show the " + r.hidden + (r.hidden === 1 ? " line" : " lines") + " under line " : "Fold the block at line ") + (r.line + 1),
          title: r.fold === "closed" ? "Show the " + r.hidden + " lines under this" : "Fold this block", onClick: () => fold(r.line, r.fold === "open") }, r.fold === "closed" ? "\u25b8" : "\u25be")))), [rows]);
  // The coloured lines are drawn again only when the text, the folds or the lines with errors change.
  const lit$ = useMemo(() => tokens.map((line, i) => {
    const bad = Boolean(at[rows[i].line + 1]);
    const fold = rows[i].fold === "closed" ? " \u22ef " + rows[i].hidden + (rows[i].hidden === 1 ? " line" : " lines") : "";
    return h(YamlLine, { key: i, first: !i, tokens: line, bad, fold, sign: line.map((t) => t.kind + "\u0000" + t.text).join("\u0001") });
  }), [tokens, badKey]);
  const plural = (n, one) => n + " " + one + (n === 1 ? "" : "s");
  const described = [errors.length ? id + "-errors" : "", blocked ? id + "-problems" : "", here && here.note ? id + "-here" : ""].filter(Boolean).join(" ") || undefined;
  const lineList = (list) => list.map((e, i) => h("li", { key: i }, e.line ? h(Fragment, null, h("button", { className: "ui-config-at", type: "button", onClick: () => jump(e.line) }, "Line " + e.line), " ") : null, e.detail));
  return h("section", { className: "ui-config", "aria-label": title }, editorHead(title, path, title === name,
    bundle && formOn ? h("div", { className: "ui-seg", role: "group", "aria-label": "Edit as" }, viewButton("form", "Form"), viewButton("yaml", "YAML")) : null, actions),
    note ? h("p", { className: "ui-config-note" }, note) : null,
    h("form", { className: "ui-config-form", method: "dialog", autoComplete: "off", "aria-label": "Edit " + what, "aria-busy": busyMark, onSubmit: save },
      top,
      unread && unread.text === text ? h("div", { className: "ui-box", "data-tone": "warn", role: "status" },
        "The form cannot show this text: ", unread.line ? "YAML stops reading at line " + unread.line : "it is not valid YAML", ". Mend it here, then switch to Form.") : null,
      showing === "form" ? h(DocumentForm, { id, name, text, bundle, values, keys: appKeys, icons, onText: setText }) : h("div", { className: "ui-config-edit" },
        gutterLines,
        // The fold buttons are for the mouse; the keys fold from the text area, so the buttons stay out of the tab order.
        live && foldMarks,
        // The colours are drawn under a text area whose own letters are clear, so typing, selecting and undo stay the browser's.
        // The measure is one run of ten letters, for the popups to find a place in the text.
        live && h("span", { className: "ui-config-measure", "aria-hidden": "true" }, "0000000000"),
        // A line with an error has its value (else its key) underlined.
        live && h("pre", { className: "ui-config-hl", "aria-hidden": "true", ref: lit }, lit$),
        h("textarea", { className: "ui-config-text", id: id + "-text", name: "text", rows: 16, wrap: "off", spellCheck: false, autoComplete: "off", autoCapitalize: "off", "aria-label": name,
          "aria-invalid": errors.length || blocked ? "true" : undefined, "aria-describedby": described, "aria-keyshortcuts": live ? "Control+/ Meta+/ Control+Alt+[ Control+Alt+]" : undefined, value: shown, ref: area,
          "aria-autocomplete": live && bundle ? "list" : undefined, "aria-controls": open ? id + "-hints" : undefined, "aria-activedescendant": open ? id + "-hint-" + chosen : undefined,
          onChange: typed, onKeyDown: keys, onSelect: bundle ? track : undefined, onKeyUp: bundle ? track : undefined, onClick: bundle ? track : undefined,
          onFocus: live ? () => setInside(true) : undefined, onBlur: live ? () => { setInside(false); setAsked(false); } : undefined,
          onMouseMove: live && bundle ? pointed : undefined, onMouseLeave: live ? () => setHover(null) : undefined, onScroll: scrolled }),
        // The suggestions stand under the word being typed; a press on one keeps the caret in the text.
        open ? h("div", { className: "ui-config-pop", style: spot(caretRow, Math.max(0, caret - (shown.lastIndexOf("\n", caret - 1) + 1) - here.word.length)) },
          h("ul", { className: "ui-config-hints", id: id + "-hints", role: "listbox", "aria-label": plural(offers.length, "suggestion") }, offers.map((sg, i) => h("li", { key: i, id: id + "-hint-" + i, className: "ui-config-hint", role: "option",
            "aria-selected": String(i === chosen), title: sg.description || undefined, onMouseDown: (e) => e.preventDefault(), onClick: () => pick(sg) },
            sg.swatch ? swatchOf(sg.swatch) : null, sg.icon ? glyphOf(sg.icon) : null, h("code", null, sg.label), sg.type ? h("span", { className: "ui-config-type" }, sg.type) : null))),
          offers[chosen].description ? h("p", { className: "ui-config-doc" }, offers[chosen].description) : null) : null,
        tip ? h("div", { className: "ui-config-tip", id: id + "-tip", role: "tooltip", style: spot(tip.row, tip.col) }, h("div", null, h("code", null, tip.key), tip.types.length ? h("span", { className: "ui-config-type" }, tip.types.join(" or ")) : null),
          tip.description ? h("p", null, tip.description) : null, tip.example ? h("p", null, "Example: ", h("code", null, tip.example)) : null) : null,
        // The error is read from the lists under the editor; the popup shows it where the line is.
        wrongSpot ? h("div", { className: "ui-config-tip", "data-tone": "bad", "aria-hidden": "true", style: wrongSpot }, at[rows[wrongRow].line + 1]) : null),
      // The caret's place in the schema is read out with the text area; the pointer's popup shows it.
      here && here.note ? h("p", { className: "ui-config-here ui-sr", id: id + "-here" }, h("code", null, here.note.path), here.note.types.length ? " · " + here.note.types.join(" or ") : null,
        here.note.description ? " · " + here.note.description : null, here.note.values.length ? [" · one of ", here.note.values.map((v, i) => h(Fragment, { key: i }, i ? ", " : null, h("code", null, v)))] : null) : null,
      blocked ? h("ul", { className: "ui-config-errors", id: id + "-problems", role: "status", "aria-label": "Problems" }, lineList(problems)) : null,
      errors.length ? h("ul", { className: "ui-config-errors", id: id + "-errors", role: "alert", "aria-label": "Not saved" }, lineList(errors)) : null,
      changed ? h("div", { className: "ui-box ui-config-changed", "data-tone": "warn", role: "alert" }, h("span", null, changed),
        h("div", { className: "ui-config-again" }, h("button", { className: "ui-btn", type: "submit", disabled: blocked || undefined }, "Save again"), h("button", { className: "ui-btn", type: "button", onClick: reload }, "Reload"))) : null,
      checkRefused ? h("div", { className: "ui-box", "data-tone": "warn", role: "status" }, checkRefused) : null,
      h("div", { className: "ui-config-acts" }, h("button", { className: "ui-btn", type: "submit", "data-variant": "primary", "aria-busy": busyMark, disabled: !onSave || saveOff || blocked || (live && errors.length > 0) || undefined, "aria-describedby": saveOff || (blocked ? id + "-problems" : undefined) }, "Save"),
        h("button", { className: "ui-btn", type: "button", disabled: !onReload || undefined, onClick: reload }, "Reload"),
        live ? h("button", { className: "ui-btn", type: "button", disabled: !dirty || busy || undefined, onClick: cancel }, "Cancel") : null,
        // The foot says what Save would do: wait for the errors to be fixed, or write the changes.
        live && errorCount ? h("span", { className: "ui-config-state" }, h("span", { className: "ui-pill", "data-tone": "bad" }, plural(errorCount, "error")), "Save waits until it is fixed") : null,
        live && !errorCount && dirty ? h("span", { className: "ui-config-state" }, (checkedNow && !checkRefused ? "no errors · " : "") + plural(edits, "change")) : null),
      after,
      said(problem)),
    children,
    dropping ? h(Dialog, { id: id + "-drop", title: "Drop your edits and load " + what + " again?", open: true, confirm: { label: "Reload", variant: "danger" }, onClose: () => setDropping(false), onConfirm: load }) : null);
}

// ConfigEditor is the Config file section of a Settings page, as "ui/config-editor" draws it: the app's config.yaml from mankit's config door in the YamlEditor.
// It reads GET /api/config itself unless file (its data) or problem (the detail of its failure) is given. Save sends PUT /api/config with {text, version} through serve's gate, the way a switch posts:
// the Question asks in the kit's Dialog, never remembered; a refusal (400) lists each problem at its at[].line and marks the line number; 409 changed (the file moved on, or a yes that came too late)
// shows its detail with Save again and Reload; any other problem shows its detail. A saved file is drawn from the answer and handed to onSaved. Reload reads the file again, asking first when the text was edited.
// errors and changed (its detail) draw a refused save, as the Go partial's cases do. file, problem, errors and changed are read once, when the section mounts.
// When GET /api/commands says config apply is CLI only (commands, when given, is that answer's data), Save is disabled and a line says to run it in a terminal with the app's command; the text stays readable.
// config.yaml is headerless, so its schema is asked by kind (default Config, in the version the app writes) at the app's schema route, as the YamlEditor asks any document.
export function ConfigEditor({ id = "config-file", kind = "Config", file: given, problem: failed, errors = [], changed = "", onSaved, commands }) {
  const [file, setFile] = useState(given || null);
  const [problem, setProblem] = useState(failed || "");
  const gate = useGate(id + "-ask");
  const cli = useCliOnly(commands, true);
  const applyOnly = cli.commands.includes("config apply");
  const show = (got) => {
    setFile(got.file || null);
    setProblem(got.problem || "");
    return got.file ? { text: got.file.text } : undefined;
  };
  const read = async () => show(await readConfig());
  useEffect(() => {
    if (!given && !failed) read();
  }, []);
  if (!file) {
    return h("section", { className: "ui-config", "aria-label": "Config file" }, editorHead("Config file"),
      problem ? h(Fragment, null, h("div", { className: "ui-box", "data-tone": "bad", role: "alert" }, problem),
        h("div", { className: "ui-config-acts" }, h("button", { className: "ui-btn", type: "button", onClick: read }, "Reload"))) : h(Skeleton, { shape: "rows", lines: 6 }));
  }
  // The gate answers through its callbacks, after its Question when it asks one, so the save's answer waits for them.
  const save = (text) => new Promise((resolve) => gate.send({ key: "save", cliOnly: () => cli.refuse("config apply"), url: "/api/config", method: "PUT", body: JSON.stringify({ text, version: file.version }),
    label: "Save the config file", name: "config.yaml", cancelled: () => resolve(),
    refused: (got) => {
      if (got.status === 409 && got.errors[0] && got.errors[0].reason === "changed") resolve({ changed: got.problem });
      else if (got.status === 400 && got.errors.length) resolve({ errors: got.errors });
      else resolve({ problem: got.problem });
      return true;
    },
    done: (saved) => {
      setFile(saved);
      if (onSaved) onSaved(saved);
      resolve({ text: saved.text });
    } }));
  return h(YamlEditor, { id, title: "Config file", path: file.path, name: "config.yaml", what: "the config file", text: file.text, kind, errors, changed,
    onSave: save, onReload: read, busy: !!gate.busy, saveOff: applyOnly ? id + "-cli" : undefined,
    note: h(Fragment, null, "Secret values show as ", h("code", null, file.hidden), ". Leave one as it is and its value is kept; type over it to change it."),
    top: h(Fragment, null, h("noscript", null, h("p", { className: "ui-config-note" }, "Saving the config file needs JavaScript.")), h("input", { type: "hidden", name: "version", value: file.version })),
    after: applyOnly ? h(CliOnly, { id: id + "-cli", cli, cmd: "config apply" }) : null }, gate.dialog);
}

// LicenseBadge is license show's word, Free, Trial or Licensed, in the warn colour when the answer warns (ADR-L3).
export function LicenseBadge({ state, warn }) {
  return h("span", { className: "ui-pill ui-license-badge", "data-tone": warn ? "warn" : undefined }, badgeWords[state] || state);
}

// LicensePanel is the License panel of the top bar, from the License section's parts: the badge, license show's sentence as given, the add-license part, the app's buttons and the features.
// commands is as the License section's.
export function LicensePanel({ show = {}, add, actions = [], commands }) {
  const cli = useCliOnly(commands, !!add);
  const { state, warn, sentence, features = [], counts } = show;
  return h("div", { className: "ui-license-panel", "data-state": state },
    h("div", { className: "ui-license-top" }, h("b", { className: "ui-pop-title" }, "License"), h(LicenseBadge, { state, warn })),
    sentence ? h("p", { className: "ui-license-sentence" }, sentence) : null,
    add || actions.length ? h("div", { className: "ui-license-acts" }, add ? h(LicenseAdd, { id: "license-add-panel", ...add, commands: cli.data }) : null, actions.map((a) => h(Button, { key: a.label, ...a }))) : null,
    features.length ? h(LicenseFeatures, { features, counts }) : null);
}

// LicenseLight is the license badge of the top bar: license show's word as a link to href (the app's Settings page) that opens the License panel.
export function LicenseLight({ id = "license", href = "#", show = {}, add, actions, open: initial = false, commands }) {
  const { open, box, btn, onKeyDown, toggle, space } = usePop(initial);
  return h("div", { className: "ui-light ui-license-light", ref: box, onKeyDown },
    h("a", { className: "ui-light-btn", href, ref: btn, role: "button", "aria-controls": id + "-pop", "aria-expanded": String(open), "aria-haspopup": "dialog", title: "License", onClick: toggle, onKeyDown: space },
      h("span", { className: "ui-sr" }, "License: "), h(LicenseBadge, { state: show.state, warn: show.warn }), show.sentence ? h("span", { className: "ui-sr" }, ". " + show.sentence) : null),
    h("div", { className: "ui-pop ui-license-pop", id: id + "-pop", role: "dialog", "aria-label": "License", tabIndex: -1, hidden: !open, ref: (el) => { if (el && open && !el.contains(document.activeElement)) el.focus(); } },
      h(LicensePanel, { show, add, actions, commands })));
}

export function Drawer({ id, title, open, onClose, children }) {
  return h("dialog", { className: "ui-drawer", id, "aria-labelledby": id + "-title", ref: useModal(open, onClose) },
    h("div", { className: "ui-drawer-head" }, h("h2", { className: "ui-dialog-title", id: id + "-title" }, title),
      h("form", { method: "dialog" }, h("button", { className: "ui-iconbtn", type: "submit", "aria-label": "Close" }, h(Icon, { name: "close" })))),
    children);
}

// usePop is a top-bar popover's state: Escape, a click outside or focus leaving closes it, and onClose runs on every close.
function usePop(initial, onClose) {
  const [open, setOpen] = useState(initial);
  const box = useRef(null);
  const btn = useRef(null);
  const close = (back) => { setOpen(false); if (onClose) onClose(); if (back && btn.current) btn.current.focus(); };
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (box.current && !box.current.contains(e.target) && !e.target.closest("dialog")) close(false); };
    document.addEventListener("click", away);
    document.addEventListener("focusin", away);
    return () => { document.removeEventListener("click", away); document.removeEventListener("focusin", away); };
  }, [open]);
  const onKeyDown = (e) => { if (e.key === "Escape" && open && !e.target.closest("dialog")) { e.preventDefault(); close(true); } };
  // The link is a button that opens the popover: a click or Enter, and Space as a button answers it.
  const toggle = (e) => { e.preventDefault(); open ? close(true) : setOpen(true); };
  const space = (e) => { if (e.key === " ") toggle(e); };
  return { open, close, box, btn, onKeyDown, toggle, space };
}

// Light is a status light for the top bar: a dot, an icon and a word that opens a popover with the facts and an
// Actions menu. Escape, a click outside or focus leaving closes it. An action links (href), runs onSelect, opens
// the dialog of id opens, or asks once more inside the popover (confirm: a form to action, or onConfirm).
export function Light({ id, tone: t, icon, label, href = "#", title, text, details = [], actions = [], open: initial = false, children }) {
  const [step, setStep] = useState(-1);
  const { open, close, box, btn, onKeyDown, toggle, space } = usePop(initial, () => setStep(-1));
  const pick = (a, i) => {
    if (a.confirm) return setStep(i);
    if (a.opens) { const d = document.getElementById(a.opens); if (d && d.showModal && !d.open) d.showModal(); }
    if (a.onSelect) a.onSelect();
  };
  const item = (a, i) => a.href
    ? h("a", { key: i, className: "ui-menu-item", href: a.href, "data-variant": a.variant }, a.label)
    : h("button", { key: i, className: "ui-menu-item", type: "button", "data-variant": a.variant, "aria-haspopup": a.opens ? "dialog" : undefined, "aria-expanded": a.confirm ? String(step === i) : undefined, onClick: () => pick(a, i) }, a.label);
  const c = step >= 0 ? actions[step].confirm : null;
  return h("div", { className: "ui-light", id, ref: box, onKeyDown },
    h("a", { className: "ui-light-btn", href, ref: btn, role: "button", "aria-controls": id + "-pop", "aria-expanded": String(open), "aria-haspopup": "dialog", title, onClick: toggle, onKeyDown: space },
      h("span", { className: "ui-dot", "data-tone": t || "none" }), icon ? h(Icon, { name: icon }) : null, h("span", { className: "ui-light-word" }, label), title ? h("span", { className: "ui-sr" }, ": " + title) : null),
    h("div", { className: "ui-pop", id: id + "-pop", role: "dialog", "aria-labelledby": id + "-pop-title", tabIndex: -1, hidden: !open, ref: (el) => { if (el && open && !el.contains(document.activeElement)) el.focus(); } },
      h("b", { className: "ui-pop-title", id: id + "-pop-title" }, title || label),
      text ? h("p", { className: "ui-pop-text" }, text) : null,
      details.length ? h("dl", { className: "ui-kv" }, details.map((d) => h(Fragment, { key: d.label }, h("dt", null, d.label), h("dd", null, d.value)))) : null,
      actions.length ? h("details", { className: "ui-menu" }, h("summary", { className: "ui-btn", "data-size": "sm" }, "Actions"), h("div", { className: "ui-menu-list" }, actions.map(item))) : null,
      c ? h("form", { className: "ui-pop-step", method: c.action ? "post" : undefined, action: c.action, onSubmit: c.onConfirm ? (e) => { e.preventDefault(); c.onConfirm(); close(true); } : undefined },
        h("p", null, c.text), (c.hidden || []).map((f) => h("input", { key: f.name, type: "hidden", name: f.name, value: f.value })),
        h("div", { className: "ui-dialog-acts" }, h("button", { className: "ui-btn", type: "button", "data-size": "sm", autoFocus: true, onClick: () => setStep(-1) }, "Cancel"),
          h("button", { className: "ui-btn", type: "submit", "data-variant": actions[step].variant, "data-size": "sm" }, c.label))) : null),
    children);
}

// The shell. Theme follows the system; ThemeToggle switches and remembers it, the same key kit.js uses.
export function ThemeToggle() {
  const flip = () => {
    const root = document.documentElement;
    let cur = root.getAttribute("data-theme");
    if (!cur) cur = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    const next = cur === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    try { localStorage.setItem("ui-kit.theme", next); } catch (e) { /* storage blocked: the switch still works for this page */ }
  };
  return h("button", { className: "ui-iconbtn", type: "button", "aria-label": "Switch light or dark theme", title: "Switch light or dark theme", onClick: flip }, h(Icon, { name: "theme" }));
}

export function Bar({ app, sub, href = "/", pages = [], apps, status = [], license, lights = [], actions = [], noTheme, children }) {
  return h("header", { className: "ui-bar ui-gutter" }, h("div", { className: "ui-wrap" },
    apps && apps.length
      ? h("details", { className: "ui-apps" }, h("summary", { className: "ui-brand" }, app, sub ? h(Fragment, null, " ", h("small", null, sub)) : null),
        h("nav", { className: "ui-apps-menu", "aria-label": "Apps" }, apps.map((a) => h("a", { key: a.href, href: a.href, "aria-current": a.current ? "page" : undefined }, a.label))))
      : h("a", { className: "ui-brand", href }, app, sub ? h(Fragment, null, " ", h("small", null, sub)) : null),
    pages.length ? h("nav", { className: "ui-nav", "aria-label": "Pages" }, pages.map((p) => h("a", { key: p.href, href: p.href, "aria-current": p.current ? "page" : undefined }, p.label, p.count ? h(Fragment, null, " ", h(Count, p.count)) : null))) : null,
    h("div", { className: "ui-bar-end" },
      status.map((s) => h("span", { key: s.label, className: "ui-status", title: s.label }, h("span", { className: "ui-dot", "data-tone": s.tone || "none" }), h("span", { className: "ui-status-word" }, s.label))),
      license ? h(LicenseLight, license) : null, lights.map((l) => h(Light, { key: l.id, ...l })), children,
      actions.map((a, i) => h(BarAction, { key: a.action + " " + i, ...a })), noTheme ? null : h(ThemeToggle))));
}

// BarAction is one action of the page in the top bar: its button submits a form to action, in target when set.
export function BarAction({ button, action, target, count }) {
  return h("form", { className: "ui-bar-action", method: "post", action, target: target || undefined, rel: target ? "noopener" : undefined },
    h(Button, { ...button, type: "submit" }), count ? h(Count, count) : null);
}

export function PageHeader({ crumb, title, lede, actions = [] }) {
  return h("div", { className: "ui-head" },
    crumb && crumb.length ? h(Crumb, { items: crumb }) : null,
    h("div", { className: "ui-head-text" }, h("h1", null, title), lede ? h("p", { className: "ui-lede" }, lede) : null),
    actions.length ? h("div", { className: "ui-actions" }, actions.map((a) => h(Button, { key: a.label, ...a }))) : null);
}

// PreviewBanner draws nothing for a released build; any other build says so above the top bar.
export function PreviewBanner({ version, branch, commit, dirty, released }) {
  if (released) return null;
  const facts = (branch ? ` · branch ${branch}` : "") + (commit ? ` · ${commit}` : "") + " · not a release" + (dirty ? " · uncommitted changes" : "");
  return h("div", { className: "ui-preview-banner", role: "note", "aria-label": "Preview build", title: "PREVIEW" + facts + (version ? ` · version ${version}` : "") },
    h("span", { className: "ui-preview-banner-text" }, h("b", null, "PREVIEW"), facts));
}

export function Footer({ version, versionHref, branch, fresh, links = [] }) {
  return h("footer", { className: "ui-footer ui-gutter" }, h("div", { className: "ui-wrap" },
    version ? (versionHref ? h("a", { className: "ui-num", href: versionHref }, version) : h("span", { className: "ui-num" }, version)) : null,
    branch ? h("span", { className: "ui-branch" }, "on ", h("b", null, branch)) : null,
    fresh && fresh.label ? h("span", { className: "ui-status" }, h("span", { className: "ui-dot", "data-tone": fresh.tone || "none" }), fresh.label) : null,
    links.length ? h("span", { className: "ui-footer-end" }, links.map((l) => h("a", { key: l.href, href: l.href }, l.label))) : null));
}

export function Rail({ groups = [] }) {
  return h("nav", { className: "ui-rail", "aria-label": "All pages" }, groups.map((g, i) => h(Fragment, { key: i },
    g.label ? h("span", { className: "ui-label" }, g.label) : null,
    g.links.map((l) => h("a", { key: l.href + l.label, href: l.href, "aria-current": l.current ? "page" : undefined }, l.label, l.count ? h(Count, l.count) : null)))));
}

// Shell draws the frame inside the app's root; the app puts class "ui-page" on <body> once.
export function Shell({ build, bar, rail, header, notice, footer, wide, children }) {
  return h(Fragment, null,
    build ? h(PreviewBanner, build) : null,
    h(Bar, bar),
    h("div", { className: "ui-body", "data-rail": rail ? "" : undefined },
      rail ? h(Rail, { groups: rail }) : null,
      h("main", { className: "ui-main ui-gutter", id: "main" }, h("div", { className: "ui-wrap", style: wide ? { maxWidth: "none" } : undefined },
        header && header.title ? h(PageHeader, header) : null, notice ? h(Notice, notice) : null, children))),
    footer ? h(Footer, footer) : null);
}
