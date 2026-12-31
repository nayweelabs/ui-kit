// Thin React wrappers over the kit's classes. Plain ES modules with createElement, so consumers need no build step;
// types are in index.d.ts. Each wrapper draws the same markup as the Go partial of the same name; kit.css does the rest.
import { Component, createElement as h, Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Button, Dialog, editorHead, problemOf, said, useModal } from "./parts.js";
import { fetchCheck, fetchSchema, YamlEditor } from "./yaml-editor.js";
import { clock, EventsConsole, eventRow, fetchJSON, logRow, openStream, traceOf } from "./events-console.js";

export { Button, Dialog };
export { fetchCheck, fetchSchema, YamlEditor };
export { EventsConsole, eventRow, fetchJSON, logRow, openStream };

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
  question: [["circle", { cx: 8, cy: 8, r: 6.3, strokeWidth: 1.4 }], ["path", { d: "M6.2 6.3a1.9 1.9 0 1 1 2.6 1.8c-.5.2-.8.6-.8 1.1v.3M8 11.4v.2", strokeWidth: 1.5 }]],
  error: [["circle", { cx: 8, cy: 8, r: 6.3, strokeWidth: 1.4 }], ["path", { d: "M8 4.6v4M8 11.2v.2", strokeWidth: 1.6 }]],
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

export function ErrorBox({ title, cause, command }) {
  return h("div", { className: "ui-box", "data-tone": "bad", role: "alert" },
    h(Icon, { name: "alert" }), h("b", { className: "ui-box-title" }, title),
    cause ? h("p", null, cause) : null, command ? h("code", { className: "ui-cmd" }, command) : null);
}

const noticeWords = { question: "Question", success: "Success", info: "Info", warning: "Warning", error: "Error" };
const noticeIcons = { question: "question", success: "check", info: "info", warning: "alert", error: "error" };
// noticeLook is the meaning a notice is drawn as: its own when the kit has a look for it, else the meaning it was shown as (notice.shown's shownAs) when the kit has a look for that, else warning; notice.go's Look says the same.
const noticeLook = (meaning, shownAs) => (Object.hasOwn(noticeWords, meaning) ? meaning : Object.hasOwn(noticeWords, shownAs) ? shownAs : "warning");
const placeText = (p) => [p.file, p.document ? "document " + p.document : "", p.line ? "line " + p.line : "", p.path].filter(Boolean).join(" · ");

// noticeFacts is the lines of a notice's Technical details, as notice.go's Facts gives them.
function noticeFacts({ meaning, shownAs, details, traceparent }) {
  const f = [];
  const add = (label, value) => { if (value) f.push({ label, value }); };
  if (meaning && noticeLook(meaning, shownAs) !== meaning) add("Meaning", meaning);
  if (details) {
    add("Type", details.type);
    add("Reason", details.reason);
    add("Detail", details.detail);
    for (const p of details.at || []) add("Where", placeText(p));
  }
  add("Trace id", traceOf(traceparent));
  return f;
}

// technicalDetails is a notice's closed Technical details part, its facts and Copy; none when there is nothing technical.
function technicalDetails(facts) {
  if (!facts.length) return null;
  const copy = facts.map((f) => f.label + ": " + f.value).join("\n");
  return h("details", { className: "ui-notice-details" }, h("summary", null, "Technical details"),
    h("dl", { className: "ui-notice-facts" }, facts.map((f, i) => h("div", { key: i }, h("dt", null, f.label), h("dd", null, f.value)))),
    h("button", { className: "ui-btn", type: "button", "data-size": "sm", "data-ui-copy": copy, onClick: () => navigator.clipboard && navigator.clipboard.writeText(copy) }, "Copy"));
}

