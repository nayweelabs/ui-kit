# ui-kit
The org's shared UI kit: shell, tokens and components for every web app

One set of colour and size names, one page frame, and 20 parts (product card, PR item, milestone strip, section with its own error box, and the small parts they are made of). Go apps take HTML partials, Vite apps take thin React wrappers, and both load the same CSS.

## Look at it

```sh
go run ./cmd/ui-kit-preview            # http://127.0.0.1:7790
go run ./cmd/ui-kit-preview -addr 127.0.0.1:7791
```

The gallery shows every part in every state, light on the left and dark on the right (`/?themes=one` for one theme, `/?part=pr-item` for one part). Three example pages are built only from the kit: `/focus` (the control room), `/products` (cards or list, filtered on the server) and `/admin` (the left rail, tabs and live dialogs). `/brand` shows every logo on light and dark, and the favicons.

## In a Go app

```go
import kit "go.naywee.com/ui-kit"

mux.Handle(kit.Prefix, kit.Assets())                         // /ui-kit/brand, /ui-kit/css, /ui-kit/fonts, /ui-kit/js
tpl := template.Must(kit.Templates().ParseFS(views, "views/*.html"))
```

```html
{{template "ui/shell" .Page}}                                 <!-- a whole page -->
{{template "ui/pr-item" .PR}}                                 <!-- one part -->
{{template "ui/pill" (pill .CI.Tone .CI.Label)}}
```

The data each partial takes is a Go type in `types.go` (`kit.Page`, `kit.Section`, `kit.Product`, `kit.PR`, …). The server works out every value, tone and label; the partial only draws it. `kit.HTML` draws a partial into `template.HTML`, ready to be a section's body.

A section that reads something slow loads on its own: give `kit.Section` a `Src`, the address of the section's own HTML, and a `Full`, the page drawn whole on the server. The shell then comes at once with the section's skeleton; `kit.js` fetches every lazy section in parallel and puts each in its place, and a fetch that fails shows that section's error box with Retry. A GET form inside a loaded lazy section, such as its toolbar, reloads only that section and keeps its values in the address. Set `kit.Page.Full` too, and a browser without JavaScript goes straight to the whole page. Give a section an `Again`, the page with its sources read again (`?fresh=1`), and its head holds a Read again button: `kit.js` reloads only that section, from its `Src` with `fresh=1` added and its current sort or filter kept, so the server reads that section's sources again; without JavaScript it is a link to `Again`. While it reloads, the button spins and the section dims under a thin bar; then "Updated" shows beside the button for a few seconds and is announced (`aria-live`). Beside the button, `ui/read-at` says when the section's sources were last read ("read 10:42", the exact time on hover): a lazy section draws it empty and `kit.js` fills it from the `UI-Read-At` header (RFC 3339) of the section's HTML, so the server sends the time its sources were really read, not the time of the page. A section drawn whole takes a `kit.ReadAt` in `Read`, and the bar shows the page's in `kit.Bar.Read`. `/lazy` in the preview shows all of it.

When a toolbar or the cards/list toggle changes the address without a reload, links drawn with the old address would lose the change. Mark them, and `kit.js` keeps them current:

| Mark | Go field | Drawn as | Kept current |
|---|---|---|---|
| A link that carries the page's query | `Carry` on `kit.Link`, `kit.Tab`, `kit.Button`: its own query values, space-separated | `data-ui-carry="fresh"` | the link takes the page's new query; its own values (here `fresh`) stay as its `Href` had them |
| A lazy light's address of the page | `Back` on `kit.Light`: the name of `Src`'s value | `data-ui-back="back"` on the lazy box | that value of `data-ui-src` becomes the page's address |
| A form's address of the page | `Back` on `kit.Hidden` | `<input type="hidden" … data-ui-back>` | its value becomes the page's address |

The server draws every one of them right for the first load: a carried link's `Href` already holds the page's query (a Read again link `/?pr_sort=newest&fresh=1` with `Carry: "fresh"`; a tab `/product/x?pr_sort=newest&tab=board` with `Carry: "tab"`). A reload (F5) asks the server again and needs none of it.

