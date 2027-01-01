package contracttest

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"go.naywee.com/contracts/v2"
)

// The answers RulesPanel's and RuleForm's tests mock (testdata/rules-answers.json) are answers rule-kit/v1 takes (its rules rule/v2, as its answer schemas hold them), and the Questions serve's gate asks before rule test, create, edit and delete question/v2's, each held to its schema;
// its requests, the bodies RuleForm's tests check a sent body against, are rule-kit/v1's too.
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
		if !strings.HasPrefix(a.Schema, "rule-kit/v1/") && a.Schema != "question/v2/question.schema.json" {
			t.Errorf("answer %s: schema %q is neither a rule-kit/v1 one nor question/v2's", name, a.Schema)
			continue
		}
		if err := contracts.Validate(a.Schema, a.Body); err != nil {
			t.Errorf("answer %s breaks %s: %v", name, a.Schema, err)
		}
	}
	for name, r := range doc.Requests {
		if !strings.HasPrefix(r.Schema, "rule-kit/v1/") {
			t.Errorf("request %s: schema %q is no rule-kit/v1 one", name, r.Schema)
			continue
		}
		if err := contracts.Validate(r.Schema, r.Body); err != nil {
			t.Errorf("request %s breaks %s: %v", name, r.Schema, err)
		}
	}
}