// live false draws a notice with no live role, for a message already told, such as one in the notification center.
export function Notice({ tone: t = "info", meaning, shownAs, title, text, link, details, traceparent, actions = [], onClose, live = true }) {
  const look = meaning ? noticeLook(meaning, shownAs) : undefined;
  const head = look
    ? [h(Icon, { key: "i", name: noticeIcons[look] }), h("b", { key: "t", className: "ui-box-title" }, h("span", { className: "ui-notice-word" }, noticeWords[look]), " ", title)]
    : [h(Icon, { key: "i", name: t === "good" ? "check" : t === "warn" ? "alert" : "info" }), h("b", { key: "t", className: "ui-box-title" }, title)];
  const role = !live ? undefined : look === "error" ? "alert" : "status";
  return h("div", look ? { className: "ui-box ui-notice", "data-meaning": look, role } : { className: "ui-box", "data-tone": t, role },
    ...head,
    text || link ? h("p", null, text, link ? h(Fragment, null, " ", h("a", { href: link.href }, link.label)) : null) : null,
    actions.length ? h("div", { className: "ui-notice-acts" }, actions.map((a, i) => h(Button, { key: i, ...a }))) : null,
    technicalDetails(noticeFacts({ meaning, shownAs, details, traceparent })),
    onClose ? h("button", { className: "ui-notice-close", type: "button", "aria-label": "Close", onClick: onClose }, h(Icon, { name: "close" })) : null);
}

// seconds is a Go duration of hours, minutes and seconds, such as 10s or 1m30s, in seconds; 0 when it is none (the contract has no unit below a second, so ms is not read as minutes).
const seconds = (d) => {
  const parts = [...String(d || "").matchAll(/(\d+(?:\.\d+)?)(h|m(?!s)|s)/g)];
  return parts.reduce((n, [, v, u]) => n + Number(v) * (u === "h" ? 3600 : u === "m" ? 60 : 1), 0);
};

// shownNotice is a notice.shown event as a Notice's props: the contract's text is the notice's title.
const shownNotice = (e, more) => ({ meaning: e.data.meaning, shownAs: e.data.shownAs, title: e.data.text, details: e.data.details, traceparent: e.traceparent, ...more });

// toastPlaces are mankit/v5 app-config's place words; a word the kit does not know is drawn at bottom-right, the default place.
const toastPlaces = ["center", "top-center", "top-right", "bottom-right", "bottom-left"];
const placeNames = { center: "center", "top-center": "top center", "top-right": "top right", "bottom-right": "bottom right", "bottom-left": "bottom left" };

// noClose marks the kit's own outage error, which has no Close; a Symbol, so no page can set it.
const noClose = Symbol("no close");

// actionSeconds is the least a toast with an action stays: 20 s, borrowed from the 20 s WCAG 2.2.1 gives a user to extend a time limit; the hover/focus hold stops the time while the user is on the toast.
const actionSeconds = 20;

// actions are the page's own buttons for this toast; a click runs the button's onClick and then closes the toast, as Close does, also when onClick throws.
function Toast({ event, actions = [], onLeave }) {
  // The timer calls the onLeave of the latest render, so an app's onLeave over its own state sees the state as it is now.
  const onLeaveNow = useRef(onLeave);
  onLeaveNow.current = onLeave;
  const leave = () => onLeaveNow.current && onLeaveNow.current(event);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const own = event.data.kind === "toast" ? seconds(event.data.time) : 0;
  // A toast with an action uses the longer of its own time and actionSeconds; with no time it stays until closed, as before.
  const s = own && actions.length ? Math.max(own, actionSeconds) : own;
  // The time holds while the pointer is on the toast or focus is in it, and starts again when both leave (WCAG 2.2.1).
  const held = hover || focus;
  // Actions that arrive or go after the toast is drawn start its time again in full, also when they leave its length as it was.
  const acted = actions.length > 0;
  useEffect(() => {
    if (!s || held) return undefined;
    const timer = setTimeout(leave, s * 1000);
    return () => clearTimeout(timer);
  }, [event.id, s, held, acted]);
  // back is the element that had the focus before it came into the toast (focus from outside the page, as after an app switch, keeps it); a toast that goes with the focus in it (an action or Close) gives it back, if it is still in the page.
  const back = useRef(null);
  const inside = useRef(false);
  useLayoutEffect(() => () => { if (inside.current && back.current && back.current.isConnected) back.current.focus(); }, []);
  return h("div", { className: "ui-toast", onMouseEnter: () => setHover(true), onMouseLeave: () => setHover(false),
    onFocus: (e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) back.current = e.relatedTarget; inside.current = true; setFocus(true); },
    onBlur: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) { inside.current = false; setFocus(false); } } },
  h(Notice, shownNotice(event, { actions: actions.map((a) => ({ ...a, onClick: (ev) => { try { if (a.onClick) a.onClick(ev); } finally { leave(); } } })),
    onClose: event[noClose] ? undefined : leave, live: noticeLook(event.data.meaning, event.data.shownAs) === "error" })));
}

