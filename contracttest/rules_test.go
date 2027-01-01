package contracttest

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"go.naywee.com/contracts/v2"
)

// The answers RulesPanel's and RuleForm's tests mock (testdata/rules-answers.json) are answers rule-kit gives: RuleList, RuleShow and RuleSaved in rule-kit/v2, carrying rule/v2, the others in rule-kit/v1, and the Questions serve's gate asks before rule test, create, edit and delete question/v2's, each held to its schema;
// its requests, the bodies RuleForm's tests check a sent body against, are rule-kit/v2's rule save, as the text they carry is a rule/v2.
func TestRuleAnswersAreRuleKitAnswers(t *testing.T) {
	raw, err := os.ReadFile("../testdata/rules-answers.json")
	if err != nil {
		t.Fatal(err)
	}
	type sample struct {
		Schema string          `json:"schema"`
		Body   json.RawMessage `json:"body"`
	}
	var doc struct {
		Answers  map[string]sample `json:"answers"`
		Requests map[string]sample `json:"requests"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	if len(doc.Answers) == 0 {
		t.Fatal("testdata/rules-answers.json has no answers")
	}
	for name, a := range doc.Answers {
		if !ruleKitAnswer(a.Schema) && a.Schema != "question/v2/question.schema.json" {
			t.Errorf("answer %s: schema %q is neither a rule-kit one (v2 for a rule list, show or saved, else v1) nor question/v2's", name, a.Schema)
			continue
		}
		if err := contracts.Validate(a.Schema, a.Body); err != nil {
			t.Errorf("answer %s breaks %s: %v", name, a.Schema, err)
		}
	}
	for name, r := range doc.Requests {
		if r.Schema != "rule-kit/v2/rule-save.schema.json" {
			t.Errorf("request %s: schema %q is not rule-kit/v2's rule save", name, r.Schema)
			continue
		}
		if err := contracts.Validate(r.Schema, r.Body); err != nil {
			t.Errorf("request %s breaks %s: %v", name, r.Schema, err)
		}
	}
}

// ruleKitAnswer is whether schema is one rule-kit answers in: rule-kit/v2 for the answers that carry a rule (RuleList, RuleShow, RuleSaved), rule-kit/v1 for every other.
func ruleKitAnswer(schema string) bool {
	switch schema {
	case "rule-kit/v2/rule-list.schema.json", "rule-kit/v2/rule-show.schema.json", "rule-kit/v2/rule-saved.schema.json":
		return true
	case "rule-kit/v1/rule-list.schema.json", "rule-kit/v1/rule-show.schema.json", "rule-kit/v1/rule-saved.schema.json":
		return false
	}
	return strings.HasPrefix(schema, "rule-kit/v1/")
}
