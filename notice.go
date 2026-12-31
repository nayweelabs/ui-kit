package kit

import (
	"fmt"
	"regexp"
	"strings"
)

// Notice is news about the whole page, or one message a person is told ("ui/notice"). Tone is "good", "info" or "warn".
//
// Meaning gives it a message's look instead of a tone, by mankit/v5 notice's meaning: question, success, info, warning
// or error, each with its own mark and word. A word it has no look for is drawn as ShownAs (the meaning the message was
// shown as, notice.shown's shownAs) when the kit has a look for that, else as a warning, and is named in the
// Technical details. Details and Traceparent fill the closed Technical details part, with Copy. Close draws a close
// button that kit.js answers by removing the notice; Actions are the message's own buttons. A mankit/v5 notice's text
// is the Title; Text stays the paragraph under it.
type Notice struct {
	Tone        string         `json:"tone,omitempty"`
	Meaning     string         `json:"meaning,omitempty"`
	ShownAs     string         `json:"shownAs,omitempty"`
	Title       string         `json:"title"`
	Text        string         `json:"text,omitempty"`
	Link        *Link          `json:"-"`
	Details     *NoticeDetails `json:"details,omitempty"`
	Traceparent string         `json:"traceparent,omitempty"`
	Close       bool           `json:"-"`
	Actions     []Button       `json:"-"`
}

// NoticeDetails is a notice's technical details, the four problem/v2 fields mankit/v5 notice keeps.
type NoticeDetails struct {
	Type   string        `json:"type,omitempty"`
	Reason string        `json:"reason,omitempty"`
	Detail string        `json:"detail,omitempty"`
	At     []NoticePlace `json:"at,omitempty"`
}

// NoticePlace is one place a notice's details point to, as problem/v2 place.
type NoticePlace struct {
	File     string `json:"file,omitempty"`
	Document int    `json:"document,omitempty"`
	Line     int    `json:"line,omitempty"`
	Path     string `json:"path,omitempty"`
}

// NoticeFact is one labelled line of a notice's Technical details.
type NoticeFact struct {
	Label string
	Value string
}

var noticeWords = map[string]string{"question": "Question", "success": "Success", "info": "Info", "warning": "Warning", "error": "Error"}

// Look is the meaning the notice is drawn as: its own when the kit has a look for it, else the meaning it was shown as when the kit has a look for that, else warning;
// "" for a notice with no Meaning, which keeps its tone look, as React's Notice does.
func (n Notice) Look() string {
	if n.Meaning == "" {
		return ""
	}
	if _, ok := noticeWords[n.Meaning]; ok {
		return n.Meaning
	}
	if _, ok := noticeWords[n.ShownAs]; ok {
		return n.ShownAs
	}
	return "warning"
}

// Word is the word the notice's look says before its title.
func (n Notice) Word() string { return noticeWords[n.Look()] }

// Facts are the lines of the Technical details, in the order they show; none when there is nothing technical.
func (n Notice) Facts() []NoticeFact {
	var f []NoticeFact
	add := func(label, value string) {
		if value != "" {
			f = append(f, NoticeFact{label, value})
		}
	}
	if n.Meaning != "" && n.Look() != n.Meaning {
		add("Meaning", n.Meaning)
	}
	if d := n.Details; d != nil {
		add("Type", d.Type)
		add("Reason", d.Reason)
		add("Detail", d.Detail)
		for _, p := range d.At {
			add("Where", p.text())
		}
	}
	add("Trace id", traceOf(n.Traceparent))
	return f
}

// traceparentRe is a W3C traceparent: version, trace id, parent id and flags.
var traceparentRe = regexp.MustCompile(`^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$`)

// traceOf is a traceparent's 32-character trace id, the part every step of one chain shares; "" for anything else, so none is made up.
// react/events-console.js traceOf reads it the same way.
func traceOf(tp string) string {
	if m := traceparentRe.FindStringSubmatch(strings.ToLower(strings.TrimSpace(tp))); m != nil {
		return m[1]
	}
	return ""
}

// Copy is the Technical details as the Copy button puts them on the clipboard, one "Label: value" line each.
func (n Notice) Copy() string {
	lines := make([]string, 0, 6)
	for _, f := range n.Facts() {
		lines = append(lines, f.Label+": "+f.Value)
	}
	return strings.Join(lines, "\n")
}

func (p NoticePlace) text() string {
	var parts []string
	if p.File != "" {
		parts = append(parts, p.File)
	}
	if p.Document > 0 {
		parts = append(parts, fmt.Sprintf("document %d", p.Document))
	}
	if p.Line > 0 {
		parts = append(parts, fmt.Sprintf("line %d", p.Line))
	}
	if p.Path != "" {
		parts = append(parts, p.Path)
	}
	return strings.Join(parts, " · ")
}
