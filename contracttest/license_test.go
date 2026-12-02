// Package contracttest holds the kit's answer types, the license and config file ones, in Go and in React, to the contracts schemas.
// It is a module of its own so that the kit's module never requires contracts and an app's module graph stays as it is (V-12).
package contracttest

import (
	"bytes"
	"encoding/json"
	"fmt"
	"html/template"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"

	kit "github.com/ElderlyGate/ui-kit"
	"github.com/ElderlyGate/ui-kit/preview"
	"go.naywee.com/contracts/v2"
)

// The contracts schemas the license types are held to, one per answer.
const (
	showSchema    = "mankit/v3/license-show.schema.json"
	listSchema    = "mankit/v3/license-list.schema.json"
	licenseSchema = "mankit/v3/license.schema.json"
	configSchema  = "mankit/v3/config-file.schema.json"
)

// answerTypes are the kit's answer types, their React twins in react/index.d.ts, and the schema object each is held to.
var answerTypes = []struct {
	goType  any
	ts      string
	schema  string
	pointer string
}{
	{kit.LicenseShow{}, "LicenseShow", showSchema, "/$defs/data"},
	{kit.LicenseTrial{}, "LicenseTrial", showSchema, "/$defs/trial"},
	{kit.LicenseFeature{}, "LicenseFeature", showSchema, "/$defs/feature"},
	{kit.LicenseBuild{}, "LicenseBuild", showSchema, "/$defs/data/properties/build"},
	{kit.LicenseCounts{}, "LicenseCounts", showSchema, "/$defs/data/properties/counts"},
	{kit.FeatureValue{}, "FeatureValue", showSchema, "/$defs/feature/properties/needs"},
	{kit.LicenseList{}, "LicenseList", listSchema, "/$defs/data"},
	{kit.LicenseFile{}, "LicenseFile", listSchema, "/$defs/license"},
	{kit.RefusedFile{}, "RefusedFile", listSchema, "/$defs/refused"},
	{kit.Window{}, "LicenseWindow", listSchema, "/$defs/window"},
	{kit.ConfigFile{}, "ConfigFile", configSchema, "/allOf/1/properties/data"},
}

// loc is where a schema node sits: its file in contracts.FS and its JSON pointer.
type loc struct{ file, pointer string }

// Each license type, in Go and in React, has exactly the fields of its schema object, and a field the schema requires is never left out.
// Each React field's type is the schema's: its type, or the exact union of its enum, or its const.
func TestLicenseTypesMeetTheSchemas(t *testing.T) {
	dts, err := os.ReadFile("../react/index.d.ts")
	if err != nil {
		t.Fatal(err)
	}
	names := map[loc]string{}
	for _, lt := range answerTypes {
		names[canonical(t, loc{lt.schema, lt.pointer})] = lt.ts
	}
	for _, lt := range answerTypes {
		props, required := schemaObject(t, loc{lt.schema, lt.pointer})
		want := sortedKeys(props)

		typ := reflect.TypeOf(lt.goType)
		var goFields []string
		for i := range typ.NumField() {
			name, opts, _ := strings.Cut(typ.Field(i).Tag.Get("json"), ",")
			if name == "-" || name == "" {
				continue
			}
			goFields = append(goFields, name)
			if required[name] && strings.Contains(opts, "omitempty") {
				t.Errorf("Go %s.%s leaves out %s, which %s requires", typ.Name(), typ.Field(i).Name, name, lt.schema)
			}
		}
		if !slices.Equal(sorted(goFields), want) {
			t.Errorf("Go %s has %v, %s%s has %v", typ.Name(), sorted(goFields), lt.schema, lt.pointer, want)
		}

		members, err := tsInterface(string(dts), lt.ts)
		if err != nil {
			t.Errorf("react/index.d.ts: %v", err)
			continue
		}
		var tsFields []string
		for _, m := range members {
			tsFields = append(tsFields, m.name)
			if m.optional == required[m.name] {
				t.Errorf("React %s.%s is optional=%v, but %s requires it=%v", lt.ts, m.name, m.optional, lt.schema, required[m.name])
			}
			p, ok := props[m.name]
			if !ok {
				continue
			}
			if got, want := union(m.typ), union(tsType(t, p, names)); got != want {
				t.Errorf("React %s.%s is %s, %s%s says %s", lt.ts, m.name, m.typ, p.file, p.pointer, want)
			}
		}
		if !slices.Equal(sorted(tsFields), want) {
			t.Errorf("React %s has %v, %s%s has %v", lt.ts, sorted(tsFields), lt.schema, lt.pointer, want)
		}
	}
}