A link inside a lazy section can change only that section's view, like a toolbar does: give it `data-ui-section-link` and an `href` to the page with the new query (an `<a>` in an inline SVG works too). `kit.js` makes that the address and reloads only the section from its `Src` with the new query; without JavaScript, or with a modifier key, it is a plain link to the page.

A status light (`kit.Light`, in `kit.Bar.Lights`) is a dot, an icon and a word in the top bar for one connection, such as GitHub. It is a link to the app's full page for it; `kit.js` makes it open a popover under it with the facts (`Details`) and an Actions menu. An action links, opens a dialog of `Dialogs` (a `kit.Dialog` whose `Body` holds its fields), or asks once more inside the popover (`Confirm`) before it posts. Give it a `Src` and the bar draws it grey at once and fetches it, like a lazy section.

A page's own actions (`kit.BarAction`, in `kit.Bar.Actions`) sit in the top bar left of the theme switch, such as Open design. Each is a form that posts to `Action`, in `Target` when set (`_blank` for a new tab), with the action's `Button` as its submit button, so in Go it asks first as any kit button does (`Confirm`), and an optional `Count` beside it. React: `Bar`'s `actions`; React's `Button` has no confirm today.

### A change asks first

Every change asks before it is made (the org rule), and the user picks how, per action type. The types are the same words in every product (`kit.ActionTypes`): create, edit, move, focus, archive, close, delete, settings, connect, run. Each type asks in one of three ways: `name` (type the name to go ahead), `yes-no`, or `never`. By default every type asks yes-no, delete included. A change to the system itself (uninstalling, removing a token, dropping data, deleting a board) asks for the name; the product names those changes, and the user can still pick another way.

The choices live in this app's own config only; a type it does not set takes the change's default. The server reads them and draws each button the way its type asks, passing the default: `kit.AskYesNo`, or `kit.AskName` for a change to the system itself.

```go
style, source := kit.ResolveConfirm(appCfg.Confirm["delete"], kit.AskYesNo) // source: "this app" or "default"
btn := kit.Button{Label: "Delete card", Variant: "danger", Type: "submit"}.Ask(style, "Delete card 20261102-e472?", "20261102-e472")
```

`Ask` sets the button's `Confirm` (the question), `ConfirmName` (only for `name`); for `never` it leaves them empty and the form is sent at once. `kit.js` asks the question in the kit's dialog before the form is sent: the question, Cancel (it gets first focus), and a button that repeats the verb. With a name, the dialog says "Type 20261102-e472 to go ahead" and the button works only once the text is exactly the name; the text box gets first focus. Escape or Cancel sends nothing; the confirm button sends the form with the pressed button's name and value, and nothing more.

`kit.js` stops a marked form in the capture phase, before any handler of the app sees it, so no app code can send it first; only the answered form goes on. A browser without `requestSubmit` still asks, then sends the form itself with the pressed button's value; one without `<dialog>` asks with its own question.

This ask is the page's own; the yes a server takes is its gate's (mankit `serve`, ADR-S04).

| Mark | On | Means |
|---|---|---|
| `data-ui-confirm="Save the settings?"` | a form or its submit button | ask this question before the form is sent |
| `data-ui-confirm-name="20261102-e472"` | the same element | the user types this name before the confirm button works |
| `data-ui-confirm-label="Save"` | the same element | the confirm button's words; default, the pressed button's text |

