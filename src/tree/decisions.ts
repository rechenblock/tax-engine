import type { Answer, Branch, Example, Outcome, Question, Text, View } from './types.js';

/** One end of the tree: an outcome with everything that leads to it. */
export interface Decision extends Example, Outcome {
  branch: Branch;
  /** Questions and answers from the branch down to here. */
  path: { ask: Text; answer: Text }[];
  /** Where the law can be read in several ways: this reading. */
  view?: View;
}

/** All ends of a tree, from top to bottom. */
export function decisionsOf(tree: readonly Branch[]): Decision[] {
  const below = (branch: Branch, questions: readonly Question[], path: Decision['path']): Decision[] =>
    questions.flatMap(({ ask, answers }) => answers.flatMap((answer) => ends(branch, answer, [...path, { ask, answer: answer.if }])));
  const ends = (branch: Branch, answer: Answer, path: Decision['path']): Decision[] => {
    if ('questions' in answer) return below(branch, answer.questions, path);
    if (!('views' in answer)) return [{ ...answer, branch, path }];
    const { views, ...example } = answer;
    return views.map((view) => ({ ...example, id: view.id, taxable: view.taxable, settings: { ...example.settings, ...view.settings }, branch, path, view }));
  };
  return tree.flatMap((branch) => below(branch, branch.questions, []));
}
