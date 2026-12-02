# ui-kit
The org's shared UI kit: shell, tokens and components for every web app

One set of colour and size names, one page frame, and 20 parts (product card, PR item, milestone strip, section with its own error box, and the small parts they are made of). Go apps take HTML partials, Vite apps take thin React wrappers, and both load the same CSS.

## Look at it

```sh
go run ./cmd/ui-kit-preview            # http://127.0.0.1:7790
go run ./cmd/ui-kit-preview -addr 127.0.0.1:7791
```

The gallery shows every part in every state, light on the left and dark on the right (`/?themes=one` for one theme, `/?part=pr-item` for one part). Three example pages are built only from the kit: `/focus` (the control room), `/products` (cards or list, filtered on the server) and `/admin` (the left rail, tabs and live dialogs).

## In a Go app

```go
import kit "github.com/ElderlyGate/ui-kit"

mux.Handle(kit.Prefix, kit.Assets())                         // /ui-kit/css, /ui-kit/fonts, /ui-kit/js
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

`Ask` sets the button's `Confirm` (the question), `ConfirmName` (only for `name`) and `Remember`; for `never` it leaves them empty and the form is sent at once. `kit.js` asks the question in the kit's dialog before the form is sent: the question, Cancel (it gets first focus), and a button that repeats the verb. With a name, the dialog says "Type 20261102-e472 to go ahead" and the button works only once the text is exactly the name; the text box gets first focus. Escape or Cancel sends nothing; the confirm button sends the form with the pressed button's name and value and `confirm=yes`. Every question offers "Remember my answer"; ticked, the form sends `confirm=remember` instead, and the server sets that type to `never` in this app's config.

`kit.js` stops a marked form in the capture phase, before any handler of the app sees it, so no app code can send it first; only the answered form goes on. A browser without `requestSubmit` still asks, then sends the form itself with the pressed button's value; one without `<dialog>` asks with its own question.

**The server checks the yes.** A change that asks (its style is not `never`) goes ahead only when `kit.Confirmed(r)` says so; otherwise it answers `kit.RefuseUnconfirmed(w)`: `428 Precondition Required` and "Nothing was changed", and makes no change. That is the web twin of "refused without `--yes`": a form sent without JavaScript, or by a script, never acts unasked.

```go
ok, remember := kit.Confirmed(r)
if !ok && style != kit.AskNever {
	kit.RefuseUnconfirmed(w)
	return
}
if remember {
	appCfg.Confirm["delete"] = kit.AskNever
}
```

| Mark | On | Means |
|---|---|---|
| `data-ui-confirm="Save the settings?"` | a form or its submit button | ask this question before the form is sent |
| `data-ui-confirm-name="20261102-e472"` | the same element | the user types this name before the confirm button works |
| `data-ui-confirm-label="Save"` | the same element | the confirm button's words; default, the pressed button's text |
| `data-ui-remember` | the same element | offer "Remember my answer", which sends `confirm=remember` instead of `confirm=yes` |

The Settings page draws `ui/confirm-settings` from a `kit.ConfirmSettings`: `Action`, the product's `Types`, this app's values in `App`, and in `System` the types that have a verb changing the system itself. Each row shows the style in use and whether this app sets it or it is the default (a `this app` or `default` tag); a `System` type says the real default, "Ask y/N · name for changes to the system" (also beside Don't ask, since a remembered `never` never silences a change to the system), and four choices: Type the name, Ask y/N, Don't ask, and Use the default, which drops this app's own value.

The form posts `confirm.<type>`, a style or `default`. `kit.ConfirmChoices(r.PostForm, types)`, with the same `Types` the form was drawn with, returns a choice for exactly those types: keep each style in this app's config, and drop each type that says `default`.

In React: `<ConfirmForm id question label confirmName remember onSubmit>` around a form's fields, `resolveConfirm(app, def)` (this app's value for the type and the change's default, `yes-no` when left out; gives `{style, source}`), `actionTypes` and `<ConfirmSettings action types app system onSubmit>`. Without JavaScript the form is sent at once, without asking. A form that posts to a page listing the exact changes needs no dialog: that page is the question. `/admin` in the preview has Restart (asks yes-no) and Delete (a change to the system itself, asks for the name), each asking until you tick "Remember my answer"; the gallery shows the Settings rows.

### Where things are kept

Every product's Settings page says where it keeps its files, with `ui/locations`. The server passes the real paths, resolved through mankit's `home`; the kit shows the home folder as `~`, and each path is a copy button that copies the full path.

```go
kit.Locations{Items: []kit.Location{
	{Label: "This app’s config", Path: configPath}, // ~/.config/elderlygate/<product>/config.yaml
	{Label: "This app’s data", Path: dataDir},     // ~/.local/share/elderlygate/<product>/
}}
```

`Home` sets the folder shown as `~`; left empty, it is the home of the user the server runs as. In React, `<Locations home items>` draws the same; pass `home`, since a browser does not know it.

### License and features

Every product's Settings page shows its license and its features with `ui/license`, from a `kit.License`: in `Show` the data of the app's `GET /api/license` (`<app> license show`) and in `List` the data of its `GET /api/licenses` (`<app> license list`), each as it is (their JSON decodes straight into them). What each field means is said once, in the contracts schemas (mankit/v3 license-show and license-list); the kit draws the answers as given and decides nothing. The page adds the build's `Version`, the add-license part in `Add` and its own buttons in `Actions`. `ui/license-features` is the features table alone, from `Show`. In React, `<License show list>` and `<LicenseFeatures>` take the same answers; a test draws the Go cases (`testdata/golden/license-cases.json`) in React and checks each against its golden. The Go and React types are written by hand and held to the schemas by the tests in `contracttest/`, a module of its own so the kit's module never requires contracts: each field's name, whether it may be left out and, in React, its type.

To let people switch features there, the page sets `Switches: true`. Each switch is drawn from its license show row (`Show.Features`) and posts to mankit's feature route (`features/cli` Routes): `POST /api/features/<id>/enable` when the row is off, `/disable` when it is on. Writes go through serve's confirm gate, so kit.js asks nothing first: on 428 it shows the Question's `detail` in the kit's confirm dialog (the feature's id to type when its style is `type_name`), then posts again with `confirm=<the Question's id>`; a refusal or other problem (such as 400 refused `feature_locked`, answered before any question) shows its `detail` in the table; a switch that went through reloads its lazy section, else the page. A row a license locks (`by: license`, as the State column says) shows a locked switch with the lock icon and why. In React, `<License switches>` or `switches={{ onSwitched }}` does the same, and `onSwitched` gets the feature list mankit answers instead of the page reloading.

