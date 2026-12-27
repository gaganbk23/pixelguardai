import { chatJson, ProviderError } from './providers/cloudflare';
import type { Finding, Plan } from '../types';
const LISTS = ['objects', 'colors', 'positions', 'actions', 'composition', 'clarificationNeeded', 'preserve', 'assumptions'] as const;
const str = { type: 'string' }, arr = { type: 'array', items: str };
const SCHEMA = { type: 'object', required: ['enhancedPrompt', 'requirements', ...LISTS], properties: {
  enhancedPrompt: str,
  requirements: { type: 'array', items: { type: 'object', required: ['id', 'description', 'importance'], properties: { id: str, description: str, importance: { type: 'string', enum: ['critical', 'normal'] } } } },
  ...Object.fromEntries(LISTS.map(k => [k, arr])),
} };
const SYSTEM = `You are a prompt intelligence agent for image generation and targeted edits. Reply with JSON only, matching this schema: ${JSON.stringify(SCHEMA)}
Keep every explicit user instruction. Requirements, objects, colors, positions, actions (including poses) and composition come only from the original prompt. Never invent user requirements: put missing or ambiguous points in clarificationNeeded, and your own creative choices in assumptions. Assumptions must never contradict the prompt.
Write one requirement for each separate thing the user asked for: exact object counts, identities, colours, positions, directions and orientations, poses and actions, background elements, composition, lighting and every exclusion. Treat a singular noun such as "a car" as exactly one. Word requirements in the user's terms, without HEX values.
enhancedPrompt is one detailed, coherent description of the finished picture that states every requirement. The image model has no negative prompt, so describe exclusions there by what the scene does contain (for "no people", a deserted scene), and still list each exclusion as its own requirement. State directions as the viewer sees them (for "facing left", the front points to the left edge of the frame). Where an exact colour matters, name it plainly and add a HEX value.
When feedback is given, enhancedPrompt is an instruction to edit the existing image: fix only the listed problems and name what to keep in preserve.`;
export async function planPrompt(prompt: string, feedback?: { findings?: Finding[]; score?: number; instructions?: string; categories?: string[]; previousPrompt?: string; requirements?: Plan['requirements'] }, signal?: AbortSignal): Promise<Plan> {
  if (!prompt.trim() || prompt.length > 2000) throw new ProviderError('Prompt Intelligence: enter a prompt of up to 2000 characters.');
  const p = await chatJson('Prompt Intelligence', process.env.PROMPT_MODEL || '@cf/google/gemma-4-26b-a4b-it',
    [{ role: 'system', content: SYSTEM }, { role: 'user', content: JSON.stringify({ originalPrompt: prompt, feedback }) }],
    { response_format: { type: 'json_schema', json_schema: { name: 'image_plan', schema: SCHEMA } }, chat_template_kwargs: { enable_thinking: false } }, 2, signal);
  const incomplete = () => new ProviderError('Prompt Intelligence: the model returned an incomplete plan.');
  if (typeof p.enhancedPrompt !== 'string' || !p.enhancedPrompt.trim() || !Array.isArray(p.requirements)) throw incomplete();
  if (!LISTS.every(k => Array.isArray(p[k]) && p[k].every((v: unknown) => typeof v === 'string'))) throw incomplete();
  if (!p.requirements.every((r: any) => typeof r?.id === 'string' && typeof r?.description === 'string') || (!feedback && !p.requirements.length)) throw incomplete();
  const requirements = p.requirements.map((r: any) => ({ id: r.id, description: r.description, importance: r.importance === 'critical' ? 'critical' as const : 'normal' as const }));
  return { ...(Object.fromEntries(LISTS.map(k => [k, p[k]])) as Record<(typeof LISTS)[number], string[]>), enhancedPrompt: p.enhancedPrompt, requirements, clarifyingQuestions: p.clarificationNeeded };
}
