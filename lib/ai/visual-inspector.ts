import sharp from 'sharp';
import { chatJson, ProviderError } from './providers/cloudflare';
import type { Finding, Report, Requirement } from '../types';
const STATUSES = ['satisfied', 'partially_satisfied', 'not_satisfied', 'uncertain'];
export async function inspectImage(image: Blob, requirements: Requirement[]): Promise<Report> {
  // Fail before the request if there is nothing to look at.
  if (!image?.size) throw new ProviderError('Visual Inspection: there is no image data to inspect.');
  let jpeg: Buffer;
  try { jpeg = await sharp(Buffer.from(await image.arrayBuffer())).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).jpeg().toBuffer(); }
  catch { throw new ProviderError('Visual Inspection: the image could not be read.'); }
  const ask = `Compare the image with each requirement. Judge only what is visible; use "uncertain" if unsure. Reply with JSON only: {"overallAssessment":string,"requirements":[{"requirementId":string,"status":${STATUSES.map(s => `"${s}"`).join('|')},"confidence":number from 0 to 1,"observation":string,"suggestion":string}],"repairInstruction":string}\nRequirements: ${JSON.stringify(requirements)}`;
  const p = await chatJson('Visual Inspection', process.env.INSPECTOR_MODEL || '@cf/meta/llama-4-scout-17b-16e-instruct',
    [{ role: 'user', content: [{ type: 'text', text: ask }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${jpeg.toString('base64')}` } }] }]);
  if (!Array.isArray(p.requirements)) throw new ProviderError('Visual Inspection: the model returned an incomplete report.');
  const findings: Finding[] = requirements.map(r => {
    // Accept the ID "1" returned as the number 1, so a real finding is not discarded.
    const f = p.requirements.find((x: any) => String(x?.requirementId) === r.id);
    return { requirementId: r.id, status: STATUSES.includes(f?.status) ? f.status : 'uncertain', confidence: Math.min(1, Math.max(0, Number(f?.confidence) || 0)), observation: String(f?.observation ?? 'Not assessed.'), suggestion: String(f?.suggestion ?? '') };
  });
  // The action is derived from the findings, not taken on the model's word.
  const recommendedAction = findings.some(f => f.status.endsWith('_satisfied')) ? 'repair' : findings.length && findings.every(f => f.status === 'satisfied') ? 'accept' : 'review';
  return { overallAssessment: String(p.overallAssessment ?? ''), requirements: findings, recommendedAction, repairInstruction: String(p.repairInstruction ?? '') };
}
