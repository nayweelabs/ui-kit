package kit

import (
	"maps"
	"slices"
	"strconv"
	"strings"
)

// License is the License and features section of a Settings page ("ui/license"): the app's two license answers as they are, drawn as given.
// Each field's meaning is said once, in the contracts schemas (mankit/v4 license-show and mankit/v3 license-list); the tests in contracttest/ hold these types to them.
type License struct {
	Show     LicenseShow `json:"show"`               // GET /api/license, as `<app> license show` answers
	List     LicenseList `json:"list"`               // GET /api/licenses, as `<app> license list` answers
	Version  string      `json:"version,omitempty"`  // the version of the running build, as the page already has it
	Switches bool        `json:"switches,omitempty"` // an on/off switch on each feature row; without it the rows have none
	Add      *LicenseAdd `json:"add,omitempty"`      // the add-license part, first of the actions
	Actions  []Button    `json:"-"`                  // the app's own buttons, such as Show the license file
}

// LicenseAdd is the add-license part ("ui/license-add") of the License section and the License panel: a button that opens a form where the person picks a license file or pastes it,
// and keeps it for this app or, with "for every app it names", in the org folder. kit.js posts the file's content as the body (JSON) to mankit's license route, POST /api/licenses, with ?org=true for the org folder,
// through serve's confirm gate as a feature switch does: it asks the gate's Question (428) in the kit's dialog, then posts again with confirm=<its id>, shows a refusal's detail (such as a bad signature, answered 400 before any question) in the form,
// and reloads the section once the license is taken. A plain form cannot send a JSON body, so without kit.js (or React) the form sends nothing.
// When GET /api/commands says license add is CLI only, kit.js disables the form's button and says under it to run the command in a terminal.
type LicenseAdd struct {
	ID      string `json:"id,omitempty"`      // names the form's fields ("license-add-section" in the License section, "license-add-panel" in the License panel, "license-add" on its own, when empty); give each part on one page its own
	Label   string `json:"label,omitempty"`   // the button's words ("Add a license" when empty)
	Variant string `json:"variant,omitempty"` // the button's variant, such as primary
	Open    bool   `json:"open,omitempty"`    // draws the form open
}

// LicenseFeatures is the features table ("ui/license-features"): license show's features and counts, and with Switches an on/off switch per row.
// A switch posts to mankit's feature route, POST /api/features/<id>/enable or /disable, through serve's confirm gate: kit.js asks the gate's Question (428) in the kit's dialog,
// then posts again with confirm=<its id>, shows a problem's detail (such as refused feature_locked) in the table, and reloads the section once the switch went through.
// A row a license locks (by: license, as the State column says) has a locked switch that says why; the schema gives by: license only to an enterprise feature (ADR-L2).
// A row this machine holds off (by: env) has a greyed switch that cannot be switched and names its variable as the answer gives it (mankit/v4 license-show).
// When GET /api/commands says feature enable or feature disable is CLI only, kit.js disables those switches and says under the table, with the command's variable as that answer gives it, to run the command in a terminal.
type LicenseFeatures struct {
	Features []LicenseFeature `json:"features"`
	Counts   LicenseCounts    `json:"counts"`
	Switches bool             `json:"switches,omitempty"`
}

// Table is the License section's features table: license show's rows with the app's switches.
func (l License) Table() LicenseFeatures {
	return LicenseFeatures{Features: l.Show.Features, Counts: l.Show.Counts, Switches: l.Switches}
}

// Table is license show's features table, with no switches.
func (s LicenseShow) Table() LicenseFeatures {
	return LicenseFeatures{Features: s.Features, Counts: s.Counts}
}

// LicenseLight is the license badge of the top bar ("ui/license-light"), set on kit.Bar.License: license show's word, Free, Trial or Licensed, in the warn colour when Show.Warn is set (ADR-L3).
// It is a link to Href, the app's Settings page; kit.js opens the License panel under it instead ("ui/license-panel"), drawn from the License section's parts: the badge, Show.Sentence as given, the add-license part (Add), the app's Actions and the features table.
// Show is GET /api/license as it is. ID names the panel ("license" when empty); Open draws it open.
type LicenseLight struct {
	ID      string      `json:"id,omitempty"`
	Href    string      `json:"href,omitempty"`
	Show    LicenseShow `json:"show"`
	Add     *LicenseAdd `json:"add,omitempty"` // the add-license part, first of the actions
	Actions []Button    `json:"-"`             // the app's own buttons
	Open    bool        `json:"open,omitempty"`
}

