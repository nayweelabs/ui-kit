// Types for the kit's React wrappers. The shapes match the Go types in types.go, in camelCase.
import type { ReactElement, ReactNode, ChangeEventHandler, MouseEventHandler, FormHTMLAttributes } from "react";

export type Tone = "good" | "warn" | "bad" | "info" | "accent" | "none" | "";

export interface Link { label: string; href: string; title?: string; current?: boolean; count?: CountProps }
export interface StatusProps { tone?: Tone; label: string }
export interface PillProps { tone?: Tone; variant?: "" | "outline" | "tag"; label?: string; title?: string; href?: string; pulse?: boolean; children?: ReactNode }
export interface CountProps { tone?: Tone; n: number; label?: string; showZero?: boolean; icon?: string; href?: string }
export interface StarProps { label?: string; text?: string; chip?: boolean; corner?: boolean }
export interface NumProps { text: string; href?: string; command?: string }
export interface ButtonProps {
  label?: string; variant?: "" | "primary" | "quiet" | "danger"; size?: "" | "sm"; type?: "button" | "submit" | "reset";
  href?: string; kbd?: string; disabled?: boolean; busy?: boolean; value?: string; name?: string;
  onClick?: MouseEventHandler; children?: ReactNode;
}
export interface Problem { title: string; cause?: string; command?: string }
export interface NoticeProps {
  tone?: "good" | "info" | "warn"; title: string; text?: string; link?: Link;
  /** contracts mankit/v5 notice's meaning: question, success, info, warning and error have their own look; any other word is drawn as shownAs when the kit has a look for it, else as a warning, and the word stays in Technical details. */
  meaning?: string; /** the meaning the message was really shown as (notice.shown's shownAs). */ shownAs?: string; details?: NoticeDetails; traceparent?: string; actions?: ButtonProps[]; onClose?: () => void;
  /** false draws no live role, for a message already told; default true. */
  live?: boolean;
}
/** contracts problem/v2's type, reason, detail and at, as mankit/v5 notice's details. */
export interface NoticeDetails { type?: string; reason?: string; detail?: string; at?: { file?: string; document?: number; line?: number; path?: string }[] }
/** contracts mankit/v5 notice.shown: an event/v2 envelope whose data is the notice and how it is shown. */
export interface NoticeShown {
  id: string; time: string; traceparent: string; type: string; subject: string; [field: string]: unknown;
  data: { text: string; meaning: string; shownAs?: string; details?: NoticeDetails; question?: unknown; kind: "question" | "toast" | "standard"; place: string; time?: string };
}
export interface ToastsProps {
  events?: NoticeShown[]; onLeave?: (event: NoticeShown) => void; label?: string;
  /** The page's own buttons by trace id (a traceparent's 32 hex digits), drawn on the toast with that trace; a click runs onClick, then the toast leaves as Close does, also when onClick throws.
   * A toast with an action stays the longer of its time and 20 s (a toast with no time still stays until closed); actions that arrive or go after the toast is drawn start its time again in full. */
  actions?: Record<string, ButtonProps[]>;
}
/** A message useNotices has not sent yet, for the bell, as a notice.shown: a message waiting to be sent has no kind or place, as none is given until the module shows it;
 * the kit's outage info shown with no url carries the kind, place and time of its toast. */
export interface NoticeWaiting { id: string; time: string; traceparent: string; type: string; subject: string; data: { text: string; meaning: string; details?: NoticeDetails; kind?: "toast"; place?: string; time?: string } }
/** contracts mankit/v5 notice-send: a notice a page tells, any meaning but question. */
export interface PageNotice { text: string; meaning: string; details?: NoticeDetails }
/** Page-side only, never sent: the buttons drawn on the toast of the notice.shown that comes back with the notice's trace; a click runs onClick, then the toast leaves.
 * Their toast stays the longer of its time and 20 s; actions that arrive or go after it is drawn start its time again in full.
 * They are kept, also while the message waits, and dropped when its toast leaves (onLeave), on the first click of one of them (so it runs once), when the module refuses the message,
 * or past the 50 newest messages with actions, oldest first. */
export interface NotifyOptions { actions?: ButtonProps[] }
/** contracts mankit/v5 notice-send: a page question with its own choices. A choice's variant is page-side, never sent: danger draws its button red wherever it sits.
 * suggested is page-side too, never sent: the value of the choice taken when the person presses Enter (contracts question/v2). The choice it names is primary unless it is danger,
 * Enter in the name box picks it once the name matches, and with no name box the dialog opens with the focus on it, unless it is danger: the focus never opens on a danger choice (AskOptions says where it opens).
 * With no suggested, or one that names none of the choices, the last choice is primary unless it is danger, and is the one Enter in the name box picks.
 * Choice values must be unique: one value has one variant. */
export interface PageQuestion { text: string; details?: NoticeDetails; choices: { value: string; label: string; variant?: "danger" }[]; suggested?: string }
/** What ask() settles with: the chosen value (null when closed with Escape), or asked false when it was not asked: the server did not answer, refused, sent no notice.asked in time (up to about 20 s: 10 s for the POST and its answer, then 10 s for the notice.asked), or the page went away; so a changed draft stays.
 * code (the problem's type, left out with no problem body) and status (the HTTP status) are set only when the module refused the question. */