// Toasts draws the messages the server showed, as mankit/v5 notice.shown events, one stack per place word, in the order given.
// Every place's stack is in the page from the start, empty, so a screen reader hears a toast as it arrives (polite; an error is an alert).
// A toast leaves after its time; a standard stays until closed, and the kit's own outage error has no Close. Kind question is the Confirm dialog's and is not drawn here,
// whatever its meaning: settings that give a question's kind to a message without a question payload lose it (mankit refuses such settings).
// actions are the page's buttons by trace id (a traceparent's 32 hex digits), drawn on the toast of the event with that trace; they never go over the wire.
export function Toasts({ events = [], actions = {}, onLeave, label = "Messages" }) {
  const places = new Map(toastPlaces.map((p) => [p, []]));
  for (const e of events) {
    if (e.data.kind === "question") continue;
    places.get(places.has(e.data.place) ? e.data.place : "bottom-right").push(e);
  }
  return h(Fragment, null, [...places].map(([place, list]) =>
    h("div", { key: place, className: "ui-toasts", "data-place": place, role: "region", "aria-live": "polite", "aria-label": label + ", " + placeNames[place] },
      list.map((e) => {
        const trace = traceOf(e.traceparent);
        return h(Toast, { key: e.id, event: e, actions: trace && Object.hasOwn(actions, trace) ? actions[trace] : undefined, onLeave });
      }))));
}

// NotificationCenter is the bell's one list of the messages the server showed (mankit/v5 notice-list's data), in the order given, which the contract makes newest first; no tabs.
// Its messages were told already, so none of them is a live region.
export function NotificationCenter({ events = [], title = "Notifications", empty = { title: "No messages yet.", text: "Messages the board shows you are listed here." } }) {
  const bad = events.some((e) => noticeLook(e.data.meaning, e.data.shownAs) === "error");
  return h("section", { className: "ui-notify-center", "aria-label": title },
    h("div", { className: "ui-notify-head" }, h("h2", null, title), h(Count, { n: events.length, tone: bad ? "bad" : undefined })),
    events.length
      ? h("ol", { className: "ui-notify-list" }, events.map((e) => h("li", { key: e.id },
        h(Notice, shownNotice(e, { live: false })), e.time ? h("time", { className: "ui-notify-time", dateTime: e.time }, clock(e.time)) : null)))
      : h(Empty, { ...empty, small: false }));
}

// newTrace is a fresh W3C traceparent, sent with a page's message so the event that comes back, its log line and its Technical details carry the same trace id.
const hexOf = (n) => [...globalThis.crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const newTrace = () => "00-" + hexOf(16) + "-" + hexOf(8) + "-01";

// lasted is a time in milliseconds as a Go duration of whole seconds, such as 2m5s.
const lasted = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  return (hh ? hh + "h" : "") + (mm ? mm + "m" : "") + (ss || (!hh && !mm) ? ss + "s" : "");
};

