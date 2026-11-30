package kit_test

import (
	"bytes"
	"encoding/json"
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

// The contracts schemas the license types copy, one per answer.
const (
	showSchema    = "mankit/v3/license-show.schema.json"
	listSchema    = "mankit/v3/license-list.schema.json"
	licenseSchema = "mankit/v3/license.schema.json"
)

// licenseTypes are the kit's license types, their React twins in react/index.d.ts, and the schema object each copies.
var licenseTypes = []struct {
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
}

// Each license type, in Go and in React, has exactly the fields of its schema object, and a field the schema requires is never left out.
func TestLicenseTypesHaveTheSchemaFields(t *testing.T) {
	dts, err := os.ReadFile("react/index.d.ts")
	if err != nil {
		t.Fatal(err)
	}
	for _, lt := range licenseTypes {
		props, required := schemaObject(t, lt.schema, lt.pointer)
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
		if want := sortedKeys(props); !slices.Equal(sorted(goFields), want) {
			t.Errorf("Go %s has %v, %s%s has %v", typ.Name(), sorted(goFields), lt.schema, lt.pointer, want)
		}
		m := regexp.MustCompile(`export interface ` + lt.ts + ` \{([^}]*)\}`).FindSubmatch(dts)
		if m == nil {
			t.Errorf("react/index.d.ts has no interface %s", lt.ts)
			continue
		}
		var tsFields []string
		for _, f := range regexp.MustCompile(`(\w+)(\??):`).FindAllStringSubmatch(string(m[1]), -1) {
			tsFields = append(tsFields, f[1])
			if optional := f[2] == "?"; optional == required[f[1]] {
				t.Errorf("React %s.%s is optional=%v, but %s requires it=%v", lt.ts, f[1], optional, lt.schema, required[f[1]])
			}
		}
		if want := sortedKeys(props); !slices.Equal(sorted(tsFields), want) {
			t.Errorf("React %s has %v, %s%s has %v", lt.ts, sorted(tsFields), lt.schema, lt.pointer, want)
		}
	}
}

// Every contracts sample of the three answers decodes into the kit's types with no field left over, and writes back an answer the schema takes, with nothing lost.
func TestLicenseTypesReadTheContractsSamples(t *testing.T) {
	dir, err := exec.Command("go", "list", "-m", "-f", "{{.Dir}}", "go.naywee.com/contracts/v2").Output()
	if err != nil {
		t.Fatalf("go list contracts: %v", err)
	}
	for _, a := range []struct {
		name, schema string
		into         func() any
	}{
		{"license-show", showSchema, func() any { return new(kit.LicenseShow) }},
		{"license-list", listSchema, func() any { return new(kit.LicenseList) }},
		{"license", licenseSchema, func() any { return new(kit.LicenseFile) }},
	} {
		sample, err := contracts.FS.ReadFile("mankit/v3/samples/" + a.name + ".json")
		if err != nil {
			t.Fatal(err)
		}
		docs := map[string][]byte{"samples/" + a.name + ".json": sample}
		good, err := filepath.Glob(filepath.Join(strings.TrimSpace(string(dir)), "testdata", "good", "mankit", "v3", a.name, "*.json"))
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
		for name, doc := range docs {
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

// Every license case of the gallery draws answers the contracts schemas take.
func TestLicenseCasesAreAnswersTheSchemasTake(t *testing.T) {
	for _, c := range preview.Cases() {
		l, ok := c.Items[0].Data.(kit.License)
		if !ok {
			continue
		}
		for schema, data := range map[string]any{showSchema: l.Show, listSchema: l.List} {
			name := strings.TrimSuffix(path.Base(schema), ".schema.json")
			sample, err := contracts.FS.ReadFile("mankit/v3/samples/" + name + ".json")
			if err != nil {
				t.Fatal(err)
			}
			var env map[string]any
			if err := json.Unmarshal(sample, &env); err != nil {
				t.Fatal(err)
			}
			env["data"] = data
			doc, err := json.Marshal(env)
			if err != nil {
				t.Fatal(err)
			}
			if err := contracts.Validate(schema, doc); err != nil {
				t.Errorf("license case %s: %s: %v", c.State, name, err)
			}
		}
	}
}

// schemaObject is the properties and required fields of the schema object at pointer in file, following $ref, allOf and items.
func schemaObject(t *testing.T, file, pointer string) (map[string]bool, map[string]bool) {
	t.Helper()
	props, required := map[string]bool{}, map[string]bool{}
	var walk func(file string, node map[string]any)
	walk = func(file string, node map[string]any) {
		if ref, ok := node["$ref"].(string); ok {
			f, p, _ := strings.Cut(ref, "#")
			if f != "" {
				file = path.Join(path.Dir(file), f)
			}
			walk(file, schemaNode(t, file, p))
		}
		for name := range anyMap(node["properties"]) {
			props[name] = true
		}
		for _, r := range anySlice(node["required"]) {
			required[r.(string)] = true
		}
		for _, sub := range anySlice(node["allOf"]) {
			walk(file, anyMap(sub))
		}
		if items, ok := node["items"].(map[string]any); ok && len(props) == 0 {
			walk(file, items)
		}
	}
	walk(file, schemaNode(t, file, pointer))
	return props, required
}

// schemaNode is the node at the JSON pointer p in the contracts schema file.
func schemaNode(t *testing.T, file, p string) map[string]any {
	t.Helper()
	b, err := contracts.FS.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	var node any
	if err := json.Unmarshal(b, &node); err != nil {
		t.Fatal(err)
	}
	for _, step := range strings.Split(strings.TrimPrefix(p, "/"), "/") {
		if i, err := strconv.Atoi(step); err == nil {
			if s := anySlice(node); i < len(s) {
				node = s[i]
				continue
			}
		}
		if step != "" {
			node = anyMap(node)[step]
		}
	}
	if node == nil {
		t.Fatalf("%s has no %s", file, p)
	}
	return anyMap(node)
}

func anyMap(v any) map[string]any { m, _ := v.(map[string]any); return m }
func anySlice(v any) []any        { s, _ := v.([]any); return s }

func sortedKeys(m map[string]bool) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	return sorted(keys)
}

func sorted(s []string) []string { s = slices.Clone(s); slices.Sort(s); return s }
