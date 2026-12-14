import test from "node:test";
import assert from "node:assert/strict";
import { getQuestionnairePageValidationIssues } from "../answers.js";

function page(fields) {
  return {
    questions: [{
      id: "education",
      answerKey: "education_history",
      type: "repeater",
      label: "Education History",
      metadata: {
        fields,
        validation: {
          rules: [{ id: "rowsMustInclude", config: { field: "qualification", values: ["Primary", "Secondary"], message: "Add {missing} school education details before continuing." } }],
        },
      },
    }],
  };
}

const qualificationField = { id: "q", answerKey: "qualification", type: "select", label: "Qualification", options: [{ value: "Primary", label: "Primary" }, { value: "Secondary", label: "Secondary" }, { value: "Other", label: "Other" }] };
const issuesFor = (rows, fields = [qualificationField]) => getQuestionnairePageValidationIssues(page(fields), { education_history: rows })
  .filter((issue) => issue.fieldName === "education_history");

test("the list must contain a Primary and a Secondary row", () => {
  assert.equal(issuesFor([{ qualification: "Primary" }, { qualification: "Secondary" }]).length, 0);
  assert.equal(issuesFor([{ qualification: "Primary" }])[0].message, "Add Secondary school education details before continuing.");
  assert.equal(issuesFor([{ qualification: "Other" }])[0].message, "Add Primary and Secondary school education details before continuing.");
  assert.equal(issuesFor([])[0].message, "Add Primary and Secondary school education details before continuing.");
});

test("the rule is skipped when the qualification question has been removed", () => {
  const otherField = { id: "i", answerKey: "institution", type: "text", label: "Institution" };
  assert.equal(issuesFor([], [otherField]).length, 0);
});
