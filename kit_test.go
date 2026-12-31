package kit_test

import (
	"bytes"
	"encoding/json"
	"flag"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	kit "go.naywee.com/ui-kit"
	"go.naywee.com/ui-kit/preview"
)

var update = flag.Bool("update", false, "rewrite the golden files in testdata/golden")

// Every part in every state draws exactly its golden HTML.
func TestPartialsMatchGoldenHTML(t *testing.T) {
	seen := map[string]bool{}
	for _, c := range preview.Cases() {
		name := c.Part + "--" + c.State
		if seen[name] {
			t.Fatalf("case %s is listed twice", name)
		}
		seen[name] = true
		t.Run(name, func(t *testing.T) {
			var b bytes.Buffer
			for _, it := range c.Items {
				if err := kit.Render(&b, it.Template, it.Data); err != nil {
					t.Fatal(err)
				}
				b.WriteByte('\n')
			}
			path := filepath.Join("testdata", "golden", name+".html")
			if *update {
				if err := os.WriteFile(path, b.Bytes(), 0o644); err != nil {
					t.Fatal(err)
				}
				return
			}
			want, err := os.ReadFile(path)
			if err != nil {
				t.Fatalf("%v (run go test -run Golden -update to write it)", err)
			}
			if !bytes.Equal(b.Bytes(), want) {
				t.Errorf("%s differs from its golden file; got:\n%s", name, b.String())
			}
		})
	}
}

// Every part the gallery lists has at least one case, and every case belongs to a listed part.
func TestEveryPartHasCases(t *testing.T) {
	parts := map[string]int{}
	for _, p := range preview.Parts() {
		parts[p.ID] = 0
	}
	for _, c := range preview.Cases() {
		if _, ok := parts[c.Part]; !ok {
			t.Errorf("case %s--%s names no listed part", c.Part, c.State)
		}
		parts[c.Part]++
	}
	for id, n := range parts {
		if n == 0 {
			t.Errorf("part %s has no case", id)
		}
	}
}

func TestShellDrawsAWholePage(t *testing.T) {
	var b bytes.Buffer
	err := kit.Render(&b, "ui/shell", kit.Page{
		Title:  "Control room",
		Bar:    kit.Bar{App: "Control room", Pages: []kit.Link{{Label: "Focus", Href: "/", Current: true}}},
		Header: kit.Head{Title: "Focus"},
		Body:   "<p>body</p>",
		Footer: kit.Footer{Version: "v0.4.0"},
		Assets: "/static/kit",
	})
	if err != nil {
		t.Fatal(err)
	}
	page := b.String()
	for _, want := range []string{
		"<!doctype html>", `<title>Focus · Control room</title>`, `href="/static/kit/css/kit.css"`,
		`src="/static/kit/js/kit.js"`, `<body class="ui-page">`, `aria-current="page">Focus</a>`, "<p>body</p>", `class="ui-footer`,
	} {
		if !strings.Contains(page, want) {
			t.Errorf("page lacks %q", want)
		}
	}
}

func TestShellDrawsThePreviewBannerOnlyForABuildThatIsNotARelease(t *testing.T) {
	page := func(b *kit.Build) string {
		var w bytes.Buffer
		if err := kit.Render(&w, "ui/shell", kit.Page{Bar: kit.Bar{App: "x"}, Build: b}); err != nil {
			t.Fatal(err)
		}
		return w.String()
	}
	preview := page(&kit.Build{Version: "v0.4.0-3-g758ac48", Branch: "feat/road-focus", Commit: "758ac48", Dirty: true})
	for _, want := range []string{
		`<body class="ui-page">` + "\n" + `<div class="ui-preview-banner" role="note" aria-label="Preview build" title="PREVIEW · branch feat/road-focus · 758ac48 · not a release · uncommitted changes · version v0.4.0-3-g758ac48">`,
		`<b>PREVIEW</b> · branch feat/road-focus · 758ac48 · not a release · uncommitted changes</span></div>` + "\n" + `<header class="ui-bar`,
	} {
		if !strings.Contains(preview, want) {
			t.Errorf("preview page lacks %q:\n%s", want, preview)
		}
	}
	for name, b := range map[string]*kit.Build{"no build": nil, "released": {Version: "v0.4.0", Branch: "main", Commit: "9a1b2c3", Released: true}} {
		if got := page(b); strings.Contains(got, "ui-preview-banner") || !strings.Contains(got, `<body class="ui-page">`+"\n"+`<header class="ui-bar`) {
			t.Errorf("%s: page draws the preview banner or a gap where it would be:\n%s", name, got)
		}
	}
}