// Every contracts sample of the four answers decodes into the kit's types with no field left over, and writes back an answer the schema takes, with nothing lost.
func TestLicenseTypesReadTheContractsSamples(t *testing.T) {
	for _, a := range []struct {
		name, schema string
		into         func() any
	}{
		{"license-show", showSchema, func() any { return new(kit.LicenseShow) }},
		{"license-list", listSchema, func() any { return new(kit.LicenseList) }},
		{"license", licenseSchema, func() any { return new(kit.LicenseFile) }},
		{"config-file", configSchema, func() any { return new(kit.ConfigFile) }},
	} {
		for name, doc := range samples(t, a.name) {
			t.Run(a.name+"/"+name, func(t *testing.T) {
				var env map[string]json.RawMessage
				if err := json.Unmarshal(doc, &env); err != nil {
					t.Fatal(err)
				}
				read := a.into()
				dec := json.NewDecoder(bytes.NewReader(env["data"]))
				dec.DisallowUnknownFields()
				if err := dec.Decode(read); err != nil {
					t.Fatalf("the kit's type cannot read it: %v", err)
				}
				written, err := json.Marshal(read)
				if err != nil {
					t.Fatal(err)
				}
				env["data"] = written
				back, err := json.Marshal(env)
				if err != nil {
					t.Fatal(err)
				}
				if err := contracts.Validate(a.schema, back); err != nil {
					t.Fatalf("what the kit writes back breaks %s: %v", a.schema, err)
				}
				again := a.into()
				if err := json.Unmarshal(written, again); err != nil {
					t.Fatal(err)
				}
				if !reflect.DeepEqual(read, again) {
					t.Errorf("writing it back lost something:\n%+v\n%+v", read, again)
				}
			})
		}
	}
}

// samples is the contracts sample of the answer name, plus its good test answers, by file name.
func samples(t *testing.T, name string) map[string][]byte {
	t.Helper()
	cmd := exec.Command("go", "list", "-m", "-f", "{{.Dir}}", "go.naywee.com/contracts/v2")
	cmd.Env = append(os.Environ(), "GOWORK=off")
	dir, err := cmd.Output()
	if err != nil {
		t.Fatalf("go list contracts: %v", err)
	}
	sample, err := contracts.FS.ReadFile("mankit/v3/samples/" + name + ".json")
	if err != nil {
		t.Fatal(err)
	}
	docs := map[string][]byte{"samples/" + name + ".json": sample}
	good, err := filepath.Glob(filepath.Join(strings.TrimSpace(string(dir)), "testdata", "good", "mankit", "v3", name, "*.json"))
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range good {
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		docs[filepath.Base(f)] = b
	}
	return docs
}

