export const feedbackKinds = ['suggestion','problem'] as const;
export const feedbackMessageLimit = 1000;

export const feedbackLabels = {
  suggestion: 'Suggestion',
  problem: 'Report a problem',
} as const;

export type BetaFeedbackItem = {
  id: number;
  kind: (typeof feedbackKinds)[number];
  username: string;
  message: string;
  created_at: string;
};

export type BetaFeedbackPage = {items:BetaFeedbackItem[];next:number|null};
