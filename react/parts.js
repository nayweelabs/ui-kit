// The few parts both the kit's components and the YamlEditor draw with, kept here so neither file imports the other; the gate (useGate) too, for the RulesPanel.
import { createElement as h, Fragment, useRef, useState } from "react";

export function Button({ label, variant, size, type = "button", href, kbd, disabled, busy, onClick, children, ...rest }) {
  const props = { className: "ui-btn", "data-variant": variant || undefined, "data-size": size || undefined, onClick, ...rest };
  const body = [label ?? children, kbd ? h(Fragment, { key: "k" }, " ", h("kbd", null, kbd)) : null];
  const away = /^https?:\/\//.test(href || "") ? { target: "_blank", rel: "noopener noreferrer" } : {}; // as the partials' ext
  if (href) return h("a", { ...props, href, ...away, "aria-disabled": disabled || busy ? "true" : undefined, "aria-busy": busy ? "true" : undefined }, ...body);
  return h("button", { ...props, type, disabled: disabled || busy, "aria-busy": busy ? "true" : undefined, "aria-keyshortcuts": kbd }, ...body);
}

// Dialog and Drawer use the native <dialog>: it traps focus and closes on Escape. `open` shows it as a modal.
export function useModal(open, onClose) {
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

// problemOf is the words of a failed answer: its first problem's detail, else the status the server answered.
export const problemOf = (res, answer) => {
  const p = answer && answer.errors && answer.errors[0];
  return (p && (p.detail || p.message)) || "The server answered " + res.status + (res.statusText ? " " + res.statusText : "");
};

// said is a problem's words in a bad box, or nothing.
export const said = (problem) => (problem ? h("div", { className: "ui-box", "data-tone": "bad", role: "alert" }, problem) : null);

// editorHead is the editor's one head row: its title (mono when it is the file's name), where the text is kept, then at the right the Form/YAML switch and the app's own controls.
export const editorHead = (title, path, file, ...tools) => h("div", { className: "ui-config-head" }, h("h3", file ? { className: "ui-config-file" } : null, title), path ? h("code", { className: "ui-config-path" }, path) : null,
  tools.some(Boolean) ? h("div", { className: "ui-config-tools" }, ...tools) : null);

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

// cliOnlyRefused says whether got, a problem from useGate, is a refusal as CLI only.
const cliOnlyRefused = (got) => got.status === 403 && got.errors[0] && got.errors[0].reason === "cli_only";

// useGate is a part's posts through serve's gate (postGated), as kit.js's post does: send(req) posts req.url with req.body and ignores presses while a post is out (busy is req.key);
// a Question asks in the kit's Dialog (req.label on the yes, req.name to type for type_name) and posts again with confirm=<its id>; one that names its action and is no change to the system itself
// offers Remember my answer, which adds remember=yes, so the gate stops asking for that type; a problem is req.refused's to draw when it says so, else its detail is kept to show; req.done gets what went through, and req.cancelled a Question closed without its yes, or a press while a post is out.
// A refusal as CLI only (403 cli_only) calls req.cliOnly first, so the part marks the action CLI only from then on.
export function useGate(id) {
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