// Asked draws a page question the server asked (mankit/v5 notice.asked) as the kit's dialog at its place, one button per choice in the order given, and under them its details,
// type, reason, detail, places and trace id, in the closed Technical details a Notice has, so the dialog's focus lands on a choice (with no name box, the suggested choice unless it is danger, else the cancel choice unless it is danger, else the first that is not danger;
// a question with no choices, or only danger ones, opens on its title); Escape closes it with no choice.
// page is ask()'s page-side options: name puts "Type <name> to go ahead" above the choices, where it takes the focus, and keeps every choice but cancel off until it matches
// (with no cancel among the choices, only Escape closes it before then);
// remember puts a box with that label under the choices, and onPick gets whether it was ticked; what is the exact change, a line under the question.
// variants is each choice's page-side variant by value: a danger choice is drawn red. suggested is the page-side value of the choice Enter takes (contracts question/v2):
// the choice it names, else, when it is not set or names none of the choices, the last choice, is primary unless it is danger and is the one Enter in the name box picks.
function Asked({ id, event, page = {}, variants = Object.create(null), suggested, onPick }) {
  const d = event.data;
  const choices = d.choices || [];
  const sug = suggested == null ? -1 : choices.findIndex((c) => c.value === suggested);
  const go = sug >= 0 ? sug : choices.length - 1;
  const [typed, setTyped] = useState("");
  const [ticked, setTicked] = useState(false);
  const named = !page.name || typed.trim() === page.name;
  // keyHere is whether a key went down fresh in the dialog. Until one does, Enter and Space pick nothing: a repeat (e.repeat) is the key held from before the dialog opened,
  // so only one pressed again, or after any fresh key, answers. A browser presses a button on Space's keyup, so spaceHere is whether this Space went down fresh in the dialog,
  // and the keyup of any other Space is stopped. Escape answers the question alone (null) and bubbles no further, so no bubbling page or window listener sees it.
  const keyHere = useRef(false);
  const spaceHere = useRef(false);
  const guard = (e) => {
    if (!e.repeat) keyHere.current = true;
    if (e.key === " " && !e.repeat) spaceHere.current = true;
    if ((e.key === "Enter" || e.key === " ") && !keyHere.current) { e.preventDefault(); e.stopPropagation(); }
  };
  // Until a key goes down fresh in the dialog, an Enter's keypress and keyup are stopped before the page sees them: the keypress of the Enter that opened the question would press the focused choice.
  useLayoutEffect(() => {
    const hold = (e) => { if (e.key === "Enter" && !keyHere.current) { e.preventDefault(); e.stopPropagation(); } };
    window.addEventListener("keypress", hold, true);
    window.addEventListener("keyup", hold, true);
    return () => { window.removeEventListener("keypress", hold, true); window.removeEventListener("keyup", hold, true); };
  }, []);
  // With no name box the dialog opens on the suggested choice if one is named and is not danger, else on the cancel choice if one is given and is not danger,
  // else the first choice that is not danger, else on its title (no choices, or every choice is danger), never on the dialog itself, which takes no tabIndex;
  // so one fresh Enter never lands on a danger choice and Tab still reaches the choices. With a name box it opens on the name box. It is set here, not left to the browser's first focus.
  const box = useRef(null);
  const modal = useModal(true, () => onPick(null, false));
  useLayoutEffect(() => {
    if (!box.current) return;
    if (page.name) { box.current.querySelector(".ui-field input").focus(); return; }
    const safe = (c) => variants[c.value] !== "danger";
    const at = sug >= 0 && safe(choices[sug]) ? sug : choices.findIndex((c) => c.value === page.cancel && safe(c));
    const i = at >= 0 ? at : choices.findIndex(safe);
    box.current.querySelector(i >= 0 ? `.ui-dialog-acts [data-choice="${i}"]` : ".ui-dialog-title").focus();
  }, []);
  // Asked closes its dialog before it goes, so the browser gives the focus back to where it was; its close event is let go first, so the close answers nothing.
  useLayoutEffect(() => {
    const el = box.current;
    return () => { if (el && el.open && el.close) { el.onclose = null; el.close(); } };
  }, []);
  // A browser presses a focused button on Space's keyup unless that keyup's default is prevented, so stopping it here is what keeps the Space from before the dialog from answering.
  const guardUp = (e) => {
    if (e.key !== " ") return;
    if (!spaceHere.current) { e.preventDefault(); e.stopPropagation(); }
    spaceHere.current = false;
  };
  const keys = (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onPick(null, false); return; }
    // Enter on a choice presses it here, so every browser presses it once and only when the guard let it through.
    if (e.key === "Enter" && e.target.tagName === "BUTTON") { e.preventDefault(); e.target.click(); }
  };
  // Enter in the name box picks the suggested choice, else the last, as a form's confirm button would, once the name matches; it is primary unless it is danger.
  const enter = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (named && choices[go]) onPick(choices[go].value, ticked);
  };
  return h("dialog", { className: "ui-dialog", id, "data-place": d.place, "aria-labelledby": id + "-title",
    "aria-describedby": page.what ? id + "-what" : undefined, ref: (el) => { box.current = el; modal(el); }, onKeyDownCapture: guard, onKeyUpCapture: guardUp, onKeyDown: keys },
    h("div", null,
      h("h2", { className: "ui-dialog-title", id: id + "-title", tabIndex: -1 }, d.text),
      page.what ? h("p", { className: "ui-dialog-text", id: id + "-what" }, page.what) : null,
      page.name ? h("div", { className: "ui-field" }, h("label", { htmlFor: id + "-name" }, "Type ", h("code", null, page.name), " to go ahead"),
        h("div", { className: "ui-input" }, h("input", { id: id + "-name", value: typed, onChange: (e) => setTyped(e.target.value), onKeyDown: enter, autoComplete: "off", spellCheck: false, autoCapitalize: "off" }))) : null,
      h("div", { className: "ui-dialog-acts" }, choices.map((c, i) => h(Button, { key: c.value, label: c.label, value: c.value, "data-choice": i, variant: variants[c.value] || (i === go ? "primary" : undefined),
        disabled: !named && c.value !== page.cancel, onClick: () => onPick(c.value, ticked) }))),
      page.remember ? h("label", { className: "ui-check" }, h("input", { type: "checkbox", checked: ticked, onChange: (e) => setTicked(e.target.checked) }), h("span", null, page.remember)) : null,
      technicalDetails(noticeFacts({ details: d.details, traceparent: event.traceparent }))));
}