func TestAppTemplatesCanUseThePartials(t *testing.T) {
	tpl, err := kit.Templates().Parse(`{{define "app"}}{{template "ui/pill" (pill .Tone .Label)}}{{end}}`)
	if err != nil {
		t.Fatal(err)
	}
	var b bytes.Buffer
	if err := tpl.ExecuteTemplate(&b, "app", map[string]string{"Tone": "warn", "Label": "3 behind"}); err != nil {
		t.Fatal(err)
	}
	if got, want := b.String(), `<span class="ui-pill" data-tone="warn">3 behind</span>`; got != want {
		t.Fatalf("got %s, want %s", got, want)
	}
	if _, err := kit.Templates().Parse(`{{define "x"}}{{end}}`); err != nil {
		t.Fatalf("a second app cannot use the partials after the first: %v", err)
	}
}

func TestDataIsEscaped(t *testing.T) {
	var b bytes.Buffer
	if err := kit.Render(&b, "ui/pill", kit.Pill{Label: `<script>alert(1)</script>`, Href: "javascript:alert(1)"}); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(b.String(), "<script>") || strings.Contains(b.String(), "javascript:") {
		t.Fatalf("not escaped: %s", b.String())
	}
}

func TestAssetsServeOnlyTheKitFiles(t *testing.T) {
	srv := httptest.NewServer(http.StripPrefix("", kit.Assets()))
	defer srv.Close()
	for path, want := range map[string]int{
		"/ui-kit/css/kit.css":    200,
		"/ui-kit/css/tokens.css": 200,
		"/ui-kit/js/kit.js":      200,
		"/ui-kit/fonts/hanken-grotesk-latin-wght-normal.woff2": 200,
		"/ui-kit/fonts/OFL-HankenGrotesk.txt":                  200,
		"/ui-kit/partials/basics.html":                         404,
		"/ui-kit/css/":                                         404,
		"/ui-kit/../kit.go":                                    404,
	} {
		res, err := http.Get(srv.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != want {
			t.Errorf("%s: status %d, want %d", path, res.StatusCode, want)
		}
	}
}

func TestEveryFontHasItsLicence(t *testing.T) {
	entries, err := os.ReadDir("fonts")
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		n := e.Name()
		if !strings.HasSuffix(n, ".woff2") {
			continue
		}
		licence := map[string]string{"hanken-grotesk": "OFL-HankenGrotesk.txt", "ibm-plex-mono": "OFL-IBMPlexMono.txt"}
		found := false
		for prefix, file := range licence {
			if strings.HasPrefix(n, prefix) {
				if _, err := os.Stat(filepath.Join("fonts", file)); err == nil {
					found = true
				}
			}
		}
		if !found {
			t.Errorf("%s has no licence file beside it", n)
		}
	}
}

// A lazy section draws its skeleton with the address of its own HTML, the error box it shows when that
// fails, and a link to the whole page for a browser without JavaScript; the page sends such a browser there.
func TestALazySectionDrawsItsPlaceholderAndItsFailedState(t *testing.T) {
	var b bytes.Buffer
	if err := kit.Render(&b, "ui/section", kit.Section{ID: "prs", Title: "Open pull requests", Src: "/part/prs?pr_sort=newest", Full: "/?full=1", Body: "<p>never drawn</p>"}); err != nil {
		t.Fatal(err)
	}
	got := b.String()
	for _, want := range []string{`<div class="ui-lazy" data-ui-src="/part/prs?pr_sort=newest">`, `aria-busy="true"`, `class="ui-skel-group"`,
		`<noscript><p class="ui-hint">This section loads with JavaScript. <a href="/?full=1">Show the whole page</a>.</p></noscript>`,
		`<template data-ui-failed>`, `Can’t load Open pull requests.`, `<p data-ui-cause></p>`, `href="/part/prs?pr_sort=newest" data-ui-retry>Retry</a>`} {
		if !strings.Contains(got, want) {
			t.Errorf("lazy section lacks %q:\n%s", want, got)
		}
	}
	if strings.Contains(got, "never drawn") {
		t.Error("a lazy section draws no body of its own")
	}
	b.Reset()
	if err := kit.Render(&b, "ui/shell", kit.Page{Bar: kit.Bar{App: "x"}, Full: "/?full=1"}); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(b.String(), `<noscript><meta http-equiv="refresh" content="0; url=/?full=1"></noscript>`) {
		t.Errorf("the page sends a browser without JavaScript to the whole page:\n%s", b.String())
	}
}

var anchor = regexp.MustCompile(`<a\s[^>]*>`)

// Every link to another site or app opens in a new tab; links inside the app stay in the same tab.
func TestLinksToOtherSitesOpenInANewTab(t *testing.T) {
	files, err := filepath.Glob(filepath.Join("testdata", "golden", "*.html"))
	if err != nil || len(files) == 0 {
		t.Fatalf("no goldens: %v", err)
	}
	for _, f := range files {
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		for _, a := range anchor.FindAllString(string(b), -1) {
			out := strings.Contains(a, `href="http://`) || strings.Contains(a, `href="https://`)
			if out != strings.Contains(a, `target="_blank"`) {
				t.Errorf("%s: %s", filepath.Base(f), a)
			}
			if out && !strings.Contains(a, `rel="noopener noreferrer"`) {
				t.Errorf("%s: a new tab without noopener: %s", filepath.Base(f), a)
			}
		}
	}
}

