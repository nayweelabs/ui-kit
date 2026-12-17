// The few parts both the kit's components and the YamlEditor draw with, kept here so neither file imports the other.
import { createElement as h, Fragment } from "react";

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