// keptMost bounds kept: past it the oldest message's actions are dropped, for messages whose toast never leaves (one never shown, or a page with no onLeave).
const keptMost = 50;
// askWait is how long ask() waits, once the module took the question, for the notice.asked that draws it; past it the question settles as not asked.
const askWait = 10000;
// bodyWait is how long a message's answer body is read, once its POST was taken; past it the message counts as sent, with no notice.shown.
const bodyWait = 10000;
// retryFirst and retryMost are the waits of the retry of a lost message while the server answers: 2 s, doubling to 16 s, then 30 s (D69).
const retryFirst = 2000, retryMost = 30000;
// refusal is the Error a refused POST rejects with: the problem's words, its type as code (undefined with no problem body) and the HTTP status.
const refusal = (res, answer) => {
  const p = answer && answer.errors && answer.errors[0];
  return Object.assign(new Error(problemOf(res, answer)), { name: "NoticeRefusal", code: (p && p.type) || undefined, status: res.status });
};

// useNotices lets a page tell its own messages through mankit's notice module (POST url, mankit/v5 notice-send), so the page holds no map or defaults (D458-D460).
// answers is the product's own word on whether its server answers, as its status dot shows it. events are the product's notice.shown and notice.asked events, as given to Toasts.
// Every message and question goes through one queue, sent in order, each to the url it was queued with, so a message queued before the page moved on never goes to its new url.
// While the server does not answer, notify() waits in the bell (waiting) and is sent once it answers;
// a message whose POST does not reach the server goes back to wait, and only a refusal rejects it. ask() is not asked then; toasts shows the kit's outage error, which stays until the server answers.
// Once it answers again, one info message is sent with from, to and how long in its Technical details, so the server logs the outage.
// url left out (or undefined) is the default, /api/notices; only null or "" is none: nothing is POSTed, so notify() resolves with nothing and ask() is not asked,
// and the outage info is shown only here, as a toast and in waiting, the newest only, until a url is given.
// notify() and ask() after the page went away settle at once, as nothing is sent then.
export function useNotices({ answers, events = [], onLeave, name = "app", url = "/api/notices", label }) {
  const [, setTick] = useState(0);
  const redraw = () => setTick((n) => n + 1);
  const now = useRef(answers);
  const down = useRef(answers ? null : new Date());
  const queue = useRef([]);
  const asks = useRef(new Map());
  // kept is notify()'s actions by trace id, held in the page until the toast with that trace leaves, one of them is clicked, the module refuses the message,
  // or keptMost newer messages with actions push it out.
  const kept = useRef(new Map());
  // local is the kit's own outage info shown with no url, never sent: the newest only, as a notice.shown, with whether its toast is still up; dropped once a url is given.
  const local = useRef([]);
  // askingNow is the last asking handed out, so it is a new array only when the questions waited on change.
  const askingNow = useRef([]);
  const flushing = useRef(false);
  const again = useRef(false);
  const retry = useRef(null);
  const wait = useRef(retryFirst);
  const gone = useRef(false);
  const stopRetry = () => { clearTimeout(retry.current); retry.current = null; };
  const leaveNow = useRef(onLeave);
  leaveNow.current = onLeave;
  // seen is the latest events, for the timers and the flush, which outlive the render that started them.
  const seen = useRef(events);
  seen.current = events;

  // post sends one body to to; it answers sent, with the notice.shown the module answers, refused (with its refusal) or lost, when no answer came, or none within ms when given.
  // ms covers the answer's body too; with no ms, the POST has no limit (a lost one is sent again), and its body has bodyWait.
  const post = async (to, body, trace, ms) => {
    const ctrl = new AbortController();
    let timer = ms ? setTimeout(() => ctrl.abort(), ms) : null;
    let res;
    try {
      res = await fetch(to, { method: "POST", credentials: "same-origin", headers: { Accept: "application/json", "Content-Type": "application/json", traceparent: trace }, body: JSON.stringify(body), signal: ctrl.signal });
    } catch {
      clearTimeout(timer);
      return { lost: true };
    }
    if (!ms) timer = setTimeout(() => ctrl.abort(), bodyWait);
    // A body cut off by its time counts as sent, as the module took the POST: it reads as no answer, and the message is not sent again.
    const answer = await new Promise((resolve) => {
      ctrl.signal.addEventListener("abort", () => resolve(null), { once: true });
      res.json().then(resolve, () => resolve(null));
    });
    clearTimeout(timer);
    if (!res.ok) return { refused: refusal(res, answer) };
    return { shown: answer && answer.kind === "NoticeShown" ? answer.data : undefined };
  };
  const settle = (trace, answer) => {
    const a = asks.current.get(trace);
    if (!a) return undefined;
    asks.current.delete(trace);
    clearTimeout(a.timer);
    a.resolve(answer);
    return a;
  };
  // dropAsks settles every question still in the queue as not asked, and takes them out of it.
  const dropAsks = () => {
    queue.current = queue.current.filter((w) => {
      if (w.ask) settle(traceOf(w.trace), { asked: false });
      return !w.ask;
    });
  };
  // flush sends the queue one by one, in order, while the server answers. A message that does not reach the server stays first, the flush stops and is tried again on a timer;
  // a question that does not reach it is not asked. A flush asked for while one runs runs again after it.
  const flush = async () => {
    if (flushing.current) { again.current = true; return; }
    flushing.current = true;
    do {
      again.current = false;
      while (queue.current.length && now.current && !gone.current) {
        const w = queue.current[0];
        // A question's POST that does not answer within askWait is lost, so ask() settles as not asked.
        const r = await post(w.url, w.body, w.trace, w.ask ? askWait : 0);
        if (r.lost && !w.ask) {
          // A lost answer may mean the server got the POST, so the resend can show the message twice; accepted, as losing a message is worse.
          // The questions behind it are not held over (D460): they settle as not asked.
          // The flush stops, also when one was asked for meanwhile: the message waits for the next flush, not a loop of tries.
          // While the server answers, the flush is tried again on a timer, 2, 4, 8, 16 s, then every 30 s; once it does not answer, the outage path takes over.
          dropAsks();
          redraw();
          again.current = false;
          if (now.current && !gone.current) {
            stopRetry();
            retry.current = setTimeout(() => { retry.current = null; flush(); }, wait.current);
            wait.current = wait.current >= 16000 ? retryMost : wait.current * 2;
          }
          break;
        }
        if (!r.lost) { wait.current = retryFirst; stopRetry(); }
        // By its own entry, not the first: a question may have been taken out while its POST ran.
        queue.current = queue.current.filter((x) => x !== w);
        if (w.ask) {
          const trace = traceOf(w.trace);
          // The notice.asked may come on the stream before the POST's answer: then it is drawn already and waits for the person, with no timer, also when its POST is then lost.
          const shown = seen.current.some((e) => isAsked(e, trace));
          // A refusal hands on its code and status; a lost or timed-out POST has neither.
          if (r.refused) settle(trace, r.refused.code === undefined ? { asked: false, status: r.refused.status } : { asked: false, code: r.refused.code, status: r.refused.status });
          else if (r.lost && !shown) settle(trace, { asked: false });
          else if (asks.current.has(trace) && !shown) {
            asks.current.get(trace).timer = setTimeout(() => {
              if (seen.current.some((e) => isAsked(e, trace))) return;
              settle(trace, { asked: false });
              redraw();
            }, askWait);
          }
        } else if (r.refused) { kept.current.delete(traceOf(w.trace)); w.reject(r.refused); }
        else w.resolve(r.shown);
        redraw();
      }
    } while (again.current && now.current && !gone.current);
    flushing.current = false;
  };
  const isAsked = (e, trace) => /\.notice\.asked$/.test(e.type || "") && traceOf(e.traceparent) === trace;

  useEffect(() => {
    now.current = answers;
    if (!answers) {
      stopRetry();
      wait.current = retryFirst;
      if (!down.current) down.current = new Date();
      dropAsks();
      // A question sent but not yet drawn is not asked: it settles now, so the page keeps its draft.
      for (const trace of [...asks.current.keys()]) if (!events.some((e) => isAsked(e, trace))) settle(trace, { asked: false });
      redraw();
      return;
    }
    if (down.current) {
      const from = down.current, to = new Date(), long = lasted(to - from);
      down.current = null;
      const body = { text: "The " + name + "'s server was not answering for " + long + ".", meaning: "info",
        details: { type: "not_answering", detail: "From " + from.toISOString() + " to " + to.toISOString() + ", " + long + "." } };
      if (url) queue.current.push({ quiet: true, url, trace: newTrace(), resolve() {}, reject() {}, body });
      else local.current = [{ up: true, event: { id: "outage-info-" + to.getTime(), time: to.toISOString(), traceparent: "", type: "page.notice.local", subject: "notice",
        data: { ...body, kind: "toast", place: "bottom-right", time: "10s" } } }];
      redraw();
    }
    flush();
  }, [answers]);
  useEffect(() => {
    if (url && local.current.length) { local.current = []; redraw(); }
  }, [url]);
  // A question the module asked waits for the person, with no time limit.
  useEffect(() => {
    for (const [trace, a] of asks.current) if (events.some((e) => isAsked(e, trace))) clearTimeout(a.timer);
  }, [events]);
  // A page that goes away settles every question it still waits on as not asked, and every message still queued, sent or not.
  // It also stops retrying and sending.
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      stopRetry();
      for (const trace of [...asks.current.keys()]) settle(trace, { asked: false });
      for (const w of queue.current) if (!w.ask) w.resolve();
      queue.current = [];
    };
  }, []);

  // notify resolves with the notice.shown the module answers, or with nothing when nothing was sent: no url, the page went away (before or since the call), or an answer with none.
  const notify = (notice, { actions } = {}) => new Promise((resolve, reject) => {
    // !url is none, null or "": the default /api/notices stands in only for a url left out, so "" is none here and in ask(), not the default.
    if (!url || gone.current) { resolve(undefined); return; }
    const trace = newTrace();
    if (actions && actions.length) {
      kept.current.set(traceOf(trace), actions);
      // A Map keeps its insertion order, so its first key is the oldest.
      if (kept.current.size > keptMost) kept.current.delete(kept.current.keys().next().value);
    }
    queue.current.push({ url, body: { text: notice.text, meaning: notice.meaning, details: notice.details }, trace, time: new Date().toISOString(), resolve, reject });
    redraw();
    if (now.current) flush();
  });
  // page is the dialog's own options (remember, name, cancel, what), variants each choice's variant, and suggested the question's suggested choice; they stay in the page and are never sent.
  const ask = (question, page = {}) => {
    // !url as at notify: "" is none, not the default.
    if (!now.current || !url || gone.current) return Promise.resolve({ asked: false });
    const trace = newTrace();
    return new Promise((resolve) => {
      // A map with no prototype, so a value such as "toString" finds no variant it was not given.
      const variants = Object.assign(Object.create(null), Object.fromEntries((question.choices || []).filter((c) => c.variant === "danger").map((c) => [c.value, c.variant])));
      asks.current.set(traceOf(trace), { resolve, page, variants, suggested: question.suggested });
      queue.current.push({ ask: true, quiet: true, url, trace, body: { text: question.text, meaning: "question", details: question.details, choices: question.choices && question.choices.map(({ value, label }) => ({ value, label })) } });
      redraw();
      flush();
    });
  };

  // waiting is the messages not sent yet, as notice entries for the bell, newest first; each keeps the trace it is sent with. After them, newest first, the outage info shown with no url.
  const waiting = [...queue.current.filter((w) => !w.quiet).map((w) => ({ id: "waiting-" + traceOf(w.trace), time: w.time, traceparent: w.trace, type: "page.notice.waiting", subject: "notice",
    data: { text: w.body.text, meaning: w.body.meaning, details: w.body.details } })).reverse(), ...local.current.map((l) => l.event).reverse()];
  // The outage error has no Close: it stays until the server answers (D460).
  const outage = down.current ? [{ id: "outage-" + down.current.getTime(), time: down.current.toISOString(), traceparent: "", type: "page.notice.outage", subject: "notice", [noClose]: true,
    data: { text: "The " + name + "'s server is not answering. Changes wait until it's back.", meaning: "error", kind: "standard", place: "bottom-right" } }] : [];
  const question = [...asks.current.keys()].map((trace) => [trace, events.find((e) => isAsked(e, trace))]).find(([, e]) => e);
  const { page, variants, suggested } = question ? asks.current.get(question[0]) : {};
  // The remember box's state comes back only when the page offered it; Escape (value null) never remembers.
  const pick = (value, ticked) => {
    if (!settle(question[0], page.remember ? { asked: true, value, remember: value !== null && ticked } : { asked: true, value })) return;
    redraw();
    if (leaveNow.current) leaveNow.current(question[1]);
  };
  const id = useId();
  // A toast that leaves drops its kept actions; with no onLeave a toast never leaves, so they stay until a click or keptMost drops them.
  const leaveToast = onLeave ? (e) => { kept.current.delete(traceOf(e.traceparent)); redraw(); if (leaveNow.current) leaveNow.current(e); } : undefined;
  // The outage info shown with no url leaves its toast by itself and stays in waiting; the page's onLeave never gets it, as it is none of the page's events.
  const shownHere = local.current.filter((l) => l.up).map((l) => l.event);
  // Any other toast falls through to leaveToast, so with no onLeave it stays, as before.
  const leaveHere = (e) => {
    const l = local.current.find((x) => x.event === e);
    if (!l) { if (leaveToast) leaveToast(e); return; }
    l.up = false;
    redraw();
  };
  // The first click on one of a trace's actions drops them all before it runs, so it runs once: a twin toast on the same trace loses them, and a second click does nothing.
  const actions = Object.fromEntries([...kept.current].map(([trace, list]) => [trace, list.map((a) => ({ ...a, onClick: (ev) => {
    if (!kept.current.delete(trace)) return;
    redraw();
    if (a.onClick) a.onClick(ev);
  } }))]));
  const toasts = h(Fragment, null, h(Toasts, { events: [...events, ...shownHere, ...outage], actions, onLeave: leaveHere, label }),
    question ? h(Asked, { key: question[0], id: id + "ask", event: question[1], page, variants, suggested, onPick: pick }) : null);
  // asking is read from asks, the questions the dialog draws from, at each read, so a page that went away reads it empty.
  const asking = () => {
    const traces = [...asks.current.keys()];
    if (traces.length !== askingNow.current.length || traces.some((t, i) => t !== askingNow.current[i])) askingNow.current = traces;
    return askingNow.current;
  };
  return { notify, ask, waiting, toasts, get asking() { return asking(); } };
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

