/** QuestionSet → the box's questions.json.
 *
 *  Rendering goes through the same `renderQuestion` the converter is given, so
 *  classification and the prompt cannot disagree about which row is an MCQ.
 */
import type { Framing, QuestionSet } from "../types.js";
import { isMcqItem, renderQuestion, type Renderable, type TemplateId } from "./render-p2.js";

export interface BoxQuestion {
  id: string;
  /** Render for `framings[0]`. Prefer `questionByFraming[framing]` at run time. */
  question: string;
  /** One render per framing. Free-text matched and native differ by line 6. */
  questionByFraming: Record<Framing, string>;
  framings: Framing[];
  kind: "mcq" | "free-text";
  choiceCount?: number;
}

export function questionForFraming(q: Pick<BoxQuestion, "question" | "questionByFraming">, framing: Framing): string {
  return q.questionByFraming[framing] ?? q.question;
}

export function toBoxQuestions(
  set: QuestionSet,
  opts: {
    framings?: Framing[];
    template?: TemplateId;
    render?: (item: Renderable, framing: Framing) => string;
  } = {},
): BoxQuestion[] {
  const framings = opts.framings ?? ["matched"];
  const render =
    opts.render ??
    ((item: Renderable, framing: Framing) =>
      renderQuestion(item, { template: opts.template ?? "T1", framing }));

  const items: Renderable[] = [...set.anchors, ...set.jobTasks];
  return items.map((item) => {
    const mcq = isMcqItem(item);
    const questionByFraming = {} as Record<Framing, string>;
    for (const framing of framings) {
      questionByFraming[framing] = render(item, framing);
    }
    const first = framings[0] ?? "matched";
    return {
      id: item.id,
      question: questionByFraming[first] ?? render(item, first),
      questionByFraming,
      framings,
      kind: mcq ? "mcq" : "free-text",
      ...(mcq ? { choiceCount: item.choices.length } : {}),
    };
  });
}