To let people add a license there and in the License panel, the page sets `Add` to a `kit.LicenseAdd` (`ui/license-add`): its button (`Label`, "Add a license" when empty, and `Variant`) opens a form where the person picks the license file or pastes it, and keeps it "for this app" or "for every app it names". kit.js posts the file's content as the request body (JSON) to mankit's license route (`licenses/cli` Routes), `POST /api/licenses`, with `?org=true` for every app it names, through the same gated post as the switches: on 428 it asks the Question in the kit's dialog ("license" to type when its style is `type_name`), then posts the same body again with `confirm=<the Question's id>`; a refused file (a bad signature, the wrong place, ..., answered 400 before any question) shows its `detail` in the form; a license that was taken reloads its lazy section, else the page. Give each part on one page its own `ID`, which names its fields; when empty it is `license-add-section` in the License section and `license-add-panel` in the License panel (`license-add` for the part on its own). A `<noscript>` line says adding a license needs JavaScript, and a hint says the picked file is used when text is pasted too. A plain form cannot send a JSON body, so without kit.js the form sends nothing. In React, `<License add={{ label, variant, onAdded }}>` or `<LicenseAdd>` on its own does the same, and `onAdded` gets license show's answer instead of the page reloading. While a switch's or the form's post is out it is `aria-busy` (the form's submit button too) and ignores more presses. `testdata/gate-answers.json` lists serve's gate answers and what the kit makes of each; kit.js and React are tested against every case.

Every product's top bar shows the license badge, free for everyone (ADR-L3): set `kit.Bar.License` to a `kit.LicenseLight` with `Show`, the same `GET /api/license` data, `Href`, the app's Settings page, and in `Add` the add-license part. The badge (`ui/license-badge`, also the Settings card's) says Free, Trial or Licensed from `state`, and only the answer's `warn` gives it the warn colour. kit.js opens the License panel under it (`ui/license-panel`): the badge, the `sentence` as given, the add-license part, the actions and the features table. The kit builds no text and holds no day rule. In React, `<Bar license={{ href, show, add }}>`, or `<LicenseLight>`, `<LicensePanel>` and `<LicenseBadge>` on their own.

### Config file

Every product's Settings has a "Config file" tab (ADR-S4), drawn with `ui/config-editor` from a `kit.ConfigEditor`: in `File` the data of the app's `GET /api/config` as it is (mankit's config door, `settings/cli` Routes; its JSON decodes straight into `kit.ConfigFile`), or, when that failed, its problem's `detail` in `Problem`, which says how to mend the file with `config apply`. What each field means is said once, in the contracts schema (mankit/v3 config-file). The section shows the file's path, a note that secret values show as the `hidden` placeholder and are kept when left as they are, and the text in a plain text area with line numbers. Save sends `PUT /api/config` with `{text, version}` through serve's gate, as a switch posts: kit.js asks the Question in the kit's dialog (`config.yaml` to type, as a config change is a change to the system itself), with no Remember my answer, then sends it again with `confirm=<the Question's id>`. A refusal (400) lists each problem with its `at[0].line` as a button that selects the line, and marks the line number; a refusal with reason `changed` (409: the file changed since it was read, or a yes that came too late) shows its `detail` with Save again and Reload; any other problem shows its `detail`. A save that went through, and Reload, reload the lazy section, or the page; Reload, and Read again on a lazy section holding the text, ask first when the text was edited. The form is `autocomplete="off"`, so a browser never puts back an old version after a reload. `ID` names the text area (`config-file` when empty); `Errors` and `Changed` (its detail) draw a refused save for the gallery, and an app leaves them out. Without kit.js nothing is saved. In React, `<ConfigEditor>` reads `GET /api/config` itself (or takes `file` or `problem`), draws the saved file from the PUT's answer and hands it to `onSaved`. `testdata/config-answers.json` lists the PUT body and the door's answers and what the section makes of each; kit.js and React are tested against every case, contracttest holds the body and each answer to their schemas, and a test draws the Go cases (`testdata/golden/config-cases.json`) in React against their goldens.