// ConfigEditor is the Config file section of a Settings page, as "ui/config-editor" draws it: the app's config.yaml from mankit's config door in the YamlEditor.
// It reads GET /api/config itself unless file (its data) or problem (the detail of its failure) is given. Save sends PUT /api/config with {text, version} through serve's gate, the way a switch posts:
// the Question asks in the kit's Dialog, never remembered; a refusal (400) lists each problem at its at[].line and marks the line number; 409 changed (the file moved on, or a yes that came too late)
// shows its detail with Save again and Reload; any other problem shows its detail. A saved file is drawn from the answer and handed to onSaved. Reload reads the file again, asking first when the text was edited.
// errors and changed (its detail) draw a refused save, as the Go partial's cases do. file, problem, errors and changed are read once, when the section mounts.
// When GET /api/commands says config apply is CLI only (commands, when given, is that answer's data), Save is disabled and a line says to run it in a terminal with the app's command; the text stays readable.
// actions are the app's own controls at the right of the head and onDirty is told whether the text was edited, as the YamlEditor takes them.
// config.yaml is headerless, so its schema is asked by kind (default Config, in the version the app writes) at the app's schema route, as the YamlEditor asks any document.
export function ConfigEditor({ id = "config-file", kind = "Config", file: given, problem: failed, errors = [], changed = "", onSaved, commands, actions, onDirty }) {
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
    return h("section", { className: "ui-config", "aria-label": "Config file" }, editorHead("Config file", undefined, false, actions),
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
    onSave: save, onReload: read, busy: !!gate.busy, actions, onDirty, saveOff: applyOnly ? id + "-cli" : undefined,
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