// A light is a link to its page; its popover, drawn hidden, holds the facts, a menu of the actions, the
// step an action asks before it posts, and the dialogs its actions open.
func TestALightIsALinkWithAHiddenPopoverOfFactsAndActions(t *testing.T) {
	light := kit.Light{ID: "gh", Tone: "good", Icon: "github", Label: "GitHub", Href: "/settings/github", Title: "Connected as bot, read-only.", Text: "<b>x</b>",
		Details: []kit.Detail{{Label: "Account", Value: "bot"}, {Label: "Token from", Value: "the Keychain"}},
		Actions: []kit.Action{{Label: "Enter a new token…", Opens: "gh-token"}, {Label: "Settings", Href: "/settings/github"},
			{Label: "Disconnect", Variant: "danger", Confirm: &kit.Confirm{Text: "Removes the token.", Label: "Disconnect now", Action: "/github/disconnect", Hidden: []kit.Hidden{{Name: "back", Value: "/roads"}}}}},
		Dialogs: []kit.Dialog{{ID: "gh-token", Title: "Enter a new token", Action: "/github/connect", Body: "<p>steps</p>", Confirm: kit.Button{Label: "Connect", Type: "submit"}}}}
	var b bytes.Buffer
	if err := kit.Render(&b, "ui/light", light); err != nil {
		t.Fatal(err)
	}
	got := b.String()
	for _, want := range []string{`<div class="ui-light" id="gh">`, `<a class="ui-light-btn" href="/settings/github" data-ui-light aria-controls="gh-pop" aria-expanded="false" aria-haspopup="dialog" title="Connected as bot, read-only.">`,
		`<span class="ui-dot" data-tone="good"></span>`, `<span class="ui-light-word">GitHub</span><span class="ui-sr">: Connected as bot, read-only.</span>`,
		`<div class="ui-pop" id="gh-pop" role="dialog" aria-labelledby="gh-pop-title" tabindex="-1" hidden>`, `&lt;b&gt;x&lt;/b&gt;`,
		`<dt>Account</dt><dd>bot</dd><dt>Token from</dt><dd>the Keychain</dd>`, `<details class="ui-menu"><summary class="ui-btn" data-size="sm">Actions</summary>`,
		`<button class="ui-menu-item" type="button" data-ui-open="gh-token" aria-haspopup="dialog">Enter a new token…</button>`, `<a class="ui-menu-item" href="/settings/github">Settings</a>`,
		`<button class="ui-menu-item" type="button" data-variant="danger" data-ui-step aria-controls="gh-step-2" aria-expanded="false">Disconnect</button>`,
		`<form class="ui-pop-step" id="gh-step-2" method="post" action="/github/disconnect" hidden><p>Removes the token.</p><input type="hidden" name="back" value="/roads">`,
		`<button class="ui-btn" type="button" data-size="sm" data-ui-step-cancel>Cancel</button><button class="ui-btn" type="submit" data-variant="danger" data-size="sm">Disconnect now</button>`,
		`<dialog class="ui-dialog" id="gh-token"`, `<form method="post" action="/github/connect">`, `<p>steps</p><div class="ui-dialog-acts">`} {
		if !strings.Contains(got, want) {
			t.Errorf("light lacks %q:\n%s", want, got)
		}
	}
	light.Open = true
	b.Reset()
	if err := kit.Render(&b, "ui/light", light); err != nil {
		t.Fatal(err)
	}
	if got := b.String(); !strings.Contains(got, `aria-expanded="true"`) || !strings.Contains(got, `tabindex="-1">`) || strings.Contains(got, `tabindex="-1" hidden>`) {
		t.Errorf("open, the popover is still hidden:\n%s", got)
	}
}

// A lazy light is drawn grey at once, a plain link to its page, with the light it shows when its fetch fails.
func TestALazyLightIsDrawnNeutralFirst(t *testing.T) {
	var b bytes.Buffer
	if err := kit.Render(&b, "ui/light", kit.Light{ID: "gh", Tone: "good", Icon: "github", Label: "GitHub", Href: "/settings/github", Title: "never drawn", Src: "/part/light/github?back=%2F"}); err != nil {
		t.Fatal(err)
	}
	got := b.String()
	for _, want := range []string{`<div class="ui-lazy" data-ui-src="/part/light/github?back=%2F">`, `<a class="ui-light-btn" href="/settings/github" aria-busy="true">`, `<span class="ui-dot" data-tone="none"></span>`,
		`<template data-ui-failed>`, `Can’t load GitHub.`, `<p class="ui-pop-text" data-ui-cause></p>`, `href="/part/light/github?back=%2F" data-ui-retry>Retry</a>`} {
		if !strings.Contains(got, want) {
			t.Errorf("lazy light lacks %q:\n%s", want, got)
		}
	}
	before, _, _ := strings.Cut(got, "<template")
	if strings.Contains(before, "never drawn") || strings.Contains(before, "ui-pop") || strings.Contains(before, `data-tone="good"`) {
		t.Errorf("the placeholder shows what is not loaded yet:\n%s", got)
	}
}