export type PageAnswer = { asked: true; value: string | null; remember?: boolean } | { asked: false; code?: string; status?: number };
/** ask()'s page-side options, never sent: remember is the label of a box under the choices, whose state comes back as the answer's remember (false on Escape);
 * name is the text to type before any choice but cancel, the value of the choice that cancels, goes on; the name box takes the dialog's focus.
 * A name with no cancel, or a cancel that is none of the choices' values, keeps every choice off until the name matches, so only Escape closes it before then.
 * Enter in the name box picks the question's suggested choice, else the last choice, once the name matches, and nothing before.
 * The first focus: with a name box, the name box; else the suggested choice unless it is danger, else cancel unless it is danger, else the first choice that is not danger,
 * else (no choices, or every choice danger) the question's title; never the dialog itself, and never a danger choice.
 * what is the exact change, a line drawn under the question and above the choices, and the dialog's description for a screen reader.
 * Two guards hold with or without options: an Enter or Space held from before the dialog opened (a repeat) picks nothing until a key goes down fresh in it,
 * nor does the keyup of a Space that did not go down fresh in it; and Escape settles null and bubbles no further than the dialog, so no bubbling page or window keydown listener sees it. */
export interface AskOptions { remember?: string; name?: string; cancel?: string; what?: string }
export interface UseNoticesProps {
  /** The product's own word on whether its server answers, as its status dot shows it. */
  answers: boolean;
  /** The product's notice.shown and notice.asked events, as given to Toasts. */
  events?: NoticeShown[]; onLeave?: (event: NoticeShown) => void; label?: string;
  /** The product's word in the outage message, "The <name>'s server is not answering."; default app. */
  name?: string;
  /** The notice module's route; left out or undefined, it is the default /api/notices, mankit's own route; an app whose contract names its own send route passes it (a Designer project page passes /api/projects/<project>/notices), and the hook never reads history (no GET). Each message and question is posted to the url it was queued with, also when the page has moved on since.
   * Only null or "" is none: nothing is POSTed, notify() resolves with undefined, ask() settles asked false, and the kit's info after an outage is shown only in the page,
   * as a toast and in waiting, the newest only, until a url is given. */
  url?: string | null;
}
/** What notify() rejects with when the module refuses the message: its message is the problem's detail, or the status the server answered.
 * code is the problem's type, undefined when the answer has no problem body; status is the HTTP status, always. */