The Settings page draws `ui/confirm-settings` from a `kit.ConfirmSettings`: `Action`, the product's `Types`, this app's values in `App`, and in `System` the types that have a verb changing the system itself. Each row shows the style in use and whether this app sets it or it is the default (a `this app` or `default` tag); a `System` type says the real default, "Ask y/N · name for changes to the system" (also beside Don't ask, since a remembered `never` never silences a change to the system), and four choices: Type the name, Ask y/N, Don't ask, and Use the default, which drops this app's own value.

The form posts `confirm.<type>`, a style or `default`. `kit.ConfirmChoices(r.PostForm, types)`, with the same `Types` the form was drawn with, returns a choice for exactly those types: keep each style in this app's config, and drop each type that says `default`.

In React: `<ConfirmForm id question label confirmName onSubmit>` around a form's fields, `resolveConfirm(app, def)` (this app's value for the type and the change's default, `yes-no` when left out; gives `{style, source}`), `actionTypes` and `<ConfirmSettings action types app system onSubmit>`. Without JavaScript the form is sent at once, without asking. A form that posts to a page listing the exact changes needs no dialog: that page is the question. `/admin` in the preview has Restart (asks yes-no) and Delete (a change to the system itself, asks for the name); the gallery shows the Settings rows.

### Where things are kept

Every product's Settings page says where it keeps its files, with `ui/locations`. The server passes the real paths, resolved through mankit's `home`; the kit shows the home folder as `~`, and each path is a copy button that copies the full path.

```go
kit.Locations{Items: []kit.Location{
	{Label: "This app’s config", Path: configPath}, // ~/.config/naywee/<product>/config.yaml
	{Label: "This app’s data", Path: dataDir},     // ~/.local/share/naywee/<product>/
}}
```

`Home` sets the folder shown as `~`; left empty, it is the home of the user the server runs as. In React, `<Locations home items>` draws the same; pass `home`, since a browser does not know it.

### License and features

Every product's Settings page shows its license and its features with `ui/license`, from a `kit.License`: in `Show` the data of the app's `GET /api/license` (`<app> license show`) and in `List` the data of its `GET /api/licenses` (`<app> license list`), each as it is (their JSON decodes straight into them). What each field means is said once, in the contracts schemas (mankit/v4 license-show and mankit/v3 license-list); the kit draws the answers as given and decides nothing. The page adds the build's `Version`, the add-license part in `Add` and its own buttons in `Actions`. `ui/license-features` is the features table alone, from `Show`. In React, `<License show list>` and `<LicenseFeatures>` take the same answers; a test draws the Go cases (`testdata/golden/license-cases.json`) in React and checks each against its golden. The Go and React types are written by hand and held to the schemas by the tests in `contracttest/`, a module of its own so the kit's module never requires contracts: each field's name, whether it may be left out and, in React, its type.

To let people switch features there, the page sets `Switches: true`. Each switch is drawn from its license show row (`Show.Features`) and posts to mankit's feature route (`features/cli` Routes): `POST /api/features/<id>/enable` when the row is off, `/disable` when it is on. Writes go through serve's confirm gate, so kit.js asks nothing first: on 428 it shows the Question's `detail` in the kit's confirm dialog (the feature's id to type when its style is `type_name`), then posts again with `confirm=<the Question's id>`, and `remember=yes` when Remember my answer was ticked (offered when the Question names its `action` and is no change to the system itself); a refusal or other problem (such as 400 refused `feature_locked`, answered before any question) shows its `detail` in the table; a switch that went through reloads its lazy section, else the page. A row a license locks (`by: license`, as the State column says) shows a locked switch with the lock icon and why. In React, `<License switches>` or `switches={{ onSwitched }}` does the same, and `onSwitched` gets the feature list mankit answers instead of the page reloading.

To let people add a license there and in the License panel, the page sets `Add` to a `kit.LicenseAdd` (`ui/license-add`): its button (`Label`, "Add a license" when empty, and `Variant`) opens a form where the person picks the license file or pastes it, and keeps it "for this app" or "for every app it names". kit.js posts the file's content as the request body (JSON) to mankit's license route (`licenses/cli` Routes), `POST /api/licenses`, with `?org=true` for every app it names, through the same gated post as the switches: on 428 it asks the Question in the kit's dialog ("license" to type when its style is `type_name`), then posts the same body again with `confirm=<the Question's id>`; a refused file (a bad signature, the wrong place, ..., answered 400 before any question) shows its `detail` in the form; a license that was taken reloads its lazy section, else the page. Give each part on one page its own `ID`, which names its fields; when empty it is `license-add-section` in the License section and `license-add-panel` in the License panel (`license-add` for the part on its own). A `<noscript>` line says adding a license needs JavaScript, and a hint says the picked file is used when text is pasted too. A plain form cannot send a JSON body, so without kit.js the form sends nothing. In React, `<License add={{ label, variant, onAdded }}>` or `<LicenseAdd>` on its own does the same, and `onAdded` gets license show's answer instead of the page reloading. While a switch's or the form's post is out it is `aria-busy` (the form's submit button too) and ignores more presses. `testdata/gate-answers.json` lists serve's gate answers and what the kit makes of each; kit.js and React are tested against every case.

Every product's top bar shows the license badge, free for everyone (ADR-L3): set `kit.Bar.License` to a `kit.LicenseLight` with `Show`, the same `GET /api/license` data, `Href`, the app's Settings page, and in `Add` the add-license part. The badge (`ui/license-badge`, also the Settings card's) says Free, Trial or Licensed from `state`, and only the answer's `warn` gives it the warn colour. kit.js opens the License panel under it (`ui/license-panel`): the badge, the `sentence` as given, the add-license part, the actions and the features table. The kit builds no text and holds no day rule. In React, `<Bar license={{ href, show, add }}>`, or `<LicenseLight>`, `<LicensePanel>` and `<LicenseBadge>` on their own.

### Config file

Every product's Settings has a "Config file" tab (ADR-S04), drawn with `ui/config-editor` from a `kit.ConfigEditor`: in `File` the data of the app's `GET /api/config` as it is (mankit's config door, `settings/cli` Routes; its JSON decodes straight into `kit.ConfigFile`), or, when that failed, its problem's `detail` in `Problem`, which says how to mend the file with `config apply`. What each field means is said once, in the contracts schema (mankit/v3 config-file). The section shows the file's path, a note that secret values show as the `hidden` placeholder and are kept when left as they are, and the text in a plain text area with line numbers. Save sends `PUT /api/config` with `{text, version}` through serve's gate, as a switch posts: kit.js asks the Question in the kit's dialog (`config.yaml` to type, as a config change is a change to the system itself), then sends it again with `confirm=<the Question's id>`. A refusal (400) lists each problem's places, each with its problem's own `detail`, a place with a line as a button that selects the line, and marks the line number; a refusal with reason `changed` (409: the file changed since it was read, or a yes that came too late) shows its `detail` with Save again and Reload; any other problem shows its `detail`. A save that went through, and Reload, reload the lazy section, or the page; Reload, and Read again on a lazy section holding the text, ask first when the text was edited. The form is `autocomplete="off"`, so a browser never puts back an old version after a reload. `ID` names the text area (`config-file` when empty); `Errors` and `Changed` (its detail) draw a refused save for the gallery, and an app leaves them out. Without kit.js nothing is saved. In React, `<ConfigEditor>` reads `GET /api/config` itself (or takes `file` or `problem`), draws the saved file from the PUT's answer and hands it to `onSaved`. When the app gives the config file's schema (mankit's `GET /api/schemas?kind=Config`, a DocumentSchema; `kind` names another kind or version), React's editor also sends the text to `POST /api/schemas/check?kind=Config` after a pause in typing, marks each problem's line and keeps Save off while the text as it is has problems, and shows the schema's note and suggestions at the caret, and a Form/YAML switch draws the same text as fields from the schema, hex colour fields with a picker, writing each change into the text with comments and order kept; the browser validates nothing, and with no schema, or a check that fails, it is the editor above. The React wrappers import the `yaml` package, so `yaml` is a required peer: every app that uses them installs it. `testdata/config-answers.json` lists the PUT body and the door's answers and what the section makes of each; kit.js and React are tested against every case, contracttest holds the body and each answer to their schemas, and a test draws the Go cases (`testdata/golden/config-cases.json`) in React against their goldens.

Any other YAML document is edited with React's `<YamlEditor>`, its own module in `react/yaml-editor.js` (React only, re-exported by `react/index.js`, types in `react/index.d.ts`). It makes no calls itself: `schema(kind)` gives the schema for the `kind` prop when given, else for the text's header (`apiVersion` and `kind`), again when the header changes, and `check(text, kind)` gives the text's problems; a rejection (such as a header that names another kind) shows as a note. Without them it uses `fetchSchema` and `fetchCheck`, small exports an app can wrap, at `schemas` (`GET /api/schemas?kind=<apiVersion>:<kind>`, a DocumentSchema, and `POST /api/schemas/check`, with `?kind=` when the prop is given); the functions win over `schemas`. With no schema it is a plain editor. The app gives the text and writes it: `onSave(text, replaces)` and `onReload()` answer the saved text, a 400's problems, a 409's detail or a problem. `source` is the app's data: `values(path)` its suggestions (with an optional swatch or icon) where the schema lists none, a combobox in the Form (the loose `values` prop is the older form; `source.values` wins); `keys(path)` the keys it knows, after the schema's, in the suggestions and under "+ add a field" in the Form; `icons(path)` a section's header glyph, and an icon may be a text or a drawing (ReactNode); `summary(path, value)` words a list item's row (`{ label, detail, value }`, value the chip at the right). `actions` puts the app's own controls at the right of the head row, after the Form/YAML switch, and `onDirty(dirty)` says when the text has unsaved edits. The Form shows an envelope document (apiVersion, kind, metadata, spec) by spec's sections, with kind and apiVersion read-only in the head, descriptions in popups on the labels, and a list of sections as one row per item that opens in place. A card shows only its set and required fields and offers the rest under "+ add a field"; an optional field goes only by its row's Remove; markdown and multi-line text is a growing text area. `<ConfigEditor>` is the YamlEditor on the config door.

An app's console is React's `<EventsConsole>`, its own module in `react/events-console.js` (React only, re-exported by `react/index.js`): two tabs like a browser's devtools. Events reads `eventsUrl` (default `/api/events?replay=200`, contracts event/v2) and lists time, actor with its source ("alice · header": the actor is a claim, and the source says where the name came from), type, subject and result, filtered by actor, type and text; Logs reads `logsUrl` (default `/api/logs`, contracts mankit/v5 log-record) and lists time, level, actor and message, filtered by a level and above and text. A field of the wrong kind never crashes it: a string is shown as is, nothing as empty, anything else as its JSON text. Each follows live, keeps the newest `keep` rows (1000), and has Pause, which freezes the view while rows keep arriving, then Continue with how many arrived, and Clear; a row opens to the whole event or record. `open(url)` opens a stream (default `openStream`, the browser's EventSource with the page's cookie); a tab's stream is open only while the tab is shown. `sources` feeds a tab from a source the app already holds, `(on) => stop` calling `on.message`, `on.open` and `on.error(closed)`, so a page that reads the event stream itself shares one connection with the console. Keep each source the same between renders (define it outside the component or memoize it): a new function each render reconnects each time. A changed source keeps the rows already shown; Clear empties them. `subjectAction(row)` gives an action for an event's subject, such as selecting its thing on the app's board, as a function or `{ run, label, text, title }` (text the button shows, the subject when not given; title its tooltip) with the words a reader hears ("Select fern-1 on the board"; a function is "Open <subject>"); the label must hold the subject's text as shown (WCAG label in name): given one, the subject is a button that runs it, and the click opens no row. Each row opens by its own toggle button (`aria-expanded`), labelled with its time and subject ("Show the 12:03 event for fern-1"), so no control sits inside another. The list is one Tab stop, kept on its row as rows come and go (an empty list is the stop itself and says it is empty): Up and Down, Home and End move between rows, Right to a row's subject and Left back, Enter and Space press; focus inside the list holds the follow, and a focused row let go hands focus to the first row shown; each cell carries its column's name for a screen reader. `names` lists `event:` names to read besides unnamed messages (mankit's streams name none); a stream opened again replays, and a row whose id the list holds is dropped. `locked` names a tab the console's own license keeps closed (the console is Pro; `true` for the kit's "Your license doesn't include this.", or the app's words, such as the tier): it opens no stream. `off` names a stream closed on this machine (the free features `streaming-events` and `streaming-logs`, switched off or by their `NW_<PRODUCT>_FEATURE_STREAMING_<EVENTS|LOGS>_OFF` variable, which mankit answers 404 `feature_env_off`): `true`, or the variable's name, which the box then names; it opens no stream and never says anything about a license. `locked` wins when both are given. Pause holds per tab across tab switches; the list follows only while scrolled to the bottom; a time not from today shows its date, and each time its milliseconds in a tooltip. The Time column is as wide as the longest time shown. The console fills the height its host gives it (a flex column), its list growing into the space and scrolling inside it, so an opened row shows whole; given no height, the list is 28rem. The toolbar's parts shrink and wrap at a narrow width. Every column but the last has a right edge, a focusable separator: dragging it, or Left and Right (2ch a press), changes the column's width, never below the least it starts with (the Time column never below its longest time), and says the width in characters; focusing an edge changes nothing. Once an edge has moved, the flexible column (Subject on Events, Message on Logs) takes the space a wider panel gives, until its own edge moves: then it holds that width and the space is left at the row's end. The widths hold per tab while the console is mounted. The list is `role=log` with its own announcing off; the count shows the list as it is, and a screen reader hears it from a hidden live region changed at most every `countEvery` ms (3000) while the list follows. An opened row's text wraps at the list's visible width.

A product's Rules page is React's `<RulesPanel>`, its own module in `react/rules-panel.js` (React only, re-exported by `react/index.js`, types in `react/index.d.ts`), over rule-kit's routes (contracts rule-kit/v1; reads send no `Accept-Contract`). Rules lists `GET /api/rules` (id, event, description, runs, when it last fired or never), under the answer's summary line as rule-kit counts it (rules, runs today, need a fix; while a search is typed, how many of the rules match; the line is a polite status, so a search's new count is announced), `?q=` what the search holds, each rule file `GET /api/rule-check` refuses as an error row (while a search is typed, a Notice above the table, so no match still says so); an id opens the rule's page, `GET /api/rules/{id}`, as GIVEN, WHEN and THEN, with its last run (`GET /api/rule-log?rule=<id>&order=newest&limit=1`) and Try it out, which opens Test; times show as EventsConsole shows them. The tabs move with the arrow keys, Home and End, as the kit's React `Tabs` does for every tablist. Test posts a pasted CloudEvent to `POST /api/rule-test` through serve's gate, which asks first as a run (a Question asks in the Dialog), and shows what each rule would do; nothing runs. Run log says it shows the newest 50 runs and lists them, `GET /api/rule-log?order=newest&limit=50`, `&rule=` the rule picked; a limit is always sent with `order=newest`, as a limit alone gives the oldest runs. rule-kit searches, filters and orders; the panel only sends what was typed or picked. `testdata/rules-answers.json` holds the answers its tests mock, and `contracttest` holds them to the rule-kit/v1 schemas. The product gives the rest: `on` (the rules feature, from its license show row; off, the panel says so and reads nothing), `rulesSwitch`, and the Button props of New rule (`create`) and of opening a rule in its form or its YAML (`formFor(id)`, `yamlFor(id)`). Besides `RulesPanel`, `react/index.js` exports `ruleRoutes`, the route paths it uses (a copy of rule-kit's `routes/routes.go`, their home), and `readRules(url, kind)`, its read of one of those routes (`{ data }`, or `{ problem, errors }`).

A product's Edit rule (and New rule) page is React's `<RuleForm>`, its own module in `react/rule-form.js` (React only, re-exported by `react/index.js`, types in `react/index.d.ts`), over the same rule-kit routes. `rule` is the id of the rule to change, read from `GET /api/rules/{id}`; without it the form makes a new one. `GET /api/rule-menu` (`ruleRoutes.menu`) gives each product's lists: GIVEN is This ‹noun› (one of its things) or Every ‹noun›, the pattern itself under Advanced; WHEN's event, a condition's field, Run's command and Tell's place are picked from the lists by their plain names, each with Other… to type one (Run's reads Other program… (Advanced)); a condition's value takes the input of its field's type, and a typed field name another condition has is held in its row, never written to the rule, with a line that the name is used, and Save waits, saying why, until it is free. The Form and YAML tabs are the same rule: the YAML tab is the kit's `YamlEditor` on the rule file's text as `GET /api/rules/{id}` reads it (comments and order kept) while the form has not changed the rule, else on the form's rule as YAML, and while it holds changes not saved the form waits. Editing a rule, a Changed line says what the form's rule differs in from the rule as read or last saved, such as "Changed: the text of action 2 (was …)", an empty old value "(was empty)" and one not text as YAML (display only, the order of keys aside, and told to a screen reader as it comes). Save sends the rule's text, `{ text }` (contracts rule-kit/v1 rule-save): the YAML tab's as written (read by the page only for the Question's name: a text it cannot read is sent unnamed, for rule-kit to refuse), the form's as that text or as YAML from the `yaml` library; `POST /api/rules` for a new rule or `PUT /api/rules/{id}`, and Delete `DELETE /api/rules/{id}`, each through serve's gate (a Question asks in the Dialog); a refused save shows each problem and nothing is written. When `GET /api/commands` (or the `commands` prop) says `rule create`, `rule edit` or `rule delete` is CLI only, its Save or Delete is disabled with the CLI-only line, as the kit's other writing parts. A list or an object field is written on the YAML tab. rule-kit checks the rule; the form only sends it. The product gives `onSaved` (RuleSaved), `onDeleted` (RuleDeleted), `schemas` (the YAML tab's schema route) and `tryIt(rule)`, Try it out with the rule as the form holds it: the product decides on what it runs, a practice copy or the real thing. Its tests mock `testdata/rules-answers.json` too, and check the body Save sends against its `requests`, which `contracttest` holds to rule-save.

A machine can make a command CLI only (ADR-S04). Each kit action that writes names the thing-first command it runs in `data-ui-cli`, and kit.js and React disable it, with a line saying how to run it, as `GET /api/commands` says (mankit/v4 commands; what each field means is said there). `testdata/commands-answers.json` lists that route's answers and the refusals, and what the kit makes of each; kit.js and React are tested against every case, and contracttest holds each to its schema.

A page that does not use `ui/shell` links `/ui-kit/css/kit.css` and `/ui-kit/js/kit.js` (in `<head>`, without `defer`) and puts `class="ui-page"` on its body.

## In a Vite app

```json
"dependencies": { "@naywee/ui-kit": "github:nayweelabs/ui-kit#v0.1.0" }
```

```js
import "@naywee/ui-kit/css/kit.css";
import { Shell, Section, PrList, Products, Pill } from "@naywee/ui-kit/react";
```

Put `class="ui-page"` on `<body>`. The wrappers are plain ES modules with types; there is nothing to build. A `Section` catches an error in its children and shows its own error box. Without React, use the classes directly and add `js/kit.js`.

## What is in it

| Path | Holds |
|---|---|
| `brand/` | the Naywee, Designer and Fleet logos and favicons, served as `/ui-kit/brand/<file>` and `@naywee/ui-kit/brand/<file>`; its README says which file is for which surface |
| `tokens/tokens.json` | every token, written once |
| `css/tokens.css` | the `--ui-*` properties, generated from `tokens.json` |
| `css/kit.css` | the shell and every part; imports `tokens.css` and the fonts |
| `fonts/` | Hanken Grotesk and IBM Plex Mono (SIL OFL 1.1, licences beside them) |
| `partials/` | the Go partials, `ui/…` |
| `js/kit.js` | theme switch, cards/list toggle, fold, tabs, lazy sections, carried links, asking before a form is sent, posts through serve's gate (feature switches, add a license, save the config file), actions made CLI only; no app logic |
| `react/` | the React wrappers and their types |
| `test/` | the tests of `kit.js`, in a small stand-in DOM |
| `kit.go`, `types.go`, `confirm.go` | package `kit`; `confirm.go` holds how a change asks |
| `preview/`, `cmd/ui-kit-preview` | the gallery |
| `cmd/ui-kit-tokens` | writes `css/tokens.css` |

### Partials

Shell: `ui/shell`, `ui/assets`, `ui/brand-head` (the favicons of `kit.Page.Brand`: Naywee's, or `designer` or `fleet`; set `Page.Brand`, never put a favicon in `Page.Head`), `ui/preview-banner`, `ui/bar`, `ui/bar-action`, `ui/light`, `ui/rail`, `ui/page-header`, `ui/footer`.
Parts: `ui/product-card`, `ui/product-row`, `ui/products`, `ui/pr-item`, `ui/pr-list`, `ui/milestones`, `ui/status`, `ui/pill`, `ui/count`, `ui/section`, `ui/error`, `ui/notice`, `ui/empty`, `ui/table`, `ui/ticket`, `ui/button`, `ui/field`, `ui/toolbar`, `ui/view-toggle`, `ui/tabs`, `ui/crumb`, `ui/dialog`, `ui/confirm-settings`, `ui/locations`, `ui/license`, `ui/license-features`, `ui/license-add`, `ui/config-editor`, `ui/drawer`, `ui/star`, `ui/skeleton`.
Pieces they share: `ui/icon`, `ui/num`, `ui/fact`, `ui/cell`, `ui/read-at`.

A count with an `Icon` (`eye`, `check`, `alert`, `edit`, or any `ui/icon`) is a badge: icon and number in its tone, and its `Label` as a tooltip on hover and on keyboard focus, read out through the same hidden label. With `Href` it is a link, such as to a group further down the page (an anchor inside the page; it opens no new tab).

## Rules

- **A link to another site or app opens in a new tab**, with `rel="noopener noreferrer"`; a link inside the app stays in the same tab. The partials do it with the `ext` function (`<a href="{{.Href}}"{{ext .Href}}>`); an app's own templates use the same function, and a form that sends the browser to another app (such as one that starts a board and redirects to it) carries `target="_blank"`. A test checks every golden for it.
- The server works out every value, tone, label, filter and order; a partial only draws it, and `kit.js` only saves a reload.
- Every part works without JavaScript.
- **A status light says one connection's state in its tone**: good green, warn amber, bad red, none grey; its word stays the same and the popover says why. Without JavaScript it is a link to the app's full page with the same facts and forms. Its actions are a menu button of plain buttons, not a `<select>`: choosing an option of a select must not act (it fires while a keyboard user moves through the options), and a menu of buttons needs no script to reach. An action that removes something asks once more inside the popover, never with `confirm()`. Escape, a click outside or Tab out closes the popover, and focus goes back to the light. A light that reads something slow has a `Src`, so it never slows the page.

## Change it

- A token: edit `tokens/tokens.json`, run `go run ./cmd/ui-kit-tokens`, commit both files. A test checks contrast in both themes.
- A part or a state: change its partial, class and wrapper together, add or change its case in `preview/cases.go`, then `go test -run Golden -update` and review the golden HTML.
- Checks: `go vet ./... && go test -race -count=1 ./...` and `npm test`.

A merge to `main` releases by itself from the commit types. A new token or part is `feat`; renaming or removing a class, partial, wrapper or field is `feat!`.

## License

Elastic License 2.0 (ELv2), see [LICENSE](LICENSE).
You may use, copy and change this code. You may not offer it as a hosted or managed service,
and you may not remove or get around its license keys.
