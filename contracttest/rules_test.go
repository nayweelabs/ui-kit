package contracttest

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"go.naywee.com/contracts/v2"
)

// The rule-kit answers RulesPanel's tests mock (testdata/rules-answers.json) are answers rule-kit/v1 takes, each held to its schema.
func TestRuleAnswersAreRuleKitAnswers(t *testing.T) {
	raw, err := os.ReadFile("../testdata/rules-answers.json")
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Answers map[string]struct {
			Schema string          `json:"schema"`
			Body   json.RawMessage `json:"body"`
		} `json:"answers"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	if len(doc.Answers) == 0 {
		t.Fatal("testdata/rules-answers.json has no answers")
	}
	for name, a := range doc.Answers {
		if !strings.HasPrefix(a.Schema, "rule-kit/v1/") {
			t.Errorf("answer %s: schema %q is not a rule-kit/v1 one", name, a.Schema)
			continue
		}
		if err := contracts.Validate(a.Schema, a.Body); err != nil {
			t.Errorf("answer %s breaks %s: %v", name, a.Schema, err)
		}
	}
}
