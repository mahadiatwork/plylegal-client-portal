"use client";

import { Fragment } from "react";
import { ConditionalBlock } from "@/components/questionnaire/ConditionalBlock";
import { QuestionField } from "@/components/questionnaire/QuestionField";
import { useQuestionnaireCopy } from "@/components/questionnaire/QuestionnaireCopyContext";
import { getQuestionnaireGroupHeadingIndexes } from "@/lib/questionnaires/presentation";

function getFieldDefaults(question) {
  const fields = {};
  if (question.type === "dateParts") {
    const parts = question.parts || {
      day: `${question.answerKey}_day`,
      month: `${question.answerKey}_month`,
      year: `${question.answerKey}_year`,
    };
    Object.values(parts).filter(Boolean).forEach((name) => {
      fields[name] = "";
    });
  } else if (question.answerKey) {
    fields[question.answerKey] = question.type === "checkbox"
      ? false
      : question.type === "repeater"
        ? question.metadata?.collection === "object" ? {} : []
        : "";
  }
  if (Array.isArray(question.followUps)) {
    question.followUps.forEach((followUp) => {
      Object.assign(fields, getFieldDefaults(followUp));
    });
  }
  return fields;
}

const ROW_COLUMNS = { 1: "md:grid-cols-1", 2: "md:grid-cols-2", 3: "md:grid-cols-3", 4: "md:grid-cols-4" };

/** Heading of a question row (see metadata.rowGroup); it is the first question's label. */
function RowLabel({ question }) {
  const translate = useQuestionnaireCopy("all", question.answerKey);
  return <span className="text-sm font-medium">{translate(question.label)}</span>;
}

/** Consecutive questions that share metadata.rowGroup are shown side by side under one label. */
function groupQuestionRows(questions) {
  const items = [];
  questions.forEach((question, index) => {
    const rowGroup = question.metadata?.rowGroup || null;
    const last = items[items.length - 1];
    if (rowGroup && last?.rowGroup === rowGroup) last.questions.push(question);
    else items.push({ rowGroup, questions: [question], index });
  });
  return items;
}

/**
 * Questions render in a two-column grid: every question spans both columns unless
 * metadata.width is "half", so consecutive half-width questions sit side by side
 * (matching the legacy pages' paired fields).
 */
export function QuestionRenderer({ answerLayout, contextValues, form, nested = false, optionSources, pageQuestions, questions = [], repeaterRegistry = {}, values }) {
  const allPageQuestions = pageQuestions || questions;
  const displayedQuestions = questions.filter((question) => !question.metadata?.storageOnly);
  const groupHeadings = getQuestionnaireGroupHeadingIndexes(displayedQuestions, values);
  return (
    <div className={`grid grid-cols-1 md:grid-cols-2 gap-x-6 ${nested ? "gap-y-6" : "gap-y-8"}`}>
      {groupQuestionRows(displayedQuestions).map((item) => {
        const { index } = item;
        const question = item.questions[0];
        const heading = groupHeadings.has(index) && (
          <h3 className="text-lg font-medium border-b pb-2 md:col-span-2">
            {groupHeadings.get(index)}
          </h3>
        );
        if (item.rowGroup && item.questions.length > 1) {
          return (
            <Fragment key={question.id}>
              {heading}
              <div className="space-y-2 min-w-0 md:col-span-2">
                <ConditionalBlock form={form} values={values} visibleIf={question.visibleIf}>
                  <div><RowLabel question={question} /></div>
                </ConditionalBlock>
                <div className={`grid grid-cols-1 gap-2 ${ROW_COLUMNS[item.questions.length] || "md:grid-cols-3"}`}>
                  {item.questions.map((member) => (
                    <ConditionalBlock
                      key={member.id}
                      clearWhenHidden={member.clearWhenHidden}
                      fieldDefaults={getFieldDefaults(member)}
                      form={form}
                      values={values}
                      visibleIf={member.visibleIf}
                    >
                      <div className="min-w-0 [&_label]:sr-only">
                        <QuestionField
                          answerLayout={answerLayout}
                          contextValues={contextValues}
                          form={form}
                          optionSources={optionSources}
                          pageQuestions={allPageQuestions}
                          question={member}
                          repeaterRegistry={repeaterRegistry}
                        />
                      </div>
                    </ConditionalBlock>
                  ))}
                </div>
              </div>
            </Fragment>
          );
        }
        return (
        <Fragment key={question.id}>
          {heading}
          <ConditionalBlock
            clearWhenHidden={question.clearWhenHidden}
            fieldDefaults={getFieldDefaults(question)}
            form={form}
            values={values}
            visibleIf={question.visibleIf}
          >
            <div className={question.metadata?.width === "half" ? "space-y-3 min-w-0" : "space-y-3 min-w-0 md:col-span-2"}>
              <QuestionField
                answerLayout={answerLayout}
                contextValues={contextValues}
                form={form}
                optionSources={optionSources}
                pageQuestions={allPageQuestions}
                question={question}
                repeaterRegistry={repeaterRegistry}
              />
              {question.followUps?.length > 0 && (
                <div className="mt-6">
                  <QuestionRenderer
                    answerLayout={answerLayout}
                    contextValues={contextValues}
                    form={form}
                    nested
                    optionSources={optionSources}
                    pageQuestions={allPageQuestions}
                    questions={question.followUps}
                    repeaterRegistry={repeaterRegistry}
                    values={values}
                  />
                </div>
              )}
            </div>
          </ConditionalBlock>
        </Fragment>
      
        );
      })}
    </div>
  );
}
