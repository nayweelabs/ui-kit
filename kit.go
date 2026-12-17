// Package kit is the org's shared UI kit for Go apps: the CSS, fonts and kit.js as an embedded file system, and html/template partials named "ui/…" that draw the shell and every part with the kit's classes.
package kit

import (
	"embed"
	"fmt"
	"html/template"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"strings"
	"sync"
)

//go:generate go run ./cmd/ui-kit-tokens

//go:embed brand css fonts js partials
var files embed.FS

// Prefix is the path Assets serves the kit's files under.
const Prefix = "/ui-kit/"

// FS returns the kit's static files: brand/, css/, fonts/ and js/.
func FS() fs.FS {
	return files
}

// Assets serves brand/, css/, fonts/ and js/ under Prefix: mux.Handle(kit.Prefix, kit.Assets()).
func Assets() http.Handler {
	static := http.FileServerFS(files)
	return http.StripPrefix(strings.TrimSuffix(Prefix, "/"), http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !servable(r.URL.Path) {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		if t, ok := contentTypes[path.Ext(r.URL.Path)]; ok {
			w.Header().Set("Content-Type", t)
		}
		static.ServeHTTP(w, r)
	}))
}

// contentTypes are the types Go's own table lacks, so they do not depend on the machine's mime files.
var contentTypes = map[string]string{
	".ico":         "image/x-icon",
	".webmanifest": "application/manifest+json",
}

func servable(p string) bool {
	// Only a clean path is served: /brand/../partials/x never reaches partials/, and a folder (a trailing /) is never listed.
	clean := path.Clean(p)
	for _, dir := range []string{"/brand/", "/css/", "/fonts/", "/js/"} {
		if strings.HasPrefix(clean, dir) && len(clean) > len(dir) && clean == p {
			return true
		}
	}
	return false
}

// BrandFile is the URL path one file of brand/ is served at under Prefix: kit.BrandFile("favicon.svg") is "/ui-kit/brand/favicon.svg". An app that serves the kit under Page.Assets uses Page.BrandFile.
func BrandFile(name string) string {
	return Page{}.BrandFile(name)
}

// BrandFile is the URL path one file of brand/ is served at under p's Assets: with Assets "/static/kit", "/static/kit/brand/favicon.svg".
func (p Page) BrandFile(name string) string {
	return assetsOf(p) + "brand/" + name
}

// brandIcons are the favicon links "ui/brand-head" draws; Manifest is only Naywee's, as site.webmanifest names Naywee.
type brandIcons struct {
	SVG, Icon, Apple, Manifest string
}

// brands are the favicon sets of the products with their own logo; every other product draws Naywee's, under "".
var brands = map[string]brandIcons{
	"":         {SVG: "favicon.svg", Icon: "favicon.ico", Apple: "apple-touch-icon.png", Manifest: "site.webmanifest"},
	"designer": {SVG: "Naywee_Designer_Icon_Color.svg", Icon: "Naywee_Designer_AppIcon_32.png", Apple: "Naywee_Designer_AppIcon_180.png"},
	"fleet":    {SVG: "Naywee_Fleet_Icon_Color.svg", Icon: "Naywee_Fleet_AppIcon_32.png", Apple: "Naywee_Fleet_AppIcon_180.png"},
}

func assetsOf(p Page) string {
	if p.Assets == "" {
		return Prefix
	}
	return strings.TrimSuffix(p.Assets, "/") + "/"
}

// Templates returns a new template set holding every "ui/…" partial and the kit's functions. An app parses its own templates into it: kit.Templates().ParseFS(appFS, "views/*.html").
func Templates() *template.Template {
	return template.Must(base().Clone())
}

var base = sync.OnceValue(func() *template.Template {
	return template.Must(template.New("ui").Funcs(Funcs()).ParseFS(files, "partials/*.html"))
})