A machine can make any command CLI only with `NW_{PRODUCT}_{COMMAND}_CLI_ONLY=true` (ADR-S4): its HTTP route then refuses with 403, refused `cli_only`. Each kit action that writes names the thing-first command it runs in `data-ui-cli`: the config file's Save `config apply`, a feature switch `feature enable` or `feature disable`, and the add-license form's button `license add`. On a page with such an action kit.js reads `GET /api/commands` once (mankit/v3 commands, CommandList `{command, commands: [{name, cliOnly}]}` on envelope/v2) and disables each action whose command has `cliOnly` true (a command not listed is not CLI only), a switch with `aria-disabled` so it keeps its focus, with a line after its buttons or table that describes it (`aria-describedby`): "CLI only on this machine: run `nw-example config apply` in a terminal", the app's command from the same answer. The config text stays readable. When the read fails, as on an older server with no such route, nothing is disabled; a click refused as `cli_only` anyway, because the list was read before a restart, shows the problem's `detail` in the section, keeps the edits and marks the action CLI only from then on. In React, `<ConfigEditor>`, `<License>`, `<LicenseLight>`, `<LicenseFeatures>` and `<LicenseAdd>` read the answer themselves, once per section, unless `commands` gives its data. `testdata/commands-answers.json` lists the answers of `GET /api/commands` and the refusals; kit.js and React are tested against every case, and contracttest holds each to its schema.

An app still on envelope v1 sends an error's word as `code` (error/v1), not `reason` (problem/v1): kit.js and React each read it with one helper, `reasonOf` (`reason`, else `code`), for 409 `changed` and 403 `cli_only`. The answers files hold v1 cases (`"envelope": "v1"`), which contracttest checks against envelope/v1.

A page that does not use `ui/shell` links `/ui-kit/css/kit.css` and `/ui-kit/js/kit.js` (in `<head>`, without `defer`) and puts `class="ui-page"` on its body.

## In a Vite app

```json
"dependencies": { "@elderlygate/ui-kit": "github:nayweelabs/ui-kit#v0.1.0" }
```

```js
import "@elderlygate/ui-kit/css/kit.css";
import { Shell, Section, PrList, Products, Pill } from "@elderlygate/ui-kit/react";
```

Put `class="ui-page"` on `<body>`. The wrappers are plain ES modules with types; there is nothing to build. A `Section` catches an error in its children and shows its own error box. Without React, use the classes directly and add `js/kit.js`.

## What is in it

| Path | Holds |
|---|---|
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

Shell: `ui/shell`, `ui/assets`, `ui/preview-banner`, `ui/bar`, `ui/bar-action`, `ui/light`, `ui/rail`, `ui/page-header`, `ui/footer`.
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
