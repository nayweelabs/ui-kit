package kit

import (
	"maps"
	"slices"
	"strconv"
	"strings"
)

// License is the License and features section of a Settings page ("ui/license"): the app's two license answers as they are, drawn as given.
// Each field's meaning is said once, in the contracts schemas (mankit/v3 license-show and license-list); the tests in contracttest/ hold these types to them.
type License struct {
	Show     LicenseShow      `json:"show"`               // GET /api/license, as `<app> license show` answers
	List     LicenseList      `json:"list"`               // GET /api/licenses, as `<app> license list` answers
	Version  string           `json:"version,omitempty"`  // the version of the running build, as the page already has it
	Switches *FeatureSwitches `json:"switches,omitempty"` // the on/off switch of each feature row; without it the rows have none
	Actions  []Button         `json:"-"`                  // the app's own buttons, such as Add a license
}

// FeatureSwitches is the on/off switch of each feature row of the License section.
// Features is the app's GET /api/features (`<app> feature list`) as it is; each row whose id it lists gets a switch drawn from that state.
// A switch asks first, then posts feature (the id) and on (true or false) to Action, where the app runs `<app> feature enable|disable` and refuses a post without confirm=yes (Confirmed).
// An enterprise feature that a license closes (by: license) has no usable switch; a free feature never needs a license (ADR-L2), so its switch is never locked.
type FeatureSwitches struct {
	Action   string         `json:"action"`
	Features []FeatureState `json:"features"`
}

// FeatureState is one feature of `<app> feature list`: featureState (mankit/v1 defs).
type FeatureState struct {
	ID        string         `json:"id"`
	Title     string         `json:"title"`
	Covers    string         `json:"covers"`
	Needs     []FeatureValue `json:"needs,omitempty"`
	StartsOff bool           `json:"startsOff,omitempty"`
	Tier      string         `json:"tier,omitempty"`
	On        bool           `json:"on"`
	By        string         `json:"by,omitempty"`
	Missing   []FeatureValue `json:"missing,omitempty"`
}

// Locked is true for an enterprise feature a license closes: its switch cannot be used. A free feature is never locked (ADR-L2).
func (f FeatureState) Locked() bool { return f.Tier == "enterprise" && f.By == "license" }

// LicenseFeatures is the features table ("ui/license-features"): license show's features and counts, and the switches when the app gives them.
type LicenseFeatures struct {
	Features []LicenseFeature `json:"features"`
	Counts   LicenseCounts    `json:"counts"`
	Switches *FeatureSwitches `json:"switches,omitempty"`
}

// Table is the License section's features table: license show's rows with the app's switches.
func (l License) Table() LicenseFeatures {
	return LicenseFeatures{Features: l.Show.Features, Counts: l.Show.Counts, Switches: l.Switches}
}

// Table is license show's features table, with no switches.
func (s LicenseShow) Table() LicenseFeatures {
	return LicenseFeatures{Features: s.Features, Counts: s.Counts}
}

// Switch is the switch state of the feature id, or nil when the table has no switch for it.
func (t LicenseFeatures) Switch(id string) *FeatureState {
	if t.Switches == nil {
		return nil
	}
	for i := range t.Switches.Features {
		if t.Switches.Features[i].ID == id {
			return &t.Switches.Features[i]
		}
	}
	return nil
}

// LicenseLight is the license badge of the top bar ("ui/license-light"), set on kit.Bar.License: license show's word, Free, Trial or Licensed, in the warn colour when Show.Warn is set (ADR-L3).
// It is a link to Href, the app's Settings page; kit.js opens the License panel under it instead ("ui/license-panel"), drawn from the License section's parts: the badge, Show.Sentence as given, the app's Actions and the features table.
// Show is GET /api/license as it is. ID names the panel ("license" when empty); Open draws it open.
type LicenseLight struct {
	ID      string      `json:"id,omitempty"`
	Href    string      `json:"href,omitempty"`
	Show    LicenseShow `json:"show"`
	Actions []Button    `json:"-"` // the app's own buttons, such as Add a license
	Open    bool        `json:"open,omitempty"`
}

// LicenseShow is the data of license show (mankit/v3 license-show).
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