// The top bar's badge draws every contracts license show answer: the word of its state, the warn colour only when it warns, and its sentence once and as given in the panel (ADR-L3).
// The panel takes its props as license show's own type, in Go and in React.
func TestTheBarBadgeDrawsEachLicenseShowAnswer(t *testing.T) {
	words := map[string]string{"free": "Free", "trial": "Trial", "licensed": "Licensed"}
	for name, doc := range samples(t, "license-show") {
		t.Run(name, func(t *testing.T) {
			var env struct{ Data kit.LicenseShow }
			if err := json.Unmarshal(doc, &env); err != nil {
				t.Fatal(err)
			}
			show := env.Data
			word, ok := words[show.State]
			if !ok {
				t.Fatalf("state %q has no badge word", show.State)
			}
			var b bytes.Buffer
			if err := kit.Render(&b, "ui/bar", kit.Bar{App: "Designer", License: &kit.LicenseLight{Show: show}}); err != nil {
				t.Fatal(err)
			}
			html := b.String()
			tone := ""
			if show.Warn {
				tone = ` data-tone="warn"`
			}
			badge := `<span class="ui-pill ui-license-badge"` + tone + `>` + word + `</span>`
			if n := strings.Count(html, badge); n != 2 {
				t.Errorf("the bar draws %s %d times, want the badge and the panel's:\n%s", badge, n, html)
			}
			var esc bytes.Buffer
			template.HTMLEscape(&esc, []byte(show.Sentence))
			if show.Sentence != "" && strings.Count(html, `<p class="ui-license-sentence">`+esc.String()+`</p>`) != 1 {
				t.Errorf("the panel lacks the sentence %q as given:\n%s", show.Sentence, html)
			}
		})
	}
	dts, err := os.ReadFile("../react/index.d.ts")
	if err != nil {
		t.Fatal(err)
	}
	members, err := tsInterface(string(dts), "LicensePanelProps")
	if err != nil {
		t.Fatalf("react/index.d.ts: %v", err)
	}
	for _, m := range members {
		if m.name == "show" && (m.typ != "LicenseShow" || m.optional) {
			t.Errorf("React LicensePanelProps.show is %s (optional=%v), want LicenseShow", m.typ, m.optional)
		}
	}
	if f, _ := reflect.TypeFor[kit.LicenseLight]().FieldByName("Show"); f.Type != reflect.TypeFor[kit.LicenseShow]() {
		t.Error("Go LicenseLight.Show is not LicenseShow")
	}
}

// Every license case of the gallery draws answers the contracts schemas take, and its license show's active license is its license list's active row.
// A features-only case's rows are features the schema takes.
func TestLicenseCasesAreAnswersTheSchemasTake(t *testing.T) {
	for _, c := range preview.Cases() {
		if bar, ok := c.Items[0].Data.(kit.Bar); ok && bar.License != nil {
			validate(t, c.Part+"--"+c.State, showSchema, bar.License.Show, nil)
		}
		if c.Part != "license" {
			continue
		}
		switch d := c.Items[0].Data.(type) {
		case kit.LicenseLight:
			validate(t, c.State, showSchema, d.Show, nil)
		case kit.License:
			validate(t, c.State, showSchema, d.Show, nil)
			validate(t, c.State, listSchema, d.List, nil)
			var active []kit.LicenseFile
			for _, l := range d.List.Licenses {
				if l.Active {
					active = append(active, l)
				}
			}
			switch {
			case len(active) > 1:
				t.Errorf("license case %s: list has %d active licenses", c.State, len(active))
			case d.Show.License == nil && len(active) == 1:
				t.Errorf("license case %s: list's active license %s is not show's license", c.State, active[0].ID)
			case d.Show.License != nil && len(active) == 0:
				t.Errorf("license case %s: show's license %s is not list's active row", c.State, d.Show.License.ID)
			case d.Show.License != nil && !reflect.DeepEqual(*d.Show.License, active[0]):
				t.Errorf("license case %s: show's license differs from list's active row:\n%+v\n%+v", c.State, *d.Show.License, active[0])
			}
		case kit.LicenseFeatures:
			// The rows go into the sample's license show, so the schema's feature def judges them.
			validate(t, c.State, showSchema, nil, map[string]any{"features": d.Features, "counts": d.Counts})
		default:
			t.Errorf("license case %s draws %T, which this test does not know", c.State, d)
		}
	}
}

// validate checks the sample answer of schema with its data replaced by data, or with the fields in set replaced.
func validate(t *testing.T, state, schema string, data any, set map[string]any) {
	t.Helper()
	name := strings.TrimSuffix(path.Base(schema), ".schema.json")
	sample, err := contracts.FS.ReadFile("mankit/v3/samples/" + name + ".json")
	if err != nil {
		t.Fatal(err)
	}
	var env map[string]any
	if err := json.Unmarshal(sample, &env); err != nil {
		t.Fatal(err)
	}
	if data != nil {
		env["data"] = data
	}
	for k, v := range set {
		env["data"].(map[string]any)[k] = v
	}
	doc, err := json.Marshal(env)
	if err != nil {
		t.Fatal(err)
	}
	if err := contracts.Validate(schema, doc); err != nil {
		t.Errorf("case %s: %s: %v", state, name, err)
	}
}

