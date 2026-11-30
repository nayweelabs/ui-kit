package kit

// License is the License and features section of a Settings page ("ui/license"): the app's two license answers as they are, drawn as given.
// Each field's meaning is said once, in the contracts schemas (mankit/v3 license-show and license-list); a test holds these types to them.
type License struct {
	Show    LicenseShow `json:"show"`              // GET /api/license, as `<app> license show` answers
	List    LicenseList `json:"list"`              // GET /api/licenses, as `<app> license list` answers
	Version string      `json:"version,omitempty"` // the version of the running build, as the page already has it
	Trial   string      `json:"trial,omitempty"`   // where to ask for a trial key, drawn as a button; the app sets it only when use is free
	Actions []Button    `json:"-"`                 // the app's own buttons, such as Add a license
}

// LicenseShow is the data of license show (mankit/v3 license-show).
type LicenseShow struct {
	State    string           `json:"state"`
	EndedOn  string           `json:"endedOn,omitempty"`
	Sentence string           `json:"sentence,omitempty"`
	Warn     bool             `json:"warn,omitempty"`
	Build    LicenseBuild     `json:"build"`
	License  *LicenseFile     `json:"license,omitempty"` // the active license; nil when none is active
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
	DaysLeft *int             `json:"daysLeft,omitempty"` // absent when the license never ends, and 0 once it has ended
	Ended    bool             `json:"ended"`
	KeyID    string           `json:"keyId"`
	Window   *Window          `json:"window,omitempty"` // with it, a countdown bar of DaysLeft
	Active   bool             `json:"active"`
}

// LicenseTrial is license show trial: the app's trial, which is not a license.
type LicenseTrial struct {
	Until    string  `json:"until"`
	DaysLeft int     `json:"daysLeft"`
	Ended    bool    `json:"ended"`
	Window   *Window `json:"window,omitempty"` // with it, a countdown bar of DaysLeft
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

// Window is the countdown's length, which the bar draws DaysLeft against.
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

// TrialButton is the button that says how to get a trial key, or nil without Trial.
func (l License) TrialButton() *Button {
	if l.Trial == "" {
		return nil
	}
	return &Button{Label: "How to get a trial key", Variant: "primary", Href: l.Trial}
}