// LicenseShow is the data of license show (mankit/v4 license-show).
type LicenseShow struct {
	State    string           `json:"state"`
	EndedOn  string           `json:"endedOn,omitempty"`
	Sentence string           `json:"sentence,omitempty"`
	Warn     bool             `json:"warn,omitempty"`
	Build    LicenseBuild     `json:"build"`
	License  *LicenseFile     `json:"license,omitempty"`
	Trial    *LicenseTrial    `json:"trial,omitempty"`
	Counts   LicenseCounts    `json:"counts"`
	Features []LicenseFeature `json:"features"`
}

// LicenseList is the data of license list (mankit/v3 license-list).
type LicenseList struct {
	Licenses []LicenseFile `json:"licenses"`
	Refused  []RefusedFile `json:"refused"`
}

// LicenseBuild is license show build.
type LicenseBuild struct {
	Release bool `json:"release"`
}

// LicenseFile is one license the app took: a row of license list, and license show's active license.
type LicenseFile struct {
	ID       string           `json:"id"`
	Place    string           `json:"place"`
	For      string           `json:"for"`
	Lines    map[string][]int `json:"lines,omitempty"`
	Issued   string           `json:"issued"`
	Until    string           `json:"until,omitempty"`
	DaysLeft *int             `json:"daysLeft,omitempty"`
	Ended    bool             `json:"ended"`
	KeyID    string           `json:"keyId"`
	Window   *Window          `json:"window,omitempty"`
	Active   bool             `json:"active"`
}

// LicenseTrial is license show trial: the app's trial, which is not a license.
type LicenseTrial struct {
	Until    string  `json:"until"`
	DaysLeft int     `json:"daysLeft"`
	Ended    bool    `json:"ended"`
	Window   *Window `json:"window,omitempty"`
}

// RefusedFile is one of license list refused: a file the app read but did not take.
type RefusedFile struct {
	ID     string `json:"id,omitempty"`
	File   string `json:"file"`
	Type   string `json:"type"`
	Reason string `json:"reason"`
}

// LicenseCounts is license show counts.
type LicenseCounts struct {
	Free       int `json:"free"`
	Enterprise int `json:"enterprise"`
	On         int `json:"on"`
	Locked     int `json:"locked"`
}

// Window is license list window: the countdown a bar draws DaysLeft against.
type Window struct {
	Of int `json:"of"`
}

// LicenseFeature is one of license show features: a featureState with from and until.
type LicenseFeature struct {
	ID        string         `json:"id"`
	Title     string         `json:"title"`
	Covers    string         `json:"covers"`
	Needs     []FeatureValue `json:"needs,omitempty"`
	Tier      string         `json:"tier"`
	On        bool           `json:"on"`
	By        string         `json:"by,omitempty"`
	StartsOff bool           `json:"startsOff,omitempty"`
	Missing   []FeatureValue `json:"missing,omitempty"`
	From      string         `json:"from"`
	Until     string         `json:"until,omitempty"`
	Variable  string         `json:"variable,omitempty"`
}

// FeatureValue is one value a feature needs: featureValue.
type FeatureValue struct {
	Name    string `json:"name"`
	Purpose string `json:"purpose"`
}

// LineNames is the product lines the license opens as a reader names them, such as "Designer 1", in product order.
func (f LicenseFile) LineNames() []string {
	var names []string
	for _, product := range slices.Sorted(maps.Keys(f.Lines)) {
		if product == "" {
			continue
		}
		for _, line := range f.Lines[product] {
			names = append(names, strings.ToUpper(product[:1])+product[1:]+" "+strconv.Itoa(line))
		}
	}
	return names
}