func TestAHiddenBackValueIsMarkedForKitJS(t *testing.T) {
	var b bytes.Buffer
	l := kit.Light{ID: "gh", Label: "GitHub", Href: "/s", Actions: []kit.Action{{Label: "Disconnect", Confirm: &kit.Confirm{Text: "x", Label: "Disconnect now", Action: "/d",
		Hidden: []kit.Hidden{{Name: "back", Value: "/?pr_sort=newest", Back: true}, {Name: "tab", Value: "prs"}}}}}}
	if err := kit.Render(&b, "ui/light", l); err != nil {
		t.Fatal(err)
	}
	got := b.String()
	if !strings.Contains(got, `<input type="hidden" name="back" value="/?pr_sort=newest" data-ui-back>`) || !strings.Contains(got, `<input type="hidden" name="tab" value="prs">`) {
		t.Errorf("only a Back value carries data-ui-back:\n%s", got)
	}
}

// A change asks the way this app says, else the default it is given, and says where that came from.
func TestAButtonAsksTheWayThisAppOrTheDefaultSays(t *testing.T) {
	del := kit.Button{Label: "Delete", Type: "submit"}
	asked := kit.Button{Label: "Delete", Type: "submit", Confirm: "Delete 7?"}
	named := asked
	named.ConfirmName = "7"
	for name, tt := range map[string]struct {
		app, def, source string
		button           kit.Button
	}{
		"this app's value":               {kit.AskNever, kit.AskName, kit.FromApp, del},
		"the default, y/N":               {"", kit.AskYesNo, kit.FromDefault, asked},
		"a system change's default":      {"", kit.AskName, kit.FromDefault, named},
		"an unknown value is not set":    {"bogus", kit.AskYesNo, kit.FromDefault, asked},
		"an unknown default is y/N":      {"", "bogus", kit.FromDefault, asked},
		"this app's value over a system": {kit.AskYesNo, kit.AskName, kit.FromApp, asked},
	} {
		style, source := kit.ResolveConfirm(tt.app, tt.def)
		if got := del.Ask(style, "Delete 7?", "7"); source != tt.source || got != tt.button {
			t.Errorf("%s: got %s %+v, want %s %+v", name, source, got, tt.source, tt.button)
		}
	}
}

// The Settings form posts back what it shows, and only real types and choices are read.
func TestConfirmSettingsPostsBackWhatItShows(t *testing.T) {
	var b bytes.Buffer
	if err := kit.Render(&b, "ui/confirm-settings", kit.ConfirmSettings{Action: "/settings", App: map[string]string{"move": kit.AskNever}}); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(b.String(), "confirm.scope") {
		t.Errorf("the form posts a scope:\n%s", b.String())
	}
	form := url.Values{}
	for _, m := range regexp.MustCompile(`name="(confirm\.[a-z]+)" value="([a-z-]+)"( checked)?`).FindAllStringSubmatch(b.String(), -1) {
		if m[3] != "" {
			form.Set(m[1], m[2])
		}
	}
	form.Set("confirm.bogus", kit.AskNever)
	got := kit.ConfirmChoices(form, nil)
	if len(got) != len(kit.ActionTypes) || got["move"] != kit.AskNever || got["edit"] != kit.AskDefault || got["delete"] != kit.AskDefault {
		t.Errorf("choices %v", got)
	}
}

// A form drawn with its own types gives back a choice for each of them, none dropped and none more.
func TestConfirmChoicesReadExactlyTheTypesTheFormDrew(t *testing.T) {
	types := []string{"move", "deploy"}
	var b bytes.Buffer
	if err := kit.Render(&b, "ui/confirm-settings", kit.ConfirmSettings{Types: types, App: map[string]string{"deploy": kit.AskName}}); err != nil {
		t.Fatal(err)
	}
	form := url.Values{}
	for _, m := range regexp.MustCompile(`name="(confirm\.[a-z]+)" value="([a-z-]+)" checked`).FindAllStringSubmatch(b.String(), -1) {
		form.Set(m[1], m[2])
	}
	form.Set("confirm.delete", kit.AskNever)
	if got := kit.ConfirmChoices(form, types); len(got) != 2 || got["move"] != kit.AskDefault || got["deploy"] != kit.AskName {
		t.Errorf("choices %v, want move: default and deploy: name only", got)
	}
}

// A path in the home folder shows ~ and copies whole; a path outside it, or in a folder that only starts like it, shows whole.
func TestLocationsShowTheHomeFolderAsTilde(t *testing.T) {
	var b bytes.Buffer
	err := kit.Render(&b, "ui/locations", kit.Locations{Home: "/home/ada/", Items: []kit.Location{
		{Label: "Data", Path: "/home/ada/.local/share/naywee/kanban/"},
		{Label: "Other", Path: "/home/adam/x"},
		{Label: "Board", Path: "/srv/b"},
	}})
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		`data-ui-copy="/home/ada/.local/share/naywee/kanban/" title="Copy /home/ada/.local/share/naywee/kanban/">~/.local/share/naywee/kanban/</button>`,
		`>/home/adam/x</button>`, `>/srv/b</button>`,
	} {
		if !strings.Contains(b.String(), want) {
			t.Errorf("locations lack %q:\n%s", want, b.String())
		}
	}
}

