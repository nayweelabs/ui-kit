/* ui-kit/js/kit.js: theme switch, cards/list toggle, fold, tabs, lazy sections, carried links, status lights, asking before a form is sent, feature switches, the add-license form and the config file's Save that speak serve's confirm gate, actions a machine made CLI only, and the small helpers of the field, id, dialog and notice parts.
   No app logic and no data. Every part works without it; this only saves a reload. Load it in <head> without defer. */
(function () {
  "use strict";
  var root = document.documentElement;
  var KEY = "ui-kit.";

  function store(k, v) {
    try {
      if (v === undefined) return localStorage.getItem(KEY + k);
      localStorage.setItem(KEY + k, v);
    } catch (e) { return null; }
    return null;
  }

  // Theme: follow the system until the viewer picks one; set before the first paint.
  var saved = store("theme");
  if (saved === "light" || saved === "dark") root.setAttribute("data-theme", saved);

  function toggleTheme() {
    var cur = root.getAttribute("data-theme");
    if (!cur) cur = window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    var next = cur === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    store("theme", next);
  }

  // View toggle: the choice lives in the address (?view=list) and in the browser.
  function setView(name, view, push) {
    document.querySelectorAll('[data-ui-view-panel="' + name + '"]').forEach(function (p) {
      p.hidden = p.getAttribute("data-view") !== view;
    });
    document.querySelectorAll('[data-ui-views="' + name + '"] [data-view]').forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.getAttribute("data-view") === view));
    });
    store("view." + name, view);
    if (push && window.history && history.replaceState) {
      var url = new URL(location.href);
      url.searchParams.set("view", view);
      history.replaceState(null, "", url);
      carry();
    }
  }

  // Carried links: a link with data-ui-carry takes the page's query when the address changes without a
  // reload, and keeps its own values, the names the attribute lists. data-ui-back holds the page's address:
  // in a hidden input's value, or in the value it names of a lazy box's data-ui-src.
  function carry(within) {
    var scope = within || document;
    var here = location.pathname + location.search;
    scope.querySelectorAll("[data-ui-carry]").forEach(function (a) {
      var url = new URL(a.getAttribute("href"), location.href);
      if (url.origin !== location.origin) return;
      var q = new URLSearchParams(location.search);
      (a.getAttribute("data-ui-carry") || "").split(/\s+/).forEach(function (k) {
        if (!k) return;
        q.delete(k);
        url.searchParams.getAll(k).forEach(function (v) { q.append(k, v); });
      });
      var query = q.toString();
      a.setAttribute("href", url.pathname + (query ? "?" + query : "") + url.hash);
    });
    scope.querySelectorAll("[data-ui-back]").forEach(function (el) {
      var name = el.getAttribute("data-ui-back");
      if (!name) {
        el.value = here;
        el.setAttribute("value", here);
        return;
      }
      var url = new URL(el.getAttribute("data-ui-src"), location.href);
      url.searchParams.set(name, here);
      el.setAttribute("data-ui-src", url.pathname + url.search);
    });
  }

  function initViews() {
    var fromURL = new URLSearchParams(location.search).get("view");
    document.querySelectorAll("[data-ui-views]").forEach(function (seg) {
      var name = seg.getAttribute("data-ui-views");
      var view = fromURL || store("view." + name);
      if (view === "cards" || view === "list") setView(name, view, false);
    });
  }

  // Fold: a <details class="ui-fold" id="…"> remembers whether it was open.
  function initFolds(within) {
    (within || document).querySelectorAll("details.ui-fold[id]").forEach(function (d) {
      var s = store("fold." + d.id);
      if (s === "open") d.open = true;
      if (s === "closed") d.open = false;
      d.addEventListener("toggle", function () { store("fold." + d.id, d.open ? "open" : "closed"); });
    });
  }

  // Section fold: [data-ui-fold] in a section's head folds the section to its head; each section's choice is kept by its id.
  function foldSection(sec, folded) {
    var btn = sec.querySelector("[data-ui-fold]");
    if (folded) sec.setAttribute("data-ui-folded", ""); else sec.removeAttribute("data-ui-folded");
    if (btn) btn.setAttribute("aria-expanded", String(!folded));
  }

  function initSectionFolds(within) {
    (within || document).querySelectorAll("[data-ui-fold]").forEach(function (b) {
      var sec = b.closest(".ui-section");
      if (sec && sec.id && store("fold.section." + sec.id) === "closed") foldSection(sec, true);
    });
  }

  // Tabs: arrow keys move between tabs; a tab without an address switches its panel.
  function selectTab(tab) {
    var list = tab.closest('[role="tablist"]');
    list.querySelectorAll('[role="tab"]').forEach(function (t) {
      var on = t === tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      var panel = t.getAttribute("aria-controls") && document.getElementById(t.getAttribute("aria-controls"));
      if (panel) panel.hidden = !on;
    });
  }

  function tabKey(e) {
    var tab = e.target.closest('[role="tab"]');
    if (!tab) return;
    var tabs = Array.prototype.slice.call(tab.closest('[role="tablist"]').querySelectorAll('[role="tab"]'));
    var i = tabs.indexOf(tab), n = -1;
    if (e.key === "ArrowRight") n = (i + 1) % tabs.length;
    else if (e.key === "ArrowLeft") n = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") n = 0;
    else if (e.key === "End") n = tabs.length - 1;
    if (n < 0) return;
    e.preventDefault();
    tabs[n].focus();
    if (!tabs[n].getAttribute("href")) selectTab(tabs[n]);
  }

  // Status light: its link opens its popover instead of the page; Escape, a click outside or focus
  // leaving closes it. An action with a step shows that step in the popover, Cancel first.
  function setPop(btn, open, focusBack) {
    var pop = document.getElementById(btn.getAttribute("aria-controls"));
    if (!pop) return false;
    pop.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    if (open) {
      pop.focus();
    } else {
      pop.querySelectorAll("details.ui-menu[open]").forEach(function (d) { d.open = false; });
      pop.querySelectorAll(".ui-pop-step").forEach(function (f) { f.hidden = true; });
      pop.querySelectorAll("[data-ui-step]").forEach(function (b) { b.setAttribute("aria-expanded", "false"); });
      if (focusBack) btn.focus();
    }
    return true;
  }

  // With kit.js a light's link is a button that opens its popover, so it answers Space as well as Enter;
  // without kit.js it stays a plain link to its page.
  function initLights(within) {
    (within || document).querySelectorAll("[data-ui-light]").forEach(function (btn) { btn.setAttribute("role", "button"); });
  }

  function closePops(except, focusBack) {
    document.querySelectorAll("[data-ui-light][aria-expanded='true']").forEach(function (btn) {
      if (!except || !btn.closest(".ui-light").contains(except)) setPop(btn, false, focusBack);
    });
  }

  function lightClick(t, e) {
    var btn = t.closest("[data-ui-light]");
    if (btn) {
      var open = btn.getAttribute("aria-expanded") !== "true";
      closePops(btn);
      if (setPop(btn, open, true)) e.preventDefault();
      return true;
    }
    var step = t.closest("[data-ui-step]");
    if (step) {
      var form = document.getElementById(step.getAttribute("aria-controls"));
      if (!form) return true;
      var menu = step.closest("details");
      if (menu) menu.open = false;
      form.hidden = false;
      step.setAttribute("aria-expanded", "true");
      var cancel = form.querySelector("[data-ui-step-cancel]");
      if (cancel) cancel.focus();
      return true;
    }
    var back = t.closest("[data-ui-step-cancel]");
    if (back) {
      var f = back.closest(".ui-pop-step");
      f.hidden = true;
      var opener = document.querySelector('[data-ui-step][aria-controls="' + f.id + '"]');
      if (opener) opener.setAttribute("aria-expanded", "false");
      var sum = f.closest(".ui-pop").querySelector("details.ui-menu > summary");
      if (sum) sum.focus();
      return true;
    }
    return false;
  }

  function onKey(e) {
    if (e.key === " " && e.target.closest && e.target.closest("[data-ui-light]")) return lightClick(e.target, e);
    if (e.key !== "Escape" || e.target.closest("dialog")) return;
    var open = document.querySelector("[data-ui-light][aria-expanded='true']");
    if (open) {
      e.preventDefault();
      setPop(open, false, true);
    }
  }

  function onFocus(e) {
    if (!e.target.closest || e.target.closest("dialog")) return;
    closePops(e.target, false);
  }

  function onClick(e) {
    var t = e.target;
    if (!t.closest("dialog")) closePops(t, false);
    if (lightClick(t, e)) return;
    if (t.closest("[data-ui-theme-toggle]")) return toggleTheme();
    // Only a switch posts on its click; a form marked with data-ui-post posts on submit, so a click inside it is a plain click.
    var switching = t.closest("button[data-ui-post]");
    if (switching && window.fetch) {
      e.preventDefault();
      if (switching.getAttribute("aria-busy") !== "true" && switching.getAttribute("aria-disabled") !== "true") post(switching, { url: switching.getAttribute("data-ui-post") });
      return;
    }
    var fold = t.closest("[data-ui-fold]");
    if (fold) {
      var sec = fold.closest(".ui-section");
      if (!sec) return;
      var folded = !sec.hasAttribute("data-ui-folded");
      foldSection(sec, folded);
      if (sec.id) store("fold.section." + sec.id, folded ? "closed" : "open");
      return;
    }

    var again = t.closest(".ui-lazy [data-ui-again]");
    if (again && window.fetch) {
      e.preventDefault();
      if (again.getAttribute("aria-busy") === "true") return;
      var lazy = again.closest(".ui-lazy");
      return dropEdits(lazy, function () { load(lazy, null, true); });
    }

    // A section link changes only its lazy section's view: the address becomes its href, and the section reloads.
    var here = t.closest(".ui-lazy[data-ui-src] a[data-ui-section-link]");
    if (here && window.fetch && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
      e.preventDefault();
      return reloadAt(here.closest(".ui-lazy"), new URL(here.getAttribute("href"), location.href));
    }

    var retry = t.closest(".ui-lazy [data-ui-retry]");
    if (retry && window.fetch) {
      e.preventDefault();
      return load(retry.closest(".ui-lazy"));
    }

    var viewBtn = t.closest("[data-ui-views] [data-view]");
    if (viewBtn) {
      e.preventDefault();
      return setView(viewBtn.closest("[data-ui-views]").getAttribute("data-ui-views"), viewBtn.getAttribute("data-view"), true);
    }

    if (configClick(t)) return;

    var tab = t.closest('button[role="tab"][aria-controls]');
    if (tab) return selectTab(tab);

    var reveal = t.closest("[data-ui-reveal]");
    if (reveal) {
      var input = document.getElementById(reveal.getAttribute("data-ui-reveal"));
      if (!input) return;
      var show = input.type === "password";
      input.type = show ? "text" : "password";
      reveal.textContent = show ? "Hide" : "Show";
      reveal.setAttribute("aria-pressed", String(show));
      return;
    }

    var opener = t.closest("[data-ui-open]");
    if (opener) {
      var dlg = document.getElementById(opener.getAttribute("data-ui-open"));
      var menu = opener.closest("details.ui-menu");
      if (menu) menu.open = false;
      if (dlg && dlg.showModal && !dlg.open) dlg.showModal();
      return;
    }

    var closer = t.closest("[data-ui-close]");
    if (closer) {
      var closing = closer.closest(".ui-box");
      if (closing) closing.remove();
      return;
    }

    var copy = t.closest("[data-ui-copy]");
    if (copy && navigator.clipboard) {
      navigator.clipboard.writeText(copy.getAttribute("data-ui-copy")).then(function () {
        copy.setAttribute("data-copied", "");
        setTimeout(function () { copy.removeAttribute("data-copied"); }, 1200);
      });
    }
  }

  // Lazy sections: each .ui-lazy fetches its own HTML from data-ui-src, all in parallel, and shows it in
  // its place; a failed fetch shows the section's error box (from its <template data-ui-failed>) with Retry.
  // The placeholder's tools (when it was read, Read again) stay in the loaded section's head. Read again
  // reloads with fresh=1: the button spins, the section dims under a bar until the new HTML lands, then
  // "Updated" shows and is announced. The UI-Read-At header says when the section's sources were read.
  function failed(box, cause) {
    var html = box.uiFailed || "";
    box.innerHTML = html;
    var p = box.querySelector("[data-ui-cause]");
    if (p) p.textContent = cause + ". Everything else on this page is current.";
  }

  function keepTools(box) {
    var head = box.querySelector(".ui-section-head");
    if (!box.uiTools || !head) return;
    var drawn = head.querySelector("[data-ui-tools]");
    if (drawn === box.uiTools) return;
    if (drawn) drawn.remove();
    head.appendChild(box.uiTools);
  }

  function readAt(box, at) {
    var t = box.uiTools && box.uiTools.querySelector("[data-ui-read]");
    var when = at && new Date(at);
    if (!t || !when || isNaN(when)) return;
    t.setAttribute("datetime", at);
    t.setAttribute("title", "Its sources were read at " + when.toLocaleString());
    t.textContent = "read " + when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    t.hidden = false;
  }

  function busy(box, on) {
    var btn = box.uiTools && box.uiTools.querySelector("[data-ui-again]");
    if (btn) {
      if (on) btn.setAttribute("aria-busy", "true");
      else btn.removeAttribute("aria-busy");
      if (on) btn.setAttribute("aria-disabled", "true");
      else btn.removeAttribute("aria-disabled");
    }
    var sec = box.querySelector(".ui-section");
    if (sec && on) sec.setAttribute("data-ui-reloading", "");
  }

  function said(box, text) {
    var s = box.uiTools && box.uiTools.querySelector(".ui-again-done");
    if (!s) return;
    s.textContent = text;
    clearTimeout(box.uiSaid);
    if (text) box.uiSaid = setTimeout(function () { s.textContent = ""; }, 4000);
  }

  function load(box, src, fresh) {
    if (!box.uiFailed) {
      var tpl = box.querySelector("template[data-ui-failed]");
      box.uiFailed = tpl ? tpl.innerHTML : "";
      box.uiTools = box.querySelector("[data-ui-tools]");
    }
    if (src) box.setAttribute("data-ui-src", src);
    src = box.getAttribute("data-ui-src");
    if (fresh) {
      var url = new URL(src, location.href);
      url.searchParams.set("fresh", "1");
      src = url.pathname + url.search;
      said(box, "");
      busy(box, true);
    }
    var sec = box.querySelector(".ui-section");
    if (sec) sec.setAttribute("aria-busy", "true");
    var seq = (box.uiSeq || 0) + 1;
    box.uiSeq = seq;
    return fetch(src, { credentials: "same-origin", headers: { "Accept": "text/html" } }).then(function (res) {
      return res.text().then(function (text) {
        if (box.uiSeq !== seq) return;
        busy(box, false);
        if (!res.ok) {
          failed(box, "The server answered " + res.status + (res.statusText ? " " + res.statusText : ""));
          return keepTools(box);
        }
        box.innerHTML = text;
        keepTools(box);
        readAt(box, res.headers && res.headers.get("UI-Read-At"));
        if (fresh) said(box, "Updated");
        initFolds(box);
        initSectionFolds(box);
        initLights(box);
        initCliOnly(box);
        carry(box);
      });
    }, function (err) {
      if (box.uiSeq !== seq) return;
      busy(box, false);
      failed(box, "The page could not reach the server (" + err.message + ")");
      keepTools(box);
    });
  }

  function initLazy() {
    if (!window.fetch) return;
    document.querySelectorAll(".ui-lazy[data-ui-src]").forEach(function (box) { load(box); });
  }

  // Asking first: data-ui-confirm asks in the kit's dialog, data-ui-confirm-name wants that name typed (spaces around it allowed).
  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text) e.textContent = text;
    return e;
  }

  // words is a button's text without its shortcut (<kbd>).
  function words(b) {
    var t = b.textContent.trim(), k = b.querySelector("kbd");
    if (k && k.textContent && t.slice(-k.textContent.length) === k.textContent) t = t.slice(0, -k.textContent.length).trim();
    return t;
  }

  function confirmDialog() {
    var dlg = document.querySelector("dialog[data-ui-confirm-dialog]"); // the kit's own, never an app's element that took the id
    if (dlg) return dlg;
    dlg = el("dialog", { class: "ui-dialog", id: "ui-confirm", "aria-labelledby": "ui-confirm-title", "data-ui-confirm-dialog": "" });
    var form = dlg.appendChild(el("form", { method: "dialog" }));
    form.appendChild(el("h2", { class: "ui-dialog-title", id: "ui-confirm-title" }));
    var field = form.appendChild(el("div", { class: "ui-field", "data-ui-name": "" }));
    var label = field.appendChild(el("label", { for: "ui-confirm-name" }, ""));
    label.appendChild(el("span", {}, "Type "));
    label.appendChild(el("code", {}));
    label.appendChild(el("span", {}, " to go ahead"));
    field.appendChild(el("div", { class: "ui-input" })).appendChild(el("input", { id: "ui-confirm-name", autocomplete: "off", spellcheck: "false", autocapitalize: "off" }));
    var remember = form.appendChild(el("label", { class: "ui-check" }));
    remember.appendChild(el("input", { type: "checkbox" }));
    remember.appendChild(el("span", {}, "Remember my answer"));
    var acts = form.appendChild(el("div", { class: "ui-dialog-acts" }));
    acts.appendChild(el("button", { class: "ui-btn", type: "submit", value: "cancel", autofocus: "" }, "Cancel"));
    acts.appendChild(el("button", { class: "ui-btn", type: "submit", value: "confirm" }));
    document.body.appendChild(dlg);
    return dlg;
  }

  // ask asks before form is sent, in the words of from (the pressed button or the form).
  function ask(form, submitter, from) {
    askWith({
      question: from.getAttribute("data-ui-confirm"), name: from.getAttribute("data-ui-confirm-name") || "",
      label: from.getAttribute("data-ui-confirm-label") || (submitter && words(submitter)),
      danger: !!submitter && submitter.getAttribute("data-variant") === "danger"
    }, function () { send(form, submitter); });
  }

  // askWith asks o.question in the kit's dialog (o.name to type, o.label on the yes button, o.remember offers Remember my answer) and calls yes(remember) inside the yes button's own click.
  function askWith(o, yes) {
    var dlg = confirmDialog();
    if (!dlg.showModal) return askNatively(o, yes);
    var btn = dlg.querySelector("button[value='confirm']");
    var remember = dlg.querySelector(".ui-check");
    var box = remember.querySelector("input");
    var field = dlg.querySelector("[data-ui-name]");
    var typed = field.querySelector("input");
    var name = o.name || "";
    dlg.querySelector(".ui-dialog-title").textContent = o.question;
    btn.textContent = o.label || "Confirm";
    btn.setAttribute("data-variant", o.danger ? "danger" : "primary");
    remember.hidden = !o.remember;
    box.checked = false;
    field.hidden = !name;
    field.querySelector("code").textContent = name;
    typed.value = "";
    btn.disabled = !!name;
    typed.oninput = function () { btn.disabled = typed.value.trim() !== name; };
    typed.onkeydown = function (k) {
      if (k.key !== "Enter") return;
      k.preventDefault();
      if (!btn.disabled) btn.click();
    };
    dlg.returnValue = "";
    // Yes sends inside its own click: a form with target="_blank" opens its tab only while the click lasts, and a browser drops one opened later, from the dialog's close.
    btn.onclick = function (k) {
      k.preventDefault();
      if (btn.disabled || typed.value.trim() !== name && name) return;
      dlg.close("confirm");
      yes(!remember.hidden && box.checked);
    };
    dlg.showModal();
    (name ? typed : dlg.querySelector("button[value='cancel']")).focus();
  }

  // askNatively asks with the browser's own question where there is no <dialog>, so nothing marked is sent unasked.
  function askNatively(o, yes) {
    var name = o.name || "";
    var said = name ? (window.prompt(o.question + " Type " + name + " to go ahead.") || "").trim() === name : window.confirm(o.question);
    if (said) yes(false);
  }

  // A post through serve's gate, from a feature switch (data-ui-post: mankit's /api/features/<id>/enable or disable), the add-license form (req.body, the license file, to /api/licenses)
  // or the config file's Save (a PUT, req.method, of {text, version} to /api/config): req.url is where it posts and req.body, when given, goes as JSON;
  // a 428 Question asks its detail in the kit's dialog (data-ui-post-label on the yes, data-ui-post-name to type for type_name), then the same post goes again with confirm=<the Question's id>;
  // a Question that names its action and is no change to the system itself offers Remember my answer, which adds remember=yes, so the gate stops asking for that type;
  // a problem (refused, such as feature_locked or a bad signature, or any other failure) is req.refused's to draw when it says so, else its detail shows beside btn;
  // a post that went through reloads the section, or the page. btn is aria-busy while the post is out, and so is the add-license form's submit button, so a screen reader hears it.
  function postBusy(el, on) {
    var submit = el.querySelector && el.querySelector("button[type=submit]");
    [el, submit].forEach(function (b) {
      if (!b) return;
      if (on) b.setAttribute("aria-busy", "true");
      else b.removeAttribute("aria-busy");
    });
  }

  // problemOf is the words of a failed answer, as React's are: its first problem's detail, else the status the server answered.
  function problemOf(res, body) {
    var p = body && body.errors && body.errors[0];
    return p && (p.detail || p.message) || "The server answered " + res.status + (res.statusText ? " " + res.statusText : "");
  }

  function post(btn, req, confirm, remember) {
    var url = req.url;
    if (confirm) url += (url.indexOf("?") < 0 ? "?" : "&") + "confirm=" + encodeURIComponent(confirm) + (remember ? "&remember=yes" : "");
    var opts = { method: req.method || "POST", credentials: "same-origin", headers: { "Accept": "application/json" } };
    if (req.body !== undefined) {
      opts.body = req.body;
      opts.headers["Content-Type"] = "application/json";
    }
    postBusy(btn, true);
    tell(btn, "");
    return fetch(url, opts).then(function (res) {
      return res.json().then(null, function () { return null; }).then(function (body) {
        postBusy(btn, false);
        var q = res.status === 428 && body && body.kind === "Question" && body.data;
        if (q && q.id) {
          return askWith({ question: q.detail, label: btn.getAttribute("data-ui-post-label"), name: q.style === "type_name" ? btn.getAttribute("data-ui-post-name") : "", remember: !!q.action && !q.system },
            function (remember) { post(btn, req, q.id, remember); });
        }
        if (!res.ok) {
          cliOnlyRefused(btn, res, body);
          if (req.refused && req.refused(res, body)) return;
          return tell(btn, problemOf(res, body));
        }
        reloadHere(btn);
      });
    }, function (err) {
      postBusy(btn, false);
      tell(btn, "The page could not reach the server (" + err.message + ")");
    });
  }

  // addLicense posts the add-license form's file, the picked file or else the pasted text, as the body to its data-ui-post, with ?org=true when "for every app it names" is chosen.
  function addLicense(form) {
    if (form.getAttribute("aria-busy") === "true" || cliOnlyIn(form)) return;
    var file = form.querySelector("input[type=file]"), pasted = form.querySelector("textarea"), org = form.querySelector("input[value=org]");
    var picked = file && file.files && file.files[0];
    var req = { url: form.getAttribute("data-ui-post") + (org && org.checked ? "?org=true" : "") };
    var stop = function (text) {
      postBusy(form, false);
      tell(form, text);
    };
    postBusy(form, true);
    return (picked ? picked.text() : Promise.resolve(pasted ? pasted.value : "")).then(function (text) {
      if (!text.trim()) return stop("Pick a license file or paste it first.");
      req.body = text;
      return post(form, req);
    }, function (err) { stop("The file could not be read (" + err.message + ")"); });
  }

  // CLI only (ADR-S04): an action marked data-ui-cli="<command>" (the config file's Save, a feature switch, the add-license form's button) runs that thing-first command over HTTP.
  // When GET /api/commands (mankit/v4 commands) says it is CLI only, the machine refuses it over HTTP, so the action shows as disabled with a line under its buttons or table that says to run it in a terminal,
  // with the app's command and the command's variable from the same answer, as given; a command the answer does not list is not CLI only. The list is read once, and only on a page with such an action; when it fails,
  // as on an older server with no such route, nothing is disabled.
  var cliOnlyRead, cliApp = "", cliVars = {}, cliLines = 0;
  function readCliOnly() {
    if (!cliOnlyRead) {
      cliOnlyRead = fetch("/api/commands", { credentials: "same-origin", headers: { "Accept": "application/json" } }).then(function (res) {
        return res.ok ? res.json() : null;
      }).then(function (body) {
        var d = body && body.kind === "CommandList" && body.data;
        if (!d || !Array.isArray(d.commands)) return [];
        cliApp = d.command || "";
        d.commands.forEach(function (c) { if (c && c.variable) cliVars[c.name] = c.variable; });
        return d.commands.filter(function (c) { return c && c.cliOnly; }).map(function (c) { return c.name; });
      }, function () { return []; });
    }
    return cliOnlyRead;
  }

  function initCliOnly(within) {
    var scope = within || document;
    if (!window.fetch || !scope.querySelector("[data-ui-cli]")) return;
    readCliOnly().then(function (list) {
      scope.querySelectorAll("[data-ui-cli]").forEach(function (b) {
        var cmd = b.getAttribute("data-ui-cli");
        if (list.indexOf(cmd) >= 0) markCliOnly(b, cmd);
      });
    });
  }

  // markCliOnly disables b, a switch with aria-disabled so it keeps its focus and says why, and puts the CLI-only line after its buttons or table once per command; b is described by it.
  function markCliOnly(b, cmd) {
    if (b.getAttribute("role") === "switch") {
      b.setAttribute("aria-disabled", "true");
      b.setAttribute("title", "CLI only on this machine");
    } else {
      b.setAttribute("disabled", "");
    }
    var at = b.closest(".ui-config-acts, .ui-license-acts, table") || b;
    var holder = at.parentNode;
    var line = holder.querySelector('[data-ui-cli-said="' + cmd + '"]');
    if (!line) {
      line = el("p", { class: "ui-cli-only", id: "ui-cli-only-" + (++cliLines), "data-ui-cli-said": cmd });
      line.appendChild(document.createTextNode("CLI only on this machine"));
      if (cliVars[cmd]) {
        line.appendChild(document.createTextNode(", as "));
        line.appendChild(el("code", {}, cliVars[cmd]));
        line.appendChild(document.createTextNode(" says"));
      }
      line.appendChild(document.createTextNode(": run " + (cliApp ? "" : "the app's ")));
      line.appendChild(el("code", {}, cliApp ? cliApp + " " + cmd : cmd));
      line.appendChild(document.createTextNode(" in a terminal"));
      var next = at.nextSibling;
      while (next && next.hasAttribute && next.hasAttribute("data-ui-cli-said")) next = next.nextSibling;
      holder.insertBefore(line, next);
    }
    b.setAttribute("aria-describedby", line.getAttribute("id"));
  }

  // cliOnlyRefused marks the command of from (a switch, or the form holding it) CLI only when the server refused it as such, the list having been read before the machine made it CLI only:
  // every action on the page that runs it, as React marks every action of the part.
  function cliOnlyRefused(from, res, body) {
    var p = body && body.errors && body.errors[0];
    if (res.status !== 403 || !p || p.reason !== "cli_only") return;
    var b = from.hasAttribute("data-ui-cli") ? from : from.querySelector("[data-ui-cli]");
    if (!b) return;
    var cmd = b.getAttribute("data-ui-cli");
    document.querySelectorAll('[data-ui-cli="' + cmd + '"]').forEach(function (a) { markCliOnly(a, cmd); });
  }

  // cliOnlyIn says whether scope holds an action marked CLI only, so its post is not sent.
  function cliOnlyIn(scope) {
    return !!scope.querySelector("[data-ui-cli][disabled]");
  }

  // reloadHere draws el's lazy section, or the page, again from the server.
  function reloadHere(el) {
    var box = el.closest(".ui-lazy[data-ui-src]");
    if (box) return load(box);
    location.reload();
  }

  // The config file (ui/config-editor): Save sends the text and the version it was read at to data-ui-put through serve's gate (post), whose Question always asks and is never remembered;
  // a refusal at lines (400) lists each problem with its line and marks the line number; one refused as changed (409: the file moved on, or a yes that came too late) shows its detail with Save again and Reload;
  // Reload asks before it drops edits.
  function saveConfig(form) {
    if (form.getAttribute("aria-busy") === "true" || cliOnlyIn(form)) return;
    // Save again leaves with its box, so the focus goes to the text rather than to nowhere.
    if (form.querySelector("[data-ui-config-changed]")) form.querySelector("textarea").focus();
    refuseConfig(form, [], "");
    post(form, {
      url: form.getAttribute("data-ui-put"), method: "PUT",
      body: JSON.stringify({ text: form.querySelector("textarea").value, version: form.querySelector("input[name=version]").value }),
      refused: function (res, body) {
        var errors = (body && body.errors) || [];
        if (res.status === 409 && errors[0] && errors[0].reason === "changed") return refuseConfig(form, [], problemOf(res, body));
        if (res.status !== 400 || !errors.length) return false;
        // Each place of a problem is drawn with that problem's own detail; a problem with no place is one entry at line 0.
        var drawn = [];
        errors.forEach(function (p) {
          var places = Array.isArray(p.at) && p.at.length ? p.at : [null];
          places.forEach(function (at) { drawn.push({ line: (at && at.line) || 0, detail: p.detail || p.message || "" }); });
        });
        return refuseConfig(form, drawn, "");
      }
    });
  }

  // refuseConfig draws a refused save as ui/config-editor does: the problems (each {line, detail}) in a list before the buttons and on the line numbers, and changed, its detail, in a box with Save again and Reload; none takes them away.
  function refuseConfig(form, errors, changed) {
    form.querySelectorAll(".ui-config-errors, [data-ui-config-changed]").forEach(function (e) { e.remove(); });
    var acts = form.querySelector(".ui-config-acts"), text = form.querySelector("textarea");
    form.uiErrors = errors;
    lines(form, true);
    if (errors.length) {
      var id = text.getAttribute("id").replace(/-text$/, "") + "-errors";
      var list = el("ul", { class: "ui-config-errors", id: id, role: "alert", "aria-label": "Not saved" });
      errors.forEach(function (e) {
        var li = list.appendChild(el("li", {}));
        if (e.line) {
          li.appendChild(el("button", { class: "ui-config-at", type: "button", "data-ui-line": String(e.line) }, "Line " + e.line));
          li.appendChild(document.createTextNode(" "));
        }
        li.appendChild(document.createTextNode(e.detail));
      });
      form.insertBefore(list, acts);
      text.setAttribute("aria-invalid", "true");
      text.setAttribute("aria-describedby", id);
    } else {
      text.removeAttribute("aria-invalid");
      text.removeAttribute("aria-describedby");
    }
    if (changed) {
      var box = el("div", { class: "ui-box ui-config-changed", "data-tone": "warn", role: "alert", "data-ui-config-changed": "" });
      box.appendChild(el("span", {}, changed));
      var again = box.appendChild(el("div", { class: "ui-config-again" }));
      again.appendChild(el("button", { class: "ui-btn", type: "submit" }, "Save again"));
      again.appendChild(el("button", { class: "ui-btn", type: "button", "data-ui-config-reload": "" }, "Reload"));
      form.insertBefore(box, acts);
    }
    return true;
  }

  // lines draws the gutter's line numbers for the text as it is now, with the problems of a refused save on theirs; it redraws only when the count changed, or when told.
  function lines(form, force) {
    var ol = form.querySelector(".ui-config-lines"), text = form.querySelector("textarea");
    if (!ol || !text) return;
    var n = text.value.split("\n").length;
    if (!force && ol.uiCount === n) return;
    ol.uiCount = n;
    var at = {};
    (form.uiErrors || []).forEach(function (e) { if (e.line) at[e.line] = at[e.line] ? at[e.line] + "; " + e.detail : e.detail; });
    var items = [];
    for (var i = 1; i <= n; i++) items.push(at[i] ? el("li", { "data-tone": "bad", title: at[i] }, String(i)) : el("li", {}, String(i)));
    ol.replaceChildren.apply(ol, items);
    ol.scrollTop = text.scrollTop;
  }

  // dropEdits runs then at once when no config text in scope was edited, else only after the viewer said yes to dropping the edits.
  function dropEdits(scope, then) {
    var edited = Array.prototype.some.call(scope.querySelectorAll(".ui-config-text"), function (t) { return t.value !== t.defaultValue; });
    if (edited) askWith({ question: "Drop your edits and load the config file again?", label: "Reload", danger: true }, then);
    else then();
  }

  // configClick runs Reload, after asking when the text was edited, and a problem's Line button, which selects that line in the text.
  function configClick(t) {
    var reload = t.closest("[data-ui-config-reload]");
    if (reload) {
      dropEdits(reload.closest(".ui-config"), function () { reloadHere(reload); });
      return true;
    }
    var line = t.closest("[data-ui-config-form] [data-ui-line]");
    if (!line) return false;
    var area = line.closest("[data-ui-config-form]").querySelector("textarea");
    var rows = area.value.split("\n"), n = Number(line.getAttribute("data-ui-line")), start = 0;
    for (var i = 0; i < n - 1 && i < rows.length; i++) start += rows[i].length + 1;
    area.focus();
    if (area.setSelectionRange) area.setSelectionRange(start, start + (rows[n - 1] || "").length);
    return true;
  }

  // configScroll keeps the gutter beside the text it numbers.
  function configScroll(e) {
    var text = e.target.closest && e.target.closest(".ui-config-text");
    var ol = text && text.parentNode.querySelector(".ui-config-lines");
    if (ol) ol.scrollTop = text.scrollTop;
  }

  // tell shows text, a problem's detail, in the error box of btn's features table, add-license form or config file form (role="alert", so it is heard), or takes the box away when text is empty.
  function tell(btn, text) {
    var table = btn.closest(".ui-license-features, [data-ui-license-add], [data-ui-config-form]");
    if (!table) return;
    var box = table.querySelector("[data-ui-post-said]");
    if (!text) {
      if (box) box.remove();
      return;
    }
    if (!box) {
      box = el("div", { class: "ui-box", "data-tone": "bad", role: "alert", "data-ui-post-said": "" });
      table.appendChild(box);
    }
    box.textContent = text;
  }

  // send sends form after a yes, as it is: a page's yes to serve's gate is only the Question's id (post); without requestSubmit it sends the pressed button's value itself.
  function send(form, submitter) {
    var marks = [];
    form.uiAsked = true;
    try {
      if (form.requestSubmit) return submitter ? form.requestSubmit(submitter) : form.requestSubmit();
      if (submitter && submitter.name) marks.push(form.appendChild(el("input", { type: "hidden", name: submitter.name, value: submitter.value || "" })));
      form.submit();
    } finally {
      form.uiAsked = false;
      marks.forEach(function (m) { m.remove(); });
    }
  }

  // asks stops a marked form before any other handler sees it (capture phase) and asks first; the form sent after the answer goes on.
  function asks(e) {
    var form = e.target, submitter = e.submitter || null;
    if (form.uiAsked) return;
    var from = submitter && submitter.hasAttribute("data-ui-confirm") ? submitter : form.hasAttribute && form.hasAttribute("data-ui-confirm") ? form : null;
    if (!from) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    ask(form, submitter, from);
  }

  // The add-license form posts through serve's gate (addLicense); a GET form inside a lazy section reloads only that section, and the address keeps the form's values.
  function onSubmit(e) {
    var form = e.target;
    if (form.hasAttribute && form.hasAttribute("data-ui-license-add") && window.fetch) {
      e.preventDefault();
      return addLicense(form);
    }
    if (form.hasAttribute && form.hasAttribute("data-ui-config-form") && window.fetch) {
      e.preventDefault();
      return saveConfig(form);
    }
    var box = form.closest && form.closest(".ui-lazy[data-ui-src]");
    if (!box || !window.fetch || !window.URLSearchParams || (form.method || "get").toLowerCase() !== "get") return;
    e.preventDefault();
    var fields = new URLSearchParams(new FormData(form));
    var page = new URL(location.href);
    fields.forEach(function (v, k) { page.searchParams.set(k, v); });
    reloadAt(box, page);
  }

  // reloadAt makes page the address and reloads only box from its src, dimming the old section until the new HTML lands.
  function reloadAt(box, page) {
    if (window.history && history.replaceState) {
      history.replaceState(null, "", page);
      carry();
    }
    var sec = box.querySelector(".ui-section");
    if (sec) sec.setAttribute("data-ui-reloading", "");
    var src = new URL(box.getAttribute("data-ui-src"), location.href);
    src.search = page.search;
    load(box, src.pathname + src.search);
  }

  // A filter select in a toolbar applies on change, the same as pressing Apply.
  // addHint shows the add-license form's hint, "the picked file is used", while a file is picked and text is pasted too.
  function addHint(e) {
    var form = e.target.closest && e.target.closest("[data-ui-license-add]");
    var hint = form && form.querySelector(".ui-license-add-hint");
    if (!hint) return;
    var file = form.querySelector("input[type=file]"), pasted = form.querySelector("textarea");
    hint.hidden = !(file && file.files && file.files[0] && pasted && pasted.value.trim());
  }

  // onInput keeps the add-license hint and the config file's line numbers up to date.
  function onInput(e) {
    addHint(e);
    var form = e.target.closest && e.target.closest("[data-ui-config-form]");
    if (form) lines(form);
  }

  function onChange(e) {
    addHint(e);
    var sel = e.target.closest("select[data-ui-submit]");
    if (sel && sel.form) sel.form.requestSubmit ? sel.form.requestSubmit() : sel.form.submit();
  }

  function init() {
    initViews();
    initFolds();
    initSectionFolds();
    initLights();
    initLazy();
    initCliOnly();
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", tabKey);
    document.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("change", onChange);
    document.addEventListener("input", onInput);
    document.addEventListener("scroll", configScroll, true);
    document.addEventListener("submit", asks, true);
    document.addEventListener("submit", onSubmit);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