export interface NoticeRefusal extends Error { code?: string; status: number }
export interface Notices {
  /** Sends the notice to the module; it shows as the notice.shown that comes back. Waits in the bell while the server does not answer.
   * Resolves with the notice.shown the module answers (its trace and id), or undefined when nothing was sent: no url, the page went away (also before the call), or an answer with no notice.shown, or one whose body is not read within 10 s (it counts as sent).
   * Rejects only when the module refuses it, with a NoticeRefusal. */
  notify(notice: PageNotice, options?: NotifyOptions): Promise<NoticeShown | undefined>;
  /** Sends the question after the messages already waiting; once picked, onLeave gets its notice.asked. */
  ask(question: PageQuestion, page?: AskOptions): Promise<PageAnswer>;
  /** The messages not sent yet, newest first, for the bell's NotificationCenter; each keeps the traceparent it is sent with. After them, newest first, the kit's outage info shown with no url, never sent, with its toast's kind and place. */
  waiting: NoticeWaiting[];
  /** The trace ids (a traceparent's 32 hex digits) of the questions this page has sent and still waits on: from the moment ask() queues one, before its POST, until it settles,
   * answered, not asked, refused, lost or with the page gone. A new array only when they change; read after the page went away, it is empty.
   * The page keeps a question's notice.asked in events until it is answered: a drawn question whose event leaves events stays waiting (and in asking) until the page goes away or its server stops answering. */
  readonly asking: readonly string[];
  /** Put once in the page in place of Toasts: the events' toasts, the outage error and the question dialog. */
  toasts: ReactElement;
}
export interface NotificationCenterProps { events?: (NoticeShown | NoticeWaiting)[]; title?: string; empty?: EmptyProps }
export interface EmptyProps { title?: string; text?: string; command?: string; action?: ButtonProps; small?: boolean }
export interface SkeletonProps { shape?: "card" | "rows"; lines?: number }
export interface Fact { label: string; tone?: Tone; num?: NumProps; text?: string; branch?: string; pill?: PillProps; error?: string }
export interface Product {
  name: string; href: string; kind?: string; variant?: "" | "planned" | "library"; focus?: boolean;
  marker?: PillProps; waiting?: CountProps; problem?: Problem; facts?: Fact[]; foot?: string; openHref?: string;
}
export interface Option { value: string; label: string; selected?: boolean }
export interface Select { name: string; label: string; options: Option[]; active?: boolean; onChange?: ChangeEventHandler<HTMLSelectElement> }
export interface Search { name?: string; label?: string; placeholder?: string; value?: string; onChange?: ChangeEventHandler<HTMLInputElement> }
export type View = "cards" | "list";
export interface ToolbarProps {
  search?: Search; filters?: Select[]; clear?: { label?: string; href?: string; onClick?: MouseEventHandler };
  count?: string; view?: View; onView?: (view: View) => void; primary?: ButtonProps; onSubmit?: (data: FormData) => void;
}
export interface ProductsProps {
  view?: View; onView?: (view: View) => void; toolbar?: ToolbarProps; columns?: string[]; items?: Product[];
  empty?: EmptyProps; problem?: Problem; loading?: boolean;
}
export interface PR {
  repo: string; number?: string; href?: string; repoHref?: string; author?: string; initials?: string; age?: string;
  draft?: boolean; title?: string; verb?: string; branch?: string; base?: string; files?: NumProps; added?: string; removed?: string;
  conflict?: string; review?: PillProps; ci?: PillProps; open?: string; compact?: boolean; problem?: Problem;
}
export interface PrListProps { items?: PR[]; empty?: EmptyProps; loading?: boolean }
export interface Mark { kind?: "point" | "past" | "today" | "span"; at: number; width?: number }
export interface Milestone { name: string; when: string; days?: string; focus?: boolean }
export interface MilestonesProps { label: string; total?: string; track?: Mark[]; items?: Milestone[]; empty?: EmptyProps }
export interface SectionProps {
  id?: string; title: string; count?: CountProps; why?: string; problem?: Problem; empty?: EmptyProps; loading?: boolean;
  more?: Link; failTitle?: string; children?: ReactNode;
}
export interface Column { label: string; num?: boolean; hidden?: boolean }
export interface Cell { text?: string; href?: string; sub?: string; num?: boolean; status?: StatusProps; pill?: PillProps; id?: string; star?: StarProps }
export interface Row { cells?: Cell[]; error?: string }
export interface TableProps { label?: string; columns?: Column[]; rows?: Row[]; empty?: EmptyProps; loading?: boolean; small?: boolean }
export interface TicketProps { title: string; href?: string; summary?: string; tags?: PillProps[]; turn?: string; age?: string; id?: string; focus?: boolean }
export interface FieldProps {
  id: string; name?: string; label: string; type?: string; value?: string; defaultValue?: string; placeholder?: string;
  onChange?: ChangeEventHandler<HTMLInputElement>; hint?: string; error?: string; secret?: boolean; saved?: string; savedAction?: ButtonProps;
}
export interface Tab { label: string; id?: string; href?: string; panel?: string; count?: CountProps; selected?: boolean }
export interface TabsProps { label: string; items?: Tab[]; onSelect?: (tab: Tab) => void }
export interface DialogProps { id: string; title: string; text?: string; cancel?: string; confirm: ButtonProps; open?: boolean; onClose?: () => void; onConfirm?: () => void; children?: ReactNode }
export interface ConfirmFormProps extends Omit<FormHTMLAttributes<HTMLFormElement>, "id" | "onSubmit"> {
  id: string; question: string; label?: string; confirmName?: string; onSubmit?: (data: FormData) => void; children?: ReactNode;
}
export type ActionType = "create" | "edit" | "move" | "focus" | "archive" | "close" | "delete" | "settings" | "connect" | "run";
export type ConfirmStyle = "name" | "yes-no" | "never";
export type ConfirmSource = "this app" | "default";
export interface ConfirmSettingsProps {
  action?: string; types?: string[]; app?: Record<string, string>; system?: string[]; hidden?: { name: string; value: string }[]; save?: ButtonProps; onSubmit?: (data: FormData) => void;
}
export interface Location { label: string; path: string; note?: string }
// The license answers' types; what each field means is said in the contracts schemas (mankit/v4 license-show and mankit/v3 license-list), and contracttest holds each field's name, optional mark and type to them.
export interface LicenseWindow { of: number }
export interface LicenseBuild { release: boolean }
export interface LicenseFile { id: string; place: "org" | "app"; for: string; lines?: Record<string, number[]>; issued: string; until?: string; daysLeft?: number; ended: boolean; keyId: string; window?: LicenseWindow; active: boolean }
export interface LicenseTrial { until: string; daysLeft: number; ended: boolean; window?: LicenseWindow }
export interface RefusedFile { id?: string; file: string; type: "refused"; reason: string }
export interface FeatureValue { name: string; purpose: string }
export interface LicenseFeature { id: string; title: string; covers: string; needs?: FeatureValue[]; tier: "free" | "enterprise"; on: boolean; by?: string; startsOff?: true; missing?: FeatureValue[]; from: "license" | "trial" | "none"; until?: string; variable?: string }
export interface LicenseCounts { free: number; enterprise: number; on: number; locked: number }
export interface LicenseShow { state: "free" | "trial" | "licensed"; endedOn?: string; sentence?: string; warn?: boolean; build: LicenseBuild; license?: LicenseFile; trial?: LicenseTrial; counts: LicenseCounts; features: LicenseFeature[] }
export interface LicenseList { licenses: LicenseFile[]; refused: RefusedFile[] }
/** One of GET /api/commands's commands (mankit/v4 commands): its thing-first name, whether this machine made it CLI only, and the variable that does (ADR-S04).
 * variable is optional, unlike in mankit/v4 commands, so a page on an older server (mankit/v3 commands, without it) still reads the list; the line then names no variable. */
