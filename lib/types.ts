export type ErrorCode = 'IMAGE_OUTPUT_MODERATED' | 'GENERATION_TIMEOUT';
export type Requirement = { id: string; description: string; importance: 'critical' | 'normal' };
export type Finding = { requirementId: string; status: 'satisfied' | 'partially_satisfied' | 'not_satisfied' | 'uncertain'; confidence: number; observation: string; suggestion?: string };
export type Report = { overallAssessment: string; requirements: Finding[]; recommendedAction: 'accept' | 'repair' | 'review'; repairInstruction: string };
export type Plan = { enhancedPrompt: string; requirements: Requirement[]; preserve: string[]; assumptions: string[]; clarifyingQuestions: string[]; objects: string[]; colors: string[]; positions: string[]; actions: string[]; composition: string[]; clarificationNeeded: string[] };