// member is one field of a TypeScript interface.
type member struct {
	name, typ string
	optional  bool
}

var memberRE = regexp.MustCompile(`^(\w+)(\?)?\s*:\s*([^:{}]+)$`)

// tsInterface is the fields written in the interface name in dts, not those of an interface it extends. An inline object type, or a field it cannot read, is an error, so no field escapes the check.
func tsInterface(dts, name string) ([]member, error) {
	start := regexp.MustCompile(`export interface ` + name + `(\s+extends [^{]*)?\s*\{`).FindStringIndex(dts)
	if start == nil {
		return nil, fmt.Errorf("no interface %s", name)
	}
	body, _, ok := strings.Cut(dts[start[1]:], "}")
	if !ok {
		return nil, fmt.Errorf("interface %s has no end", name)
	}
	if strings.Contains(body, "{") {
		return nil, fmt.Errorf("interface %s holds an inline object type; name it as an interface of its own", name)
	}
	var members []member
	seen := map[string]bool{}
	for _, part := range strings.Split(body, ";") {
		part = strings.Join(strings.Fields(part), " ")
		if part == "" {
			continue
		}
		m := memberRE.FindStringSubmatch(part)
		if m == nil {
			return nil, fmt.Errorf("interface %s: cannot read %q", name, part)
		}
		if seen[m[1]] {
			return nil, fmt.Errorf("interface %s has %s twice", name, m[1])
		}
		seen[m[1]] = true
		members = append(members, member{name: m[1], optional: m[2] == "?", typ: strings.TrimSpace(m[3])})
	}
	return members, nil
}

// union is a TypeScript type with the members of its union sorted, so the order of an enum does not count.
func union(typ string) string {
	parts := strings.Split(typ, "|")
	for i := range parts {
		parts[i] = strings.Join(strings.Fields(parts[i]), "")
	}
	slices.Sort(parts)
	return strings.Join(parts, " | ")
}

// tsType is the TypeScript type the schema node at l says, with an object the license types hold named by its interface.
func tsType(t *testing.T, l loc, names map[loc]string) string {
	t.Helper()
	node := schemaNode(t, l)
	if c, ok := node["const"]; ok {
		return literal(t, c)
	}
	if e, ok := node["enum"]; ok {
		var parts []string
		for _, v := range anySlice(e) {
			parts = append(parts, literal(t, v))
		}
		return strings.Join(parts, " | ")
	}
	if name, ok := names[l]; ok {
		return name
	}
	if ref, ok := node["$ref"].(string); ok {
		return tsType(t, follow(l, ref), names)
	}
	if all := anySlice(node["allOf"]); len(all) > 0 && node["type"] == nil {
		return tsType(t, loc{l.file, l.pointer + "/allOf/0"}, names)
	}
	switch node["type"] {
	case "string":
		return "string"
	case "integer", "number":
		return "number"
	case "boolean":
		return "boolean"
	case "array":
		return tsType(t, loc{l.file, l.pointer + "/items"}, names) + "[]"
	case "object":
		if _, ok := node["additionalProperties"].(map[string]any); ok {
			return "Record<string, " + tsType(t, loc{l.file, l.pointer + "/additionalProperties"}, names) + ">"
		}
	}
	t.Errorf("%s%s: no TypeScript type for it; name its object in answerTypes", l.file, l.pointer)
	return "?"
}