export interface CommandEntry { name: string; cliOnly: boolean; variable?: string }
/** GET /api/commands's data: the app's command and its commands; each field's meaning is in the contracts schema. */
export interface CommandList { command: string; commands: CommandEntry[] }
/** commands is GET /api/commands's data, read by the part itself when left out; an action whose command it says is CLI only shows as such. */
export interface CliOnlyProps { commands?: CommandList }
/** The add-license part: id names its fields (give each on one page its own), label and variant are its button's; onAdded gets license show's answer once the license is taken (without it the page reloads). */
export interface LicenseAddProps extends CliOnlyProps { id?: string; label?: string; variant?: ButtonProps["variant"]; open?: boolean; onAdded?: (show: unknown) => void }
export interface LicensePanelProps extends CliOnlyProps { show: LicenseShow; add?: LicenseAddProps; actions?: ButtonProps[] }
export interface LicenseLightProps extends LicensePanelProps { id?: string; href?: string; open?: boolean }
/** true, or onSwitched: called with the feature list mankit answers once a switch went through (without it the page reloads). */
export type FeatureSwitches = boolean | { onSwitched?: (list: unknown) => void };
export interface LicenseFeaturesProps extends Partial<Pick<LicenseShow, "features" | "counts">>, CliOnlyProps { switches?: FeatureSwitches }
export interface LicenseProps extends CliOnlyProps { show: LicenseShow; list?: LicenseList; version?: string; switches?: FeatureSwitches; add?: LicenseAddProps; actions?: ButtonProps[] }
/** GET /api/config's data (mankit/v3 config-file); each field's meaning is in the contracts schema. */
export interface ConfigFile { path: string; text: string; version: string; hidden: string }
/** One problem of a refused save: its detail and its line, 0 when it names none. */
export interface LineError { line?: number; detail: string }
/** Without file or problem the section reads GET /api/config itself; errors and changed (its detail) draw a refused save, as the Go partial's cases do. file, problem, errors and changed are read once, when the section mounts: a later change of them redraws nothing. kind is the config file's kind (default Config; with an apiVersion as <apiVersion>:<kind>), as config.yaml has no header. When the app answers GET /api/schemas?kind=<kind>, the text is checked by the server as it is typed, Save is off while that check finds problems, and the caret's place shows notes and suggestions from the schema; a Form/YAML switch draws the same text as fields from the schema. */
export interface ConfigEditorProps extends CliOnlyProps { id?: string; kind?: string; file?: ConfigFile; problem?: string; errors?: LineError[]; changed?: string; onSaved?: (file: ConfigFile) => void;
  /** The app's own controls at the right of the head, such as a close button. */
  actions?: ReactNode;
  /** Told whether the text differs from the text given or last saved, each time that changes, so the app can ask before it closes the editor. */
  onDirty?: (dirty: boolean) => void }
/** A place a refused save names: its line, 0 or left out when it names none. */
export interface SavePlace { line?: number; path?: string }
/** One problem of a 400 (contracts' Problem): its detail and the places it names. */
export interface SaveProblem { detail?: string; message?: string; at?: SavePlace[] }
/** One value or key the app offers for a place: value is written, label shows (default value), swatch is a CSS colour and icon a short glyph or the app's own drawing (such as an SVG element)
 * shown beside it in the YAML view's suggestions and the Form's combobox, doc says what it means. */
export interface Suggestion { value: string; label?: string; swatch?: string; icon?: string | ReactNode; doc?: string }
/** How the app words a list item's row in the Form: label is its name (default the generic name), detail the grey line under it, value the chip at the right (none without it). */
export interface ItemSummary { label?: string; detail?: string; value?: string | ReactNode }
/** What the app's save or reload answers: the text as it is now, a 400's problems, a 409's detail, or any other problem's detail; nothing leaves the editor as it is. */
export type SaveAnswer = { text: string } | { errors: SaveProblem[] } | { changed: string } | { problem: string } | void;
/** One problem a check finds, as the app's check route (DocumentCheck) answers it: the line it is on (0 for none) and what is wrong. */
export interface DocumentProblem { line: number; detail: string }
/** A schema bundle as the app's schema route (DocumentSchema) answers it: the root schema's $id and every schema by its $id. */
export interface SchemaBundle { schema: string; schemas: Record<string, object>; [field: string]: unknown }
/** The app's own data for the editor. values gives the suggestions for a place (its keys and list indexes from the document root) whose schema lists no values; the YAML view lists them
 * and the Form's field is a combobox of them, with a swatch when one is given. keys gives the keys the app knows for a place beyond the schema's: they follow the schema's keys in the YAML view's
 * suggestions, each once, and the Form's card offers each one not written, with the schema's unset fields, under its one "+ add a field". icons gives a section's header glyph (a short text or emoji)
 * or drawing (such as an SVG element), drawn in a tile before its title; a section with none has no tile. summary words a list item's row from its place and its value (the item as plain data, null when unset);
 * an item it gives nothing for (undefined, or none of label, detail and value) keeps the generic row: its id or name, the first other field in grey and the rest at the right. */
