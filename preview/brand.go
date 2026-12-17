package preview

import (
	"html/template"

	kit "go.naywee.com/ui-kit"
)

// brandLogo is one logo row of the brand page: the files for a light ground and for a dark ground.
type brandLogo struct {
	ID, Title, Note, Alt string
	Width                int
	Light, Dark          []string
}

// brandIcon is one favicon or app icon, drawn at Size px.
type brandIcon struct {
	Src, Label, Alt string
	Size            int
}

// brand is every logo of brand/ on light and dark, and the favicon sets "ui/brand-head" draws.
func brand(tpl *template.Template) (kit.Page, error) {
	f := func(names ...string) []string {
		var out []string
		for _, n := range names {
			out = append(out, kit.BrandFile(n))
		}
		return out
	}
	logos := []brandLogo{
		{ID: "naywee", Title: "Naywee logo", Note: "Every surface that is not a product's own. 160 px wide at least.", Alt: "Naywee", Width: 240,
			Light: f("Naywee_Lockup_Color_Light.svg", "Naywee_Lockup_Mono_Navy.svg"), Dark: f("Naywee_Lockup_Color_Dark.svg", "Naywee_Lockup_Mono_White.svg")},
		{ID: "wayline", Title: "Wayline symbol", Note: "A header of a product without its own logo. 24 px at least.", Alt: "Naywee", Width: 48,
			Light: f("Wayline_Icon_Color.svg", "Wayline_Icon_Mono_Navy.svg"), Dark: f("Wayline_Icon_Color.svg", "Wayline_Icon_Mono_White.svg")},
		{ID: "wordmark", Title: "Wordmark", Alt: "Naywee", Width: 200,
			Light: f("Naywee_Wordmark_Light.svg"), Dark: f("Naywee_Wordmark_Dark.svg")},
		{ID: "designer", Title: "Designer", Note: "Designer's own surface. Lockup 190 px wide at least, icon 28 px.", Alt: "Naywee Designer", Width: 260,
			Light: f("Naywee_Designer_Lockup_Color_Light.svg", "Naywee_Designer_Lockup_Mono_Navy.svg"), Dark: f("Naywee_Designer_Lockup_Color_Dark.svg", "Naywee_Designer_Lockup_Mono_White.svg")},
		{ID: "designer-icon", Title: "Designer icon", Alt: "Naywee Designer", Width: 48,
			Light: f("Naywee_Designer_Icon_Color.svg", "Naywee_Designer_Icon_Mono_Navy.svg"), Dark: f("Naywee_Designer_Icon_Color.svg", "Naywee_Designer_Icon_Mono_White.svg")},
		{ID: "fleet", Title: "Fleet", Note: "Fleet's own surface. Lockup 190 px wide at least, icon 28 px.", Alt: "Naywee Fleet", Width: 260,
			Light: f("Naywee_Fleet_Lockup_Color_Light.svg", "Naywee_Fleet_Lockup_Mono_Navy.svg"), Dark: f("Naywee_Fleet_Lockup_Color_Dark.svg", "Naywee_Fleet_Lockup_Mono_White.svg")},
		{ID: "fleet-icon", Title: "Fleet icon", Alt: "Naywee Fleet", Width: 48,
			Light: f("Naywee_Fleet_Icon_Color.svg", "Naywee_Fleet_Icon_Mono_Navy.svg"), Dark: f("Naywee_Fleet_Icon_Color.svg", "Naywee_Fleet_Icon_Mono_White.svg")},
	}
	icon := func(name, alt string, size int) brandIcon {
		return brandIcon{Src: kit.BrandFile(name), Label: name, Alt: alt, Size: size}
	}
	icons := []brandIcon{
		icon("favicon.svg", "Naywee", 64), icon("favicon.ico", "Naywee", 32), icon("favicon-32.png", "Naywee", 32), icon("favicon-16.png", "Naywee", 16),
		icon("apple-touch-icon.png", "Naywee", 90), icon("android-chrome-192.png", "Naywee", 96),
		icon("Naywee_Designer_AppIcon_180.png", "Naywee Designer", 90), icon("Naywee_Fleet_AppIcon_180.png", "Naywee Fleet", 90),
	}
	body, err := kit.HTML(tpl, "preview/brand", map[string]any{"Logos": logos, "Icons": icons, "Themes": []string{"light", "dark"}})
	return kit.Page{Header: kit.Head{Title: "Brand", Lede: "Every logo in brand/ on a light and a dark ground, and the favicons the shell draws (kit.Page.Brand)."}, Body: body}, err
}