// Funcs are the functions the partials use; an app may use them in its own templates too.
func Funcs() template.FuncMap {
	return template.FuncMap{
		// ext opens a link to another site in a new tab; links inside the app stay in the same tab.
		"ext": func(href string) template.HTMLAttr {
			if strings.HasPrefix(href, "http://") || strings.HasPrefix(href, "https://") {
				return ` target="_blank" rel="noopener noreferrer"`
			}
			return ""
		},
		"pill":   func(tone, label string) Pill { return Pill{Tone: tone, Label: label} },
		"tag":    func(label string) Pill { return Pill{Variant: "tag", Label: label} },
		"status": func(tone, label string) Status { return Status{Tone: tone, Label: label} },
		"count":  func(tone string, n int) Count { return Count{Tone: tone, N: n} },
		"star":   func(text string, chip bool) Star { return Star{Text: text, Chip: chip} },
		"skeleton": func(shape string, lines int) Skeleton {
			return Skeleton{Shape: shape, Lines: lines}
		},
		"countText": func(n int) string {
			if n > 99 {
				return "99+"
			}
			return fmt.Sprint(n)
		},
		"last":   func(i, n int) bool { return i == n-1 },
		"pct":    func(f float64) string { return fmt.Sprintf("%.2f%%", f*100) },
		"assets": assetsOf,
		// brandIcons is p.Brand's favicon set under p's Assets, in any case; a brand without its own set draws Naywee's.
		"brandIcons": func(p Page) brandIcons {
			b, ok := brands[strings.ToLower(p.Brand)]
			if !ok {
				b = brands[""]
			}
			b.SVG, b.Icon, b.Apple = p.BrandFile(b.SVG), p.BrandFile(b.Icon), p.BrandFile(b.Apple)
			if b.Manifest != "" {
				b.Manifest = p.BrandFile(b.Manifest)
			}
			return b
		},
		// lazySection is a lazy section's placeholder: its head and skeleton, without Src.
		"lazySection": func(s Section) Section {
			s.Src, s.Loading, s.Body, s.Problem, s.Empty, s.Count, s.More = "", true, "", nil, nil, nil, nil
			return s
		},
		// failedSection is the section a lazy section becomes when its fetch fails: its head and an error box with Retry.
		"failedSection": func(s Section) Section {
			src := s.Src
			s.Src, s.Full, s.Loading, s.Body, s.Empty, s.Count, s.More = "", "", false, "", nil, nil, nil
			s.Problem = &Problem{Title: "Can’t load " + s.Title + ".", Retry: src}
			return s
		},
		// submitButton is b as the submit button of its form.
		"submitButton": func(b Button) Button {
			b.Type = "submit"
			return b
		},
		// lazyLight is a lazy light's placeholder: grey, its icon and word only.
		"lazyLight": func(l Light) Light {
			return Light{Icon: l.Icon, Label: l.Label, Href: l.Href}
		},
		// failedLight is the light a lazy light becomes when its fetch fails: grey, with the cause and Retry.
		"failedLight": func(l Light) Light {
			return Light{ID: l.ID, Tone: "none", Icon: l.Icon, Label: l.Label, Href: l.Href, Title: "Can’t load " + l.Label + ".", Retry: l.Src}
		},
		// addIn is the add-license part with id as its ID when it has none, so the panel's and the section's parts on one page do not share ids.
		"addIn": func(id string, a *LicenseAdd) LicenseAdd {
			c := *a
			if c.ID == "" {
				c.ID = id
			}
			return c
		},
		"orDefault": func(fallback, v string) string {
			if v == "" {
				return fallback
			}
			return v
		},
	}
}

// Render draws one partial with its data, for apps that build a page from pieces.
func Render(w io.Writer, name string, data any) error {
	return Templates().ExecuteTemplate(w, name, data)
}

// HTML draws one partial into template.HTML, ready to be a Section's or a Page's Body.
func HTML(t *template.Template, name string, data any) (template.HTML, error) {
	var b strings.Builder
	if err := t.ExecuteTemplate(&b, name, data); err != nil {
		return "", err
	}
	return template.HTML(b.String()), nil // #nosec G203 -- output of html/template, already escaped
}

// Short is path with the home folder written as ~.
func (l Locations) Short(path string) string {
	home := l.Home
	if home == "" {
		home, _ = os.UserHomeDir()
	}
	home = strings.TrimSuffix(home, "/")
	if home != "" && (path == home || strings.HasPrefix(path, home+"/")) {
		return "~" + path[len(home):]
	}
	return path
}
