package kit

import "strings"

// ConfigEditor is the Config file section of a Settings page ("ui/config-editor"), which an app mounts as a tab: the app's config.yaml from mankit's config door, GET /api/config, as it is, in a text area with line numbers.
// Save sends PUT /api/config with {text, version} through serve's confirm gate, the way a feature switch posts: kit.js asks the gate's Question (428) in the kit's dialog, which always asks and never offers to remember,
// then sends it again with confirm=<its id>. A refusal (400) shows each problem at its at[].line, beside the line number; 409 with reason changed shows its detail (the file moved on since it was read, or a yes that came too late) and offers Save again and Reload; any other problem shows its detail.
// A save that went through, and Reload, which asks first when the text was edited, reload the lazy section, or the page. A plain form cannot send a JSON body, so without kit.js nothing is saved.
// When GET /api/commands says config apply is CLI only, kit.js disables Save and says to run it in a terminal with the app's command from the same answer; the text stays readable.
type ConfigEditor struct {
	ID      string      `json:"id,omitempty"`      // names the text area ("config-file" when empty)
	File    *ConfigFile `json:"file,omitempty"`    // GET /api/config's data; nil when it failed
	Problem string      `json:"problem,omitempty"` // the detail of GET's problem when it failed, which points to config apply
	Errors  []LineError `json:"errors,omitempty"`  // a refused save's problems, as kit.js draws them; an app leaves it empty
	Changed string      `json:"changed,omitempty"` // the detail of a save refused as changed, as kit.js draws it; an app leaves it empty
}

// ConfigFile is the data of GET /api/config (mankit/v3 config-file).
type ConfigFile struct {
	Path    string `json:"path"`
	Text    string `json:"text"`
	Version string `json:"version"`
	Hidden  string `json:"hidden"`
}

// LineError is one problem of a refused save: its detail and the line of the text it is at, 0 when it names none.
type LineError struct {
	Line   int    `json:"line,omitempty"`
	Detail string `json:"detail"`
}

// ConfigLine is one line number of the text area's gutter, with the problems at it.
type ConfigLine struct {
	N      int
	Errors string
}

// Lines are the gutter's line numbers, one per line of the file's text, each with the details of the problems at it.
func (c ConfigEditor) Lines() []ConfigLine {
	text := ""
	if c.File != nil {
		text = c.File.Text
	}
	lines := make([]ConfigLine, strings.Count(text, "\n")+1)
	for i := range lines {
		lines[i].N = i + 1
	}
	for _, e := range c.Errors {
		if e.Line < 1 || e.Line > len(lines) {
			continue
		}
		l := &lines[e.Line-1]
		if l.Errors != "" {
			l.Errors += "; "
		}
		l.Errors += e.Detail
	}
	return lines
}
