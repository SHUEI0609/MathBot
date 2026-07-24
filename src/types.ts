export type IntegralProblem = {
  id: string;
  kind: CalculusProblemKind;
  title: string;
  problem: string;
  problemLatex: string;
  hint: string;
  solution?: string;
  solutionSteps?: SolutionStep[];
  answer: string;
  answerLatex?: string;
  grading?: ProblemGrading;
  difficulty: 1 | 2 | 3 | 4 | 5;
  createdAt: string;
};

export type ProblemGrading = {
  mode: "expression" | "antiderivative" | "value";
  variable: string;
  referenceExpression: string;
  integrandExpression: string;
};

export type CalculusProblemKind = "derivative" | "integral";

export type SolutionStep = {
  explanation: string;
  latex: string;
};

export type DiscordInteraction = {
  id: string;
  application_id: string;
  guild_id?: string;
  token: string;
  type: number;
  data?: {
    name?: string;
    custom_id?: string;
    components?: Array<{
      components?: Array<{ custom_id?: string; value?: string }>;
    }>;
  };
  member?: { user?: { id?: string } };
  user?: { id?: string };
};