export interface YamlEditorSource { values?: (path: (string | number)[]) => Suggestion[] | undefined; keys?: (path: (string | number)[]) => Suggestion[] | undefined; icons?: (path: (string | number)[]) => string | ReactNode | undefined;
  summary?: (path: (string | number)[], value: unknown) => ItemSummary | undefined }
/** title heads the section, path shows where the text is kept, name names the text (its file name), what names the document in the texts (default name).
 * The editor makes no calls itself: schema(kind) gives the schema for kind when the kind prop is given, else for the text's header ("<apiVersion>:<kind>"), asked again when the header changes; check(text, kind)
 * gives the text's problems, with the kind prop when given; a rejection (such as a header that names another kind) is shown as a note and Save stays on. Without them it uses fetchSchema and fetchCheck at
 * schemas (default /api/schemas); when both a function and schemas are given, the function wins.
 * schema is asked again only when the kind or the header changes, and check only when the text or the schema does: a new function alone is not asked, so the app need not memoise them. With no schema (undefined) it is a plain editor. text is read once, when the editor mounts; onReload's answer replaces it.
 * The editor never writes: onSave gets the text and the text it replaces; Save and Reload are off without them. busy marks a save the app has out. form: false keeps the Form view off.
 * The YAML view lists suggestions at the caret (the arrows choose, Enter or Tab puts one in, Escape closes the list), shows a key's type, description and example under the pointer, underlines each error on its line,
 * counts the errors or changes at its foot, and has Cancel, which puts back the text it was given or last saved; an error's popup stays inside the editor, over its line when there is no room under it.
 * The Form's maps and lists count their items, and their add names the item from the schema. A card shows only its written and required fields, and offers the rest under "+ add a field";
 * an added field starts with its schema's default, else its first value or the app's first suggestion, else a number's minimum or 0, false or "". An emptied text is written "" (a number "key:")
 * in its place; a key its parent does not require is taken away only by its row's Remove (a choice's Clear). A key is not repeated beside a title that is the same text (a capital letter makes it other).
 * Markdown (contentMediaType text/markdown or format markdown), text/plain-multiline and a value with a new line are a growing text area, written as a block scalar; a field keeps its shape while it is typed in.
 * source is the app's own data (values, keys, icons, summary). values is the older form of source.values and keeps working; source.values wins when both are given.
 * actions are the app's own controls, drawn at the right end of the head row after the Form/YAML switch; the head's title is in mono when it is the file's name, and an envelope's kind and apiVersion stand before the switch.
 * onDirty is told whether the text differs from the text the editor was given or last saved, each time that changes, so the app can ask before it closes the editor.
 * readOnly shows the text without letting it change: the YAML text area takes no typing, paste, cut or Ctrl/Cmd+/ comment (folds still open and close), no suggestions open,
 * the Form's fields are read only with no add, remove or clear, and Save, Save again and Cancel are not drawn; note, under the head, can say why. */
/**
 * The YAML view colours the text, folds blocks (the gutter's buttons, or Ctrl/Cmd+Alt+[ on the caret's block and Ctrl/Cmd+Alt+] on a folded line)
 * and comments the selected lines out and back in (Ctrl/Cmd+/).
 * Suggestions from the schema, or from `values`, open at the caret once a word is typed, or with Ctrl+Space; the arrows choose one,
 * Enter or Tab puts it in and Escape closes the list. With no list open, Enter and Tab type as they always do.
 * A key's schema help (name, type, description, example) shows under the pointer, and under the caret's key while the text has focus.
 * A problem underlines its value and shows on its line; Save stays off while the text is the one a 400 refused. Cancel puts back the given text.
 * A problem's popup shows while the pointer is on its underline, and for the caret's line while no suggestions are open; it stands under the problem's line from its column, or over it when the caret's line is below.
 * In the Form, a choice of up to five values is a radio group the arrow keys move through, with Clear to unset it; a const has no Clear.
 * A document of apiVersion, kind and spec (an envelope) shows spec's sections at the top, its apiVersion and kind read-only in the head row, and metadata after them.
 * A field's or section's description pops up on its label; only errors show under the controls. A "+ add" names the item by its schema's title, else by its key in the singular when that is clear ("styles" a style), else says only "+ add". A list of sections is one row per item (its id, name, key or title, and its other fields in short);
 * a press opens its fields under it, one item at a time, and add opens the new item.
 * The Form takes the `if`/`then`/`else` branch that holds; an `if` is checked only by `$ref`, `const`, `enum`, `type`, `required`, `properties`,
 * `pattern`, `allOf`, `anyOf`, `oneOf` and `not`, so a keyword other than these (`minimum`, `items`, `minLength`...) always holds.
 * A place not written yet reads as an empty map.
 */
export interface YamlEditorProps { id?: string; title: string; path?: string; name: string; what?: string; text?: string; schemas?: string; kind?: string; form?: boolean;
  schema?: (kind: string) => Promise<SchemaBundle | undefined>; check?: (text: string, kind?: string) => Promise<DocumentProblem[] | undefined>;
  source?: YamlEditorSource; values?: (path: (string | number)[]) => Suggestion[] | undefined;
  actions?: ReactNode; onDirty?: (dirty: boolean) => void;
  onSave?: (text: string, replaces: string) => SaveAnswer | Promise<SaveAnswer>; onReload?: () => SaveAnswer | Promise<SaveAnswer>; busy?: boolean; readOnly?: boolean; note?: ReactNode; children?: ReactNode }
