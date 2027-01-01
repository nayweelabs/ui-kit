// Compiles only if the types in index.d.ts fit the way an app uses the wrappers.
import { Shell, Section, PrList, Products, Pill, Count, Field, Dialog, ConfirmForm, ConfirmSettings, resolveConfirm, Locations, License, LicenseAdd, ConfigEditor, YamlEditor, EventsConsole, Notice, Toasts, NotificationCenter, useNotices, LicenseFeatures, Light, RulesPanel, RuleForm, type Rule, type RuleSaved, type RuleDeleted, type PR, type Product, type NoticeRefusal } from "./index";

const prs: PR[] = [{ repo: "checkman", number: "5", title: "chore: close the accepted review cards", review: { tone: "accent", label: "your review" }, ci: { tone: "good", label: "CI passing" } }];
const products: Product[] = [{ name: "hubman", href: "/p/hubman", focus: true, facts: [{ label: "Installed", tone: "good", num: { text: "v0.7.0" }, text: "current" }] }];

export const page = (
  <Shell build={{ branch: "feat/road-focus", commit: "758ac48", dirty: true, released: false }} bar={{ app: "Control room", pages: [{ label: "Focus", href: "/", current: true }], license: { href: "/settings#license", show: { state: "trial", sentence: "Trial: 2 days left, until 2026-11-27.", warn: true, build: { release: true }, trial: { until: "2026-11-27", daysLeft: 2, ended: false }, counts: { free: 0, enterprise: 0, on: 0, locked: 0 }, features: [] }, add: { id: "bar-add" } } }} header={{ title: "Focus" }} footer={{ version: "v0.4.0" }}>
    <Section id="prs" title="Open pull requests" count={{ tone: "accent", n: 1 }}>
      <PrList items={prs} />
    </Section>
    <Products view="list" onView={() => {}} columns={["Installed"]} items={products} />
    <Pill tone="warn" label="3 behind" />
    <Count n={128} tone="accent" />
    <Field id="token" label="GitHub token" secret />
    <Dialog id="d" title="Archive 4 cards?" confirm={{ label: "Archive 4 cards", variant: "danger" }} />
    <ConfirmForm id="ask-save" question="Save the settings?" method="post" action="/settings" onSubmit={(data) => data.get("do")}><button type="submit">Save</button></ConfirmForm>
    <ConfirmForm id="ask-delete" question="Delete card 7?" confirmName={resolveConfirm(undefined, "name").style === "name" ? "7" : undefined}><button type="submit">Delete</button></ConfirmForm>
    <Locations home="/home/ada" items={[{ label: "This app’s config", path: "/home/ada/.config/naywee/kanban/config.yaml" }]} />
    <License show={{ state: "licensed", sentence: "Licensed to Example Ltd", build: { release: true }, license: { id: "lic-20261101-org", place: "org", for: "Example Ltd", issued: "2026-11-01", until: "2027-11-19", daysLeft: 365, ended: false, keyId: "test-2026", active: true }, trial: { until: "2026-12-03", daysLeft: 0, ended: true }, features: [{ id: "telemetry", title: "Telemetry", covers: "traces", tier: "enterprise", on: true, missing: [{ name: "OTEL_EXPORTER_OTLP_ENDPOINT", purpose: "where telemetry is sent" }], from: "license" }], counts: { free: 0, enterprise: 1, on: 1, locked: 0 } }} list={{ licenses: [], refused: [{ id: "old-app", file: "/home/ada/.config/example/license", type: "refused", reason: "retired_kind" }] }} version="v9.4.1" add={{ label: "Replace the license", variant: "primary", onAdded: () => {} }} actions={[{ label: "Show the license file", href: "#file" }]} />
    <LicenseAdd id="settings-add" open />
    <ConfigEditor />
    <ConfigEditor id="settings-config" file={{ path: "/home/ada/.config/example/config.yaml", text: "port: 7790\n", version: "", hidden: "<hidden>" }} errors={[{ line: 1, detail: "port: out of range" }, { detail: "the app's check failed" }]} changed="nothing was written: the config changed since it was read" onSaved={(f) => f.version} />
    <ConfigEditor problem="config.yaml line 4: the key port is written twice" />
    <YamlEditor title="Bed" name="bed.yaml" text="plant: fern\n" readOnly note="Shown read only." />
    <YamlEditor title="Bed" name="bed.yaml" text="plant: fern\n" kind="example/garden/v1:Bed" form={false} values={(path) => (path[0] === "colour" ? [{ value: "moss", label: "Moss", swatch: "#4a7a3a", doc: "A soft green" }] : undefined)} onDirty={(dirty: boolean) => void dirty} onSave={async (text, replaces) => (text === replaces ? undefined : { errors: [{ detail: "plant must be fern or moss", at: [{ line: 1 }] }] })} onReload={() => ({ text: "plant: moss\n" })} />
    <Notice meaning="celebration" shownAs="info" title="Board saved" />
    <Notice meaning="error" title="Could not save the board" details={{ detail: "column Review has no name", at: [{ file: "manifest.json", line: 12 }] }} traceparent="00-aa-bb-01" actions={[{ label: "Try again", size: "sm" }]} onClose={() => {}} />
    <Toasts events={[{ id: "e1", time: "2026-12-18T09:14:05Z", traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01", type: "shop.notice.shown", subject: "notice", data: { text: "Arranged 6 boxes", meaning: "success", kind: "toast" as const, place: "bottom-right", time: "10s" } }]} onLeave={(e) => void e.id} actions={{ "4bf92f3577b34da6a3ce929d0e0e4736": [{ label: "Undo", onClick: () => {} }] }} />
    <NotificationCenter events={[{ id: "e1", time: "2026-12-18T09:14:05Z", traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01", type: "shop.notice.shown", subject: "notice", data: { text: "Arranged 6 boxes", meaning: "success", kind: "toast" as const, place: "bottom-right", time: "10s" } }]} empty={{ title: "Nothing yet." }} />
    <EventsConsole />
    <RulesPanel />
    <RuleForm />
    <RuleForm id="edit" rule="water-ferns" schemas="/api/schemas" onSaved={(s: RuleSaved) => void s.file} onDeleted={(d: RuleDeleted) => void d.id} tryIt={(r: Rule) => void r.spec.then.length} />
    <RulesPanel id="rules" on rulesSwitch={<Pill label="on" />} create={{ href: "/rules/new" }} formFor={(id) => ({ label: "Edit", href: "/rules/" + id })} yamlFor={(id) => (id ? { label: "YAML", onClick: () => {} } : undefined)} />
    <EventsConsole subjectAction={(row) => (row.subject === "garden" ? () => void row.raw : undefined)} />
    <EventsConsole subjectAction={(row) => ({ run: () => void row.raw, label: `Select ${row.subject} on the board` })} />
    <EventsConsole subjectAction={() => ({ run: () => {}, label: "Select Payments on the board", text: "Payments", title: "garden" })} sources={{ events: (on) => { on.open(); return () => {}; } }} />
    <EventsConsole eventsHistoryUrl="/api/events/history" logsHistoryUrl="" fetchPage={(url) => fetch(url)} />
    <EventsConsole fetchPage={(url, init) => fetch(url, { signal: init?.signal })} />
    <EventsConsole eventsUrl="/api/events?replay=50" logsUrl="/api/logs?level=info" tab="logs" locked={{ events: true, logs: "Logs in the page come with Pro and Enterprise." }} keep={200} countEvery={1000} names={["log"]} open={(url) => new EventSource(url)} />
    <LicenseFeatures switches />
    <LicenseFeatures switches={{ onSwitched: () => {} }} />
    {/* @ts-expect-error the switches post to mankit's feature routes, never an app address */}
    <LicenseFeatures switches={{ action: "/settings/features" }} />
    <ConfirmSettings action="/settings" types={["move", "delete"]} app={{ move: "never" }} />
    <Light id="gh" tone="good" icon="github" label="GitHub" details={[{ label: "Account", value: "bot" }]} actions={[{ label: "Enter a new token…", opens: "d" }, { label: "Disconnect", variant: "danger", confirm: { text: "Removes it.", label: "Disconnect now", onConfirm: () => {} } }]} />
  </Shell>
);

export function NoticePage() {
  const n = useNotices({ answers: false, events: [], name: "board" });
  const leave = async () => { const a = await n.ask({ text: "Leave with unsaved changes?", choices: [{ value: "stay", label: "Stay" }, { value: "leave", label: "Leave" }], suggested: "stay" }); if (a.asked) return a.value; const d = await n.ask({ text: "Delete design garden?", choices: [{ value: "cancel", label: "Cancel" }, { value: "delete", label: "Delete" }] }, { remember: "Remember my answer", name: "garden", cancel: "cancel", what: "Deletes the design garden and its 12 views." }); if (d.asked && d.remember) return d.value; void n.notify({ text: "Saved", meaning: "success" }); void n.notify({ text: "Arranged 6 boxes", meaning: "success" }, { actions: [{ label: "Undo", onClick: () => {} }, { label: "Keep" }] }); return null; };
  const refusedAsk = async () => { const a = await n.ask({ text: "Pick one", choices: [{ value: "a", label: "A" }] }); if (!a.asked) { const code: string | undefined = a.code; const status: number | undefined = a.status; return [code, status]; } return a.value; };
  const mine = (traceparent: string) => n.asking.some((t: string) => traceparent.includes(t));
  return <div onClick={leave} onDoubleClick={refusedAsk} onContextMenu={() => mine("")}>{n.toasts}<NotificationCenter events={n.waiting} /></div>;
}

export function NoticeAnswerPage() {
  const n = useNotices({ answers: true, events: [], url: null });
  const undo = async () => { const shown = await n.notify({ text: "Arranged 6 boxes", meaning: "success" }); const trace: string | undefined = shown?.traceparent; const id: string | undefined = shown && shown.id; return [trace, id]; };
  const refused = () => n.notify({ text: "Saved the board", meaning: "success" }).catch((err: NoticeRefusal) => { const code: string | undefined = err.code; const status: number = err.status; return [code, status, err.message]; });
  return <div onClick={undo} onDoubleClick={refused}>{n.toasts}</div>;
}