// A type with a change to the system itself says its real default, and says it beside never too, since never does not silence that change.
func TestConfirmSettingsSayTheDefaultOfASystemType(t *testing.T) {
	rows := kit.ConfirmSettings{Types: []string{"delete", "move", "run"}, System: []string{"delete", "run"},
		App: map[string]string{"run": kit.AskNever}}.Rows()
	want := []string{"Ask y/N · name for changes to the system", "Ask y/N", "Don’t ask · name for changes to the system"}
	for i, r := range rows {
		if r.Now != want[i] {
			t.Errorf("%s: Now = %q, want %q", r.Type, r.Now, want[i])
		}
	}
	set := kit.ConfirmSettings{Types: []string{"delete"}, System: []string{"delete"}, App: map[string]string{"delete": kit.AskYesNo}}.Rows()
	if set[0].Now != "Ask y/N" {
		t.Errorf("a yes-no this app sets holds for the system change too: Now = %q", set[0].Now)
	}
}

// Go, React and mankit (the CLI kit, copied into testdata) name the same action types in the same order.
func TestActionTypesAreTheSameInGoReactAndMankit(t *testing.T) {
	js, err := os.ReadFile("react/index.js")
	if err != nil {
		t.Fatal(err)
	}
	m := regexp.MustCompile(`export const actionTypes = \[([^\]]*)\]`).FindSubmatch(js)
	if m == nil {
		t.Fatal("react/index.js has no actionTypes")
	}
	react := regexp.MustCompile(`"([a-z]+)"`).FindAllStringSubmatch(string(m[1]), -1)
	b, err := os.ReadFile("testdata/mankit-action-types.txt")
	if err != nil {
		t.Fatal(err)
	}
	var mankit []string
	for _, line := range strings.Split(strings.TrimSpace(string(b)), "\n") {
		if !strings.HasPrefix(line, "#") {
			mankit = append(mankit, line)
		}
	}
	got := make([]string, len(react))
	for i, r := range react {
		got[i] = r[1]
	}
	if !slices.Equal(got, kit.ActionTypes) || !slices.Equal(mankit, kit.ActionTypes) {
		t.Errorf("Go %v\nReact %v\nmankit %v", kit.ActionTypes, got, mankit)
	}
}

// A closing word the kit has no words for is drawn as given, since by is an open word in the contracts schema; so is a state it does not know.
func TestLicenseDrawsAnUnknownWordAsGiven(t *testing.T) {
	var b bytes.Buffer
	err := kit.Render(&b, "ui/license", kit.License{Show: kit.LicenseShow{State: "public", Build: kit.LicenseBuild{Release: true}, Features: []kit.LicenseFeature{{ID: "share", Tier: "enterprise", By: "public_mode", From: "none"}}}})
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{`<span class="ui-pill ui-license-badge">public</span><b class="ui-license-title">public</b>`, `<td>public_mode</td>`, `<span class="ui-dot" data-tone="none"></span>Off`} {
		if !strings.Contains(b.String(), want) {
			t.Errorf("license lacks %q:\n%s", want, b.String())
		}
	}
}

// The ended headline's date is license show's endedOn, decoded with the rest of the answer; without one it is the state's headline.
func TestLicenseEndedHeadlineTakesEndedOnFromTheAnswer(t *testing.T) {
	for answer, want := range map[string]string{
		`{"state":"free","endedOn":"2026-11-10","warn":true,"build":{"release":true}}`: `<b class="ui-license-title">License ended on <code>2026-11-10</code></b>`,
		`{"state":"free","build":{"release":true}}`:                                    `<b class="ui-license-title">Enterprise features are locked</b>`,
	} {
		var l kit.License
		if err := json.Unmarshal([]byte(answer), &l.Show); err != nil {
			t.Fatal(err)
		}
		var b bytes.Buffer
		if err := kit.Render(&b, "ui/license", l); err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(b.String(), want) {
			t.Errorf("%s lacks %q:\n%s", answer, want, b.String())
		}
	}
}