export interface LocationsProps { home?: string; items?: Location[] }
export interface DrawerProps { id: string; title: string; open?: boolean; onClose?: () => void; children?: ReactNode }
export interface LightDetail { label: string; value: string }
export interface LightConfirm { text: string; label: string; action?: string; hidden?: { name: string; value: string }[]; onConfirm?: () => void }
export interface LightAction { label: string; variant?: "danger"; href?: string; opens?: string; onSelect?: () => void; confirm?: LightConfirm }
export interface LightProps { id: string; tone?: Tone; icon?: string; label: string; href?: string; title?: string; text?: string; details?: LightDetail[]; actions?: LightAction[]; open?: boolean; children?: ReactNode }
export interface BarActionProps { button: ButtonProps; action: string; target?: string; count?: CountProps }
export interface BarProps { app: string; sub?: string; href?: string; pages?: Link[]; apps?: Link[]; status?: StatusProps[]; license?: LicenseLightProps; lights?: LightProps[]; actions?: BarActionProps[]; noTheme?: boolean; children?: ReactNode }
export interface HeadProps { crumb?: Link[]; title: string; lede?: string; actions?: ButtonProps[] }
export interface Build { version?: string; branch?: string; commit?: string; dirty?: boolean; released?: boolean }
export interface FooterProps { version?: string; versionHref?: string; branch?: string; fresh?: StatusProps; links?: Link[] }
export interface RailGroup { label?: string; links: Link[] }
export interface ShellProps { build?: Build; bar: BarProps; rail?: RailGroup[]; header?: HeadProps; notice?: NoticeProps; footer?: FooterProps; wide?: boolean; children?: ReactNode }

export function Icon(props: { name: string }): ReactElement;
export function Status(props: StatusProps): ReactElement;
export function Pill(props: PillProps): ReactElement;
export function Count(props: CountProps): ReactElement | null;
export function Star(props: StarProps): ReactElement;
export function Num(props: NumProps): ReactElement;
export function Button(props: ButtonProps): ReactElement;
export function ErrorBox(props: Problem): ReactElement;
export function Notice(props: NoticeProps): ReactElement;
export function Toasts(props: ToastsProps): ReactElement;
export function NotificationCenter(props: NotificationCenterProps): ReactElement;
/** Lets a page tell its own messages through mankit's notice module (POST to url, mankit/v5 notice-send), and holds them while the server does not answer. */
export function useNotices(props: UseNoticesProps): Notices;
export function Empty(props: EmptyProps): ReactElement;
export function Skeleton(props: SkeletonProps): ReactElement;
export function ProductCard(props: Product): ReactElement;
export function ProductRow(props: Product): ReactElement;
export function Products(props: ProductsProps): ReactElement;
export function PrItem(props: PR): ReactElement;
export function PrList(props: PrListProps): ReactElement | null;
export function Milestones(props: MilestonesProps): ReactElement;
export function Section(props: SectionProps): ReactElement;
export function Table(props: TableProps): ReactElement;
export function Ticket(props: TicketProps): ReactElement;
export function Field(props: FieldProps): ReactElement;
export function ViewToggle(props: { view?: View; onView?: (view: View) => void }): ReactElement;
export function Toolbar(props: ToolbarProps): ReactElement;
export function Tabs(props: TabsProps): ReactElement;
export function Crumb(props: { items?: Link[] }): ReactElement;
export function Dialog(props: DialogProps): ReactElement;
export function ConfirmForm(props: ConfirmFormProps): ReactElement;
export const actionTypes: ActionType[];
export function resolveConfirm(app: string | undefined, def?: ConfirmStyle): { style: ConfirmStyle; source: ConfirmSource };
export function ConfirmSettings(props: ConfirmSettingsProps): ReactElement;
export function Locations(props: LocationsProps): ReactElement;
export function License(props: LicenseProps): ReactElement;
export function YamlEditor(props: YamlEditorProps): ReactElement;
/** The YamlEditor's default schema function: the bundle for kind from GET <base>?kind= (default /api/schemas), or undefined when it fails. */
export function fetchSchema(kind: string, base?: string): Promise<SchemaBundle | undefined>;
/** The YamlEditor's default check function: text's problems from POST <base>/check (default /api/schemas), with ?kind= when kind is given; a refusal rejects with an Error of its detail, any other failure is undefined. */
export function fetchCheck(text: string, kind?: string, base?: string): Promise<DocumentProblem[] | undefined>;
export function ConfigEditor(props: ConfigEditorProps): ReactElement;
export function LicenseBadge(props: Pick<LicenseShow, "state" | "warn">): ReactElement;
export function LicensePanel(props: LicensePanelProps): ReactElement;
export function LicenseLight(props: LicenseLightProps): ReactElement;
export function LicenseFeatures(props: LicenseFeaturesProps): ReactElement;
export function LicenseAdd(props: LicenseAddProps): ReactElement;
export function Drawer(props: DrawerProps): ReactElement;
export function ThemeToggle(): ReactElement;
export function Light(props: LightProps): ReactElement;
export function Bar(props: BarProps): ReactElement;
export function BarAction(props: BarActionProps): ReactElement;
export function PageHeader(props: HeadProps): ReactElement;
export function PreviewBanner(props: Build): ReactElement | null;
export function Footer(props: FooterProps): ReactElement;
export function Rail(props: { groups?: RailGroup[] }): ReactElement;
export function Shell(props: ShellProps): ReactElement;