func literal(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// follow is where ref, written in the file of l, points.
func follow(l loc, ref string) loc {
	f, p, _ := strings.Cut(ref, "#")
	if f == "" {
		return loc{l.file, p}
	}
	return loc{path.Join(path.Dir(l.file), f), p}
}

// canonical is where the object at l is written: past every $ref, a leading allOf and an array's items.
func canonical(t *testing.T, l loc) loc {
	t.Helper()
	node := schemaNode(t, l)
	switch {
	case node["$ref"] != nil:
		return canonical(t, follow(l, node["$ref"].(string)))
	case node["properties"] == nil && len(anySlice(node["allOf"])) > 0:
		return canonical(t, loc{l.file, l.pointer + "/allOf/0"})
	case node["type"] == "array":
		return canonical(t, loc{l.file, l.pointer + "/items"})
	}
	return l
}

// schemaObject is where each property of the schema object at l sits, and which are required, following $ref, allOf and an array's items; the first place a property is named wins.
func schemaObject(t *testing.T, l loc) (map[string]loc, map[string]bool) {
	t.Helper()
	props, required := map[string]loc{}, map[string]bool{}
	var walk func(l loc)
	walk = func(l loc) {
		node := schemaNode(t, l)
		if ref, ok := node["$ref"].(string); ok {
			walk(follow(l, ref))
		}
		for name := range anyMap(node["properties"]) {
			if _, ok := props[name]; !ok {
				props[name] = loc{l.file, l.pointer + "/properties/" + name}
			}
		}
		for _, r := range anySlice(node["required"]) {
			required[r.(string)] = true
		}
		for i := range anySlice(node["allOf"]) {
			walk(loc{l.file, l.pointer + "/allOf/" + strconv.Itoa(i)})
		}
		if node["type"] == "array" {
			walk(loc{l.file, l.pointer + "/items"})
		}
	}
	walk(l)
	return props, required
}

// schemaNode is the node at l.
func schemaNode(t *testing.T, l loc) map[string]any {
	t.Helper()
	b, err := contracts.FS.ReadFile(l.file)
	if err != nil {
		t.Fatal(err)
	}
	var node any
	if err := json.Unmarshal(b, &node); err != nil {
		t.Fatal(err)
	}
	for _, step := range strings.Split(strings.TrimPrefix(l.pointer, "/"), "/") {
		if step == "" {
			continue
		}
		if i, err := strconv.Atoi(step); err == nil {
			if s, ok := node.([]any); ok && i < len(s) {
				node = s[i]
				continue
			}
		}
		node = anyMap(node)[step]
	}
	if node == nil {
		t.Fatalf("%s has no %s", l.file, l.pointer)
	}
	return anyMap(node)
}

func anyMap(v any) map[string]any { m, _ := v.(map[string]any); return m }
func anySlice(v any) []any        { s, _ := v.([]any); return s }

func sortedKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	return sorted(keys)
}

func sorted(s []string) []string { s = slices.Clone(s); slices.Sort(s); return s }

// Every config file case that shows a file draws an answer GET /api/config may give.
func TestConfigCasesAreAnswersTheSchemaTakes(t *testing.T) {
	for _, c := range preview.Cases() {
		if d, ok := c.Items[0].Data.(kit.ConfigEditor); ok && d.File != nil {
			validate(t, c.State, configSchema, d.File, nil)
		}
	}
}

// What the Config file section sends and every answer its tests give it are what the contracts allow: put against config-file-put,
// a Question against question/v1, a ConfigFile against config-file, and a refusal against envelope/v2, whose errors are problem/v1, or envelope/v1 for a case on it.
func TestConfigAnswersMeetTheSchemas(t *testing.T) {
	raw, err := os.ReadFile("../testdata/config-answers.json")
	if err != nil {
		t.Fatal(err)
	}
	var door struct {
		Put   json.RawMessage `json:"put"`
		Cases []struct {
			Name     string          `json:"name"`
			Envelope string          `json:"envelope"`
			Body     json.RawMessage `json:"body"`
		} `json:"cases"`
	}
	if err := json.Unmarshal(raw, &door); err != nil {
		t.Fatal(err)
	}
	if err := contracts.Validate("mankit/v3/config-file-put.schema.json", door.Put); err != nil {
		t.Errorf("put: %v", err)
	}
	for _, c := range door.Cases {
		if c.Body == nil {
			continue
		}
		var body struct {
			Kind   string            `json:"kind"`
			Errors []json.RawMessage `json:"errors"`
		}
		if err := json.Unmarshal(c.Body, &body); err != nil {
			t.Fatalf("%s: %v", c.Name, err)
		}
		switch body.Kind {
		case "Question":
			if err := contracts.Validate("question/v1/question.schema.json", c.Body); err != nil {
				t.Errorf("%s: %v", c.Name, err)
			}
		case "ConfigFile":
			if err := contracts.Validate(configSchema, c.Body); err != nil {
				t.Errorf("%s: %v", c.Name, err)
			}
		default:
			if len(body.Errors) == 0 {
				t.Errorf("%s: a %s answer with no problem", c.Name, body.Kind)
			}
			if err := contracts.Validate(envelopeSchema(c.Envelope), c.Body); err != nil {
				t.Errorf("%s: %v", c.Name, err)
			}
		}
	}
}