// The license cases as JSON, so the React test draws the same samples and must match their goldens.
func TestGoldenLicenseCasesForReact(t *testing.T) {
	type sample struct {
		Template string         `json:"template"`
		Props    map[string]any `json:"props"`
	}
	all := map[string]sample{}
	for _, c := range preview.Cases() {
		if c.Part != "license" {
			continue
		}
		b, err := json.Marshal(c.Items[0].Data)
		if err != nil {
			t.Fatal(err)
		}
		props := map[string]any{}
		if err := json.Unmarshal(b, &props); err != nil {
			t.Fatal(err)
		}
		var buttons []kit.Button
		switch d := c.Items[0].Data.(type) {
		case kit.License:
			buttons = d.Actions
		case kit.LicenseLight:
			buttons = d.Actions
		}
		var actions []map[string]string
		for _, a := range buttons {
			actions = append(actions, map[string]string{"label": a.Label, "href": a.Href, "variant": a.Variant})
		}
		if actions != nil {
			props["actions"] = actions
		}
		all[c.State] = sample{Template: c.Items[0].Template, Props: props}
	}
	got, err := json.MarshalIndent(all, "", " ")
	if err != nil {
		t.Fatal(err)
	}
	got = append(got, '\n')
	path := filepath.Join("testdata", "golden", "license-cases.json")
	if *update {
		if err := os.WriteFile(path, got, 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	want, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("%v (run go test -run Golden -update to write it)", err)
	}
	if !bytes.Equal(got, want) {
		t.Error("testdata/golden/license-cases.json differs from the license cases; run go test -run Golden -update")
	}
}

// The notice cases as React props, so react/notice.test.js draws each Go golden from the same data.
func TestGoldenNoticeCasesForReact(t *testing.T) {
	all := map[string]map[string]any{}
	for _, c := range preview.Cases() {
		if c.Part != "notice" {
			continue
		}
		n := c.Items[0].Data.(kit.Notice)
		b, err := json.Marshal(n)
		if err != nil {
			t.Fatal(err)
		}
		props := map[string]any{}
		if err := json.Unmarshal(b, &props); err != nil {
			t.Fatal(err)
		}
		if n.Link != nil {
			props["link"] = map[string]string{"label": n.Link.Label, "href": n.Link.Href}
		}
		var actions []map[string]string
		for _, a := range n.Actions {
			actions = append(actions, map[string]string{"label": a.Label, "variant": a.Variant, "size": a.Size})
		}
		if actions != nil {
			props["actions"] = actions
		}
		props["close"] = n.Close
		all[c.State] = props
	}
	got, err := json.MarshalIndent(all, "", " ")
	if err != nil {
		t.Fatal(err)
	}
	got = append(got, '\n')
	path := filepath.Join("testdata", "golden", "notice-cases.json")
	if *update {
		if err := os.WriteFile(path, got, 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	want, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("%v (run go test -run Golden -update to write it)", err)
	}
	if !bytes.Equal(got, want) {
		t.Error("testdata/golden/notice-cases.json differs from the notice cases; run go test -run Golden -update")
	}
}

// A license with lines and an end date (the kit's types allow both) draws its lines apart from "until <date>", in the row and in the facts; react/license.test.js asserts the same markup.
func TestLicenseDrawsLinesApartFromUntil(t *testing.T) {
	file := kit.LicenseFile{ID: "lic-1", Place: "app", For: "Ada Example", Lines: map[string][]int{"": {7}, "designer": {1}}, Until: "2027-10-31", DaysLeft: new(335), KeyID: "k", Active: true}
	var b bytes.Buffer
	err := kit.Render(&b, "ui/license", kit.License{Show: kit.LicenseShow{State: "licensed", Build: kit.LicenseBuild{Release: true}, License: &file}, List: kit.LicenseList{Licenses: []kit.LicenseFile{file}}})
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{`<span>Designer 1</span><span class="ui-item-sub">until <code>2027-10-31</code></span>`, `<div><dt>Lines</dt><dd>Designer 1</dd></div><div><dt>Until</dt><dd><code>2027-10-31</code></dd></div>`} {
		if !strings.Contains(b.String(), want) {
			t.Errorf("license lacks %q:\n%s", want, b.String())
		}
	}
}

// The badge's word is license show's state, Free, Trial or Licensed, and only the answer's warn colours it, in the Settings card, the bar and the panel alike (ADR-L3).
func TestLicenseBadgeSaysTheStateAndTakesItsColourFromWarn(t *testing.T) {
	for _, c := range []struct {
		show kit.LicenseShow
		want string
	}{
		{kit.LicenseShow{State: "free"}, `<span class="ui-pill ui-license-badge">Free</span>`},
		{kit.LicenseShow{State: "free", Warn: true}, `<span class="ui-pill ui-license-badge" data-tone="warn">Free</span>`},
		{kit.LicenseShow{State: "trial"}, `<span class="ui-pill ui-license-badge">Trial</span>`},
		{kit.LicenseShow{State: "trial", Warn: true}, `<span class="ui-pill ui-license-badge" data-tone="warn">Trial</span>`},
		{kit.LicenseShow{State: "licensed"}, `<span class="ui-pill ui-license-badge">Licensed</span>`},
		{kit.LicenseShow{State: "licensed", Warn: true}, `<span class="ui-pill ui-license-badge" data-tone="warn">Licensed</span>`},
	} {
		for _, it := range []preview.Item{
			{Template: "ui/license", Data: kit.License{Show: c.show}},
			{Template: "ui/bar", Data: kit.Bar{App: "Designer", License: &kit.LicenseLight{Show: c.show}}},
		} {
			var b bytes.Buffer
			if err := kit.Render(&b, it.Template, it.Data); err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(b.String(), c.want) {
				t.Errorf("%s in state %s warn=%v lacks %s:\n%s", it.Template, c.show.State, c.show.Warn, c.want, b.String())
			}
		}
	}
}

// The bar's badge links to the Settings page, and its hidden panel holds the sentence as given, the app's buttons and the features table, with no trial-key button.
func TestTheBarBadgeOpensTheLicensePanel(t *testing.T) {
	show := kit.LicenseShow{State: "trial", Sentence: "Trial: 2 days left, until 2026-11-27.", Warn: true, Features: []kit.LicenseFeature{{ID: "mcp", Tier: "enterprise", On: true, From: "trial"}}}
	var b bytes.Buffer
	err := kit.Render(&b, "ui/bar", kit.Bar{App: "Designer", License: &kit.LicenseLight{Href: "/settings#license", Show: show, Add: &kit.LicenseAdd{}}})
	if err != nil {
		t.Fatal(err)
	}
	html := b.String()
	for _, want := range []string{
		`<a class="ui-light-btn" href="/settings#license" data-ui-light aria-controls="license-pop" aria-expanded="false" aria-haspopup="dialog" title="License">`,
		`<div class="ui-pop ui-license-pop" id="license-pop" role="dialog" aria-label="License" tabindex="-1" hidden>`,
		`<p class="ui-license-sentence">Trial: 2 days left, until 2026-11-27.</p>`,
		`<summary class="ui-btn">Add a license</summary>`,
		`<form class="ui-license-add-form" method="dialog" aria-label="Add a license" data-ui-license-add data-ui-post="/api/licenses"`,
		`<code class="ui-license-id">mcp</code>`,
	} {
		if !strings.Contains(html, want) {
			t.Errorf("bar lacks %q:\n%s", want, html)
		}
	}
	if strings.Contains(strings.ToLower(html), "trial key") {
		t.Errorf("bar draws a trial-key button:\n%s", html)
	}
}

// Each feature row gets a switch drawn from license show's row: it posts to mankit's feature route, enable when off and disable when on, where serve's gate asks.
// Each names the command it runs, feature enable or disable (data-ui-cli), which kit.js disables when GET /api/commands says it is CLI only.
// A row a license locks (by: license, as the State column says) has a locked switch that keeps focus and says why; a free feature off by switch or default switches as any other.
func TestFeatureSwitchesPostToTheFeatureRouteAndALicenseLocksWithItsReason(t *testing.T) {
	rows := []kit.LicenseFeature{
		{ID: "mcp", Title: "Assistant apps", Tier: "enterprise", By: "license", From: "none"},
		{ID: "layout", Title: "Layout", Tier: "free", On: true, From: "none"},
		{ID: "tracing", Title: "Tracing", Tier: "free", By: "switch", From: "none"},
		{ID: "preview", Tier: "free", StartsOff: true, By: "default", From: "none"},
	}
	var b bytes.Buffer
	if err := kit.Render(&b, "ui/license", kit.License{Show: kit.LicenseShow{State: "free", Features: rows}, Switches: true}); err != nil {
		t.Fatal(err)
	}
	html := b.String()
	for _, want := range []string{
		`<th scope="col">Switch</th>`,
		`<button class="ui-license-switch" type="button" role="switch" aria-checked="false" aria-disabled="true" title="Locked: needs a license or trial"><svg viewBox="0 0 16 16"`,
		`<path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"></path></svg><span class="ui-sr">Assistant apps</span></button>`,
		`<button class="ui-license-switch" type="button" role="switch" aria-checked="true" data-ui-post="/api/features/layout/disable" data-ui-post-name="layout" data-ui-post-label="Switch off" data-ui-cli="feature disable"><span class="ui-sr">Layout</span></button>`,
		`<button class="ui-license-switch" type="button" role="switch" aria-checked="false" data-ui-post="/api/features/tracing/enable" data-ui-post-name="tracing" data-ui-post-label="Switch on" data-ui-cli="feature enable"><span class="ui-sr">Tracing</span></button>`,
		`<button class="ui-license-switch" type="button" role="switch" aria-checked="false" data-ui-post="/api/features/preview/enable" data-ui-post-name="preview" data-ui-post-label="Switch on" data-ui-cli="feature enable"><span class="ui-sr">preview</span></button>`,
	} {
		if !strings.Contains(html, want) {
			t.Errorf("license lacks %q:\n%s", want, html)
		}
	}
	for _, not := range []string{" disabled", `aria-haspopup="dialog"><span class="ui-sr">`, "<form", "data-ui-confirm"} {
		if strings.Contains(html, not) {
			t.Errorf("license switches draw %q:\n%s", not, html)
		}
	}
	b.Reset()
	if err := kit.Render(&b, "ui/license", kit.License{Show: kit.LicenseShow{State: "free", Features: rows}}); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(b.String(), "ui-license-switch") || strings.Contains(b.String(), ">Switch</th>") {
		t.Errorf("license without switches draws one:\n%s", b.String())
	}
}

// The config file cases as JSON, so the React test draws the same samples and must match their goldens.
func TestGoldenConfigCasesForReact(t *testing.T) {
	all := map[string]kit.ConfigEditor{}
	for _, c := range preview.Cases() {
		if c.Part == "config-editor" {
			all[c.State] = c.Items[0].Data.(kit.ConfigEditor)
		}
	}
	got, err := json.MarshalIndent(all, "", " ")
	if err != nil {
		t.Fatal(err)
	}
	got = append(got, '\n')
	path := filepath.Join("testdata", "golden", "config-cases.json")
	if *update {
		if err := os.WriteFile(path, got, 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	want, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("%v (run go test -run Golden -update to write it)", err)
	}
	if !bytes.Equal(got, want) {
		t.Error("testdata/golden/config-cases.json differs from the config file cases; run go test -run Golden -update")
	}
}

// The gutter numbers every line of the text, an empty file too, and puts each problem on its line; one at no line, or past the end, marks none.
func TestConfigLinesCarryTheProblemsAtThem(t *testing.T) {
	c := kit.ConfigEditor{File: &kit.ConfigFile{Text: "a: 1\nb: 2"}, Errors: []kit.LineError{{Line: 2, Detail: "b: no"}, {Line: 2, Detail: "b: never"}, {Detail: "check"}, {Line: 9, Detail: "far"}}}
	want := []kit.ConfigLine{{N: 1}, {N: 2, Errors: "b: no; b: never"}}
	if got := c.Lines(); !slices.Equal(got, want) {
		t.Errorf("Lines() = %v, want %v", got, want)
	}
	if got := (kit.ConfigEditor{File: &kit.ConfigFile{}}).Lines(); !slices.Equal(got, []kit.ConfigLine{{N: 1}}) {
		t.Errorf("an empty file's Lines() = %v, want one line", got)
	}
}

// The Technical details' Trace id is the traceparent's 32-character trace id, and none for a value that is not a traceparent.
func TestNoticeFactsShowTheTraceIdOfTheTraceparent(t *testing.T) {
	n := kit.Notice{Meaning: "error", Title: "Could not save", Traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"}
	if got, want := n.Facts(), []kit.NoticeFact{{Label: "Trace id", Value: "4bf92f3577b34da6a3ce929d0e0e4736"}}; !slices.Equal(got, want) {
		t.Errorf("Facts() = %v, want %v", got, want)
	}
	n.Traceparent = "00-aa-bb-01"
	if got := n.Facts(); len(got) != 0 {
		t.Errorf("Facts() of a value that is not a traceparent = %v, want none", got)
	}
}

// A word the kit has no look for is drawn as ShownAs when the kit has a look for that, else as a warning, and a notice with no Meaning has no look; the sender's word stays in Facts; react/notice.test.js asserts the same.
func TestNoticeLookAndFactsFollowShownAs(t *testing.T) {
	for _, c := range []struct {
		n     kit.Notice
		look  string
		facts []kit.NoticeFact
	}{
		{kit.Notice{Meaning: "celebration", ShownAs: "info"}, "info", []kit.NoticeFact{{Label: "Meaning", Value: "celebration"}}},
		{kit.Notice{Meaning: "celebration", ShownAs: "party"}, "warning", []kit.NoticeFact{{Label: "Meaning", Value: "celebration"}}},
		{kit.Notice{Meaning: "celebration"}, "warning", []kit.NoticeFact{{Label: "Meaning", Value: "celebration"}}},
		{kit.Notice{Meaning: "success", ShownAs: "error"}, "success", nil},
		{kit.Notice{ShownAs: "error"}, "", nil},
		{kit.Notice{Tone: "warn"}, "", nil},
	} {
		if got := c.n.Look(); got != c.look {
			t.Errorf("%+v Look() = %q, want %q", c.n, got, c.look)
		}
		if got := c.n.Facts(); !slices.Equal(got, c.facts) {
			t.Errorf("%+v Facts() = %v, want %v", c.n, got, c.facts)
		}
	}
}

// Go has no kind: the ui/notice partial is always the in-page notice, never a dialog, so the layout check (D1047) is the React test.
// This pins only the look: a notice shown as a question has the question's look and word.
func TestNoticeShownAsQuestionHasTheQuestionLook(t *testing.T) {
	var b bytes.Buffer
	if err := kit.Render(&b, "ui/notice", kit.Notice{Meaning: "celebration", ShownAs: "question", Title: "Board saved"}); err != nil {
		t.Fatal(err)
	}
	html := b.String()
	if !strings.Contains(html, `data-meaning="question"`) || !strings.Contains(html, `<span class="ui-notice-word">Question</span>`) {
		t.Errorf("a notice shown as a question has no question look: %s", html)
	}
}