/** A stream as EventsConsole reads it: what the browser's EventSource gives. */
// Its handlers take any event, as the browser's EventSource types each by its own.
export interface ConsoleStream { onopen: ((e: any) => void) | null; onmessage: ((m: any) => void) | null; onerror: ((e: any) => void) | null; readonly readyState: number; close(): void }
/** A feed of messages, as the console reads one: it calls the handlers and gives back how to stop. */
export type ConsoleSource = (on: { message: (m: { data: string; lastEventId?: string }) => void; open: () => void; error: (closed: boolean) => void }) => () => void;
export interface EventsConsoleProps {
  /** GET /api/events with ?replay=, a CloudEvent (contracts event/v2) per message; default /api/events?replay=200. */
  eventsUrl?: string;
  /** GET /api/logs, a log record (contracts mankit/v5 log-record) per message; default /api/logs. */
  logsUrl?: string;
  /** Opens a stream; default openStream, the browser's EventSource with the page's cookie. */
  open?: (url: string) => ConsoleStream;
  /** GET /api/events/history, a page of kept events (contracts mankit/v5 event-history) read by Load older and by the filters; default eventsUrl's path and /history, with those of its filters the page takes too (type, subject, actor, source, text, since, until). "" reads no history. */
  eventsHistoryUrl?: string;
  /** GET /api/logs/history, a page of the kept log (contracts mankit/v5 log-history); default logsUrl's path and /history, with those of its filters the page takes too (level, text, since, until). "" reads no history. */
  logsHistoryUrl?: string;
  /** Asks a history page; default fetchJSON, a GET with the page's cookie. init.signal aborts a page no longer wanted (a filter changed, the console unmounted); a fetchPage that takes only the url works too. A 404 hides Load older, and the tab works on its live rows alone. */
  fetchPage?: (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;
  tab?: "events" | "logs";
  /** `event:` names to read besides unnamed messages; mankit's streams name none. */
  names?: string[];
  /** A stream closed on this machine (mankit answers 404 feature_env_off): true, or the variable that closed it. It opens no stream and says "off on this machine", never a license word. */
  off?: { events?: boolean | string; logs?: boolean | string };
  /** A tab the console's own license keeps closed (the console is Pro) opens no stream and says so: true for the kit's words ("Your license doesn't include this."), or the app's own, such as the tier that opens it. */
  locked?: { events?: boolean | string; logs?: boolean | string };
  /** The most live rows each tab keeps; default 1000. With history read back, a tab holds at most 5000 rows in all (at least 1000 read back), letting go of those farthest from the view, to be read again. */
  keep?: number;
  /** How often, in ms, what a screen reader hears of the count (a hidden live region) may change while the list follows; the count shown is always the list's. Default 3000. */
  countEvery?: number;
  label?: string;
  /** An action for an event's subject, such as selecting its thing on the board; given one, the subject is a button that runs it, labelled with `label` ("Select fern-1 on the board"), else "Open <subject>". The label must hold the subject's text as shown, so a reader who says what they see can press it (WCAG label in name). Undefined leaves the subject as text. */
  subjectAction?: (row: ConsoleEventRow) => (() => void) | { run: () => void; label: string; text?: string; title?: string } | undefined;
  /** A source for a tab in place of a stream of the console's own, such as one the app already reads; a tab's source runs only while the tab is shown. Keep each source the same between renders (define it outside the component or memoize it): a new function each render reconnects each time. A changed source keeps the rows already shown; Clear empties them. */
  sources?: { events?: ConsoleSource; logs?: ConsoleSource };
}
/** `trace` is the trace id of the event's W3C traceparent, the record's `traceparent` attribute for a log row; empty when it has none. */
export interface ConsoleEventRow { id: string; time: string; actor: string; source: string; type: string; subject: string; result: string; trace: string; tone: Tone; /** A <product>.stream.gapped event: events were missed here. */ gap: boolean; raw: unknown }
export interface ConsoleLogRow { id: string; time: string; level: string; tone?: Tone; number: number; actor: string; message: string; trace: string; raw: unknown }
/** The console like a browser's devtools: Events and Logs, each live with filters, Pause and Continue; one Trace filter for both shows a trace's chain. */
export function EventsConsole(props: EventsConsoleProps): ReactElement;
export function openStream(url: string): ConsoleStream;
export function fetchJSON(url: string, init?: { signal?: AbortSignal }): Promise<Response>;
export function eventRow(e: Record<string, unknown>): ConsoleEventRow;
export function logRow(r: Record<string, unknown>): ConsoleLogRow;

/** A rule as contracts rule-kit/v2 rule.schema.json writes it (naywee/rule-kit/rule/v2); a notify may say what it means in as, and a rule/v1 file reads as its upgrade. */
export interface RuleAction { run?: { program: string; args?: string[]; env?: Record<string, string> }; event?: { type: string; data?: Record<string, unknown> }; notify?: { to: string; text: string; as?: string } }
export interface Rule { apiVersion: string; kind: "Rule"; metadata: { id: string }; spec: { description: string; given: { source: string }; when: { event: string; data?: Record<string, unknown> }; then: RuleAction[] } }
/** What GET /api/rules answers as data (RuleList): the rules as rows, each with its file, runs and lastFired (null when it never ran), and the summary rule-kit counts. */
export interface RuleListRow { rule: Rule; file: string; runs: number; lastFired: string | null }
export interface RuleListData { rows: RuleListRow[]; summary: { rules: number; runsToday: number; needFix: number; matched: number } }
/** What GET /api/rules/{id} answers as data (RuleShow): the rule, its file, the file's text as written and the check's problems. */
export interface RuleShowData { rule: Rule; file: string; text: string; problems: { title?: string; detail?: string }[] }
/** One run of a rule, as rule test and rule log answer it (RuleRunList): each action with its result; a run action's env holds only names. */
export interface RuleRunAction { run?: { program: string; args?: string[]; env?: string[] }; event?: { type: string; data?: Record<string, unknown> }; notify?: { to: string; text: string }; result: "ok" | "failed" | "skipped" | "dry"; error?: { code: string } }
export interface RuleRun { apiVersion: string; kind: "RuleRun"; metadata: { rule: string; event: string }; spec: { type: string; source: string; traceparent: string; startedAt: string; endedAt?: string; actions: RuleRunAction[] } }
/** The routes RulesPanel and RuleForm read and post to: a copy of rule-kit's routes/routes.go, which is their home. */
export const ruleRoutes: { rules: string; check: string; test: string; log: string; menu: string };
/** Reads a rule-kit route that only reads (no Accept-Contract): { data } when it answers kind, else the problem's words and the answer's problems. */
export function readRules(url: string, kind: string): Promise<{ data?: unknown; problem?: string; errors?: { detail?: string; title?: string; reason?: string }[] }>;
export interface RulesPanelProps {
  id?: string;
  /** Whether the rules feature is on, as the product's license show row says; false shows "Rules are off" and reads nothing. */
  on?: boolean;
  /** The product's switch for the feature, such as its LicenseFeatures row; shown in the head. */
  rulesSwitch?: ReactNode;
  /** New rule: Button props the product gives, such as an href to its rule form. */
  create?: ButtonProps;
  /** Button props that open a rule in the product's rule form. */
  formFor?: (id: string) => ButtonProps | undefined;
  /** Button props that open a rule's file in the product's YamlEditor. */
  yamlFor?: (id: string) => ButtonProps | undefined;
}
/** A machine's rules (GET /api/rules, ?q= the search, with GET /api/rule-check's refused files) under the answer's summary line, each with when it last fired or never, one rule's page with its last run (GET /api/rule-log?rule=<id>&order=newest&limit=1), Test (POST /api/rule-test, through serve's gate) and the run log (GET /api/rule-log?order=newest&limit=50, ?rule= the rule picked). */
export function RulesPanel(props: RulesPanelProps): ReactElement;
/** One product's lists for the rule form, as GET /api/rule-menu answers them (Menu, by product id): its noun, the things a rule may name, the events with their fields, its commands and where it may tell. */
export interface RuleMenu {
  noun: string;
  things: { name: string; title: string }[];
  events: { type: string; name: string; data: { name: string; type: "string" | "number" | "integer" | "boolean" | "object" | "array" | "null"; description: string }[] }[];
  commands: { program: string; name: string; args: string }[];
  notifyTo: { to: string; name: string }[];
}
/** What a save answers (RuleSaved): the rule as written and the file it is in. */
export interface RuleSaved { rule: Rule; file: string }
/** What a delete answers (RuleDeleted): the rule's id and the file removed. */
export interface RuleDeleted { id: string; file: string }
export interface RuleFormProps {
  /** Prefix of the form's element ids; default "rule". */
  id?: string;
  /** The id of the rule to change, read from GET /api/rules/{id}; without it the form makes a new rule. */
  rule?: string;
  /** The YAML tab's schema route, as YamlEditor takes it. */
  schemas?: string;
  /** Called with what rule-kit answers once the rule is written. */
  onSaved?: (saved: RuleSaved) => void;
  /** Called with what rule-kit answers once the rule is deleted. */
  onDeleted?: (deleted: RuleDeleted) => void;
  /** Try it out, the product's: it gets the rule as the form holds it and decides on what it runs, a practice copy or the real thing. Without it there is no Try it out. */
  tryIt?: (rule: Rule) => void;
  /** GET /api/commands's data, when the app has read it; else the form reads it. Save or Delete whose command (rule create, rule edit, rule delete) is CLI only is disabled, with a line to run it in a terminal. */
  commands?: CommandList;
}
/** One rule made or changed, in a form with the menu's lists or as YAML, saved as its file's text ({ text }, rule-kit/v2 rule-save) and deleted through serve's gate; editing, a Changed line says what differs from the rule as read. */
export function RuleForm(props: RuleFormProps): ReactElement;