// envelopeSchema is the envelope a case's answer is on: v2, or v1 for an app still on it, whose errors are error/v1 with their word as code.
func envelopeSchema(v string) string {
	if v == "v1" {
		return "envelope/v1/envelope.schema.json"
	}
	return "envelope/v2/envelope.schema.json"
}

// Every GET /api/commands answer the kit's tests give it meets mankit/v3 commands, a failure meets envelope/v2, and each refusal a click gets is problem/v1 refused cli_only on envelope/v2,
// or error/v1 with code cli_only on envelope/v1 for an app still on it.
func TestCommandsAnswersMeetTheSchemas(t *testing.T) {
	raw, err := os.ReadFile("../testdata/commands-answers.json")
	if err != nil {
		t.Fatal(err)
	}
	type answer struct {
		Status int             `json:"status"`
		Body   json.RawMessage `json:"body"`
	}
	var doc struct {
		Cases []struct {
			Name string `json:"name"`
			answer
		} `json:"cases"`
		Refused []struct {
			Name     string `json:"name"`
			Command  string `json:"command"`
			Envelope string `json:"envelope"`
			answer
			Want struct {
				Problem string `json:"problem"`
			} `json:"want"`
		} `json:"refused"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	for _, c := range doc.Cases {
		switch {
		case c.Body == nil:
		case c.Status == 200:
			if err := contracts.Validate("mankit/v3/commands.schema.json", c.Body); err != nil {
				t.Errorf("%s: %v", c.Name, err)
			}
		default:
			if err := contracts.Validate("envelope/v2/envelope.schema.json", c.Body); err != nil {
				t.Errorf("%s: %v", c.Name, err)
			}
		}
	}
	if len(doc.Refused) == 0 {
		t.Fatal("no refusal to check")
	}
	for _, r := range doc.Refused {
		var body struct {
			Errors []struct {
				Type    string `json:"type"`
				Reason  string `json:"reason"`
				Code    string `json:"code"`
				Detail  string `json:"detail"`
				Message string `json:"message"`
			} `json:"errors"`
		}
		if err := json.Unmarshal(r.Body, &body); err != nil {
			t.Fatalf("%s: %v", r.Name, err)
		}
		if err := contracts.Validate(envelopeSchema(r.Envelope), r.Body); err != nil {
			t.Errorf("%s: %v", r.Name, err)
		}
		if r.Status != 403 || len(body.Errors) != 1 {
			t.Fatalf("%s: want 403 with one problem, got %d %+v", r.Name, r.Status, body.Errors)
		}
		p := body.Errors[0]
		// An app on envelope v1 names the word as code (error/v1); on v2 it is problem/v1's refused cli_only.
		word, said := p.Reason, p.Detail
		if r.Envelope == "v1" {
			word, said = p.Code, p.Message
		} else if p.Type != "refused" {
			t.Errorf("%s: type %q, want refused", r.Name, p.Type)
		}
		if word != "cli_only" || !strings.Contains(said, r.Command) || said != r.Want.Problem {
			t.Errorf("%s: want cli_only naming %s and saying what the kit shows, got %+v", r.Name, r.Command, p)
		}
	}
}
