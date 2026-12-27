// Real, paid FLUX calls only: no orchestrator, Gemma or Llama.
// One request per run: no argument = generate; a saved image path = edit it.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { generateImage, imageModel, repairImage } from '../lib/ai/image-engine';
const save = async (name: string, image: Blob) => {
  const file = `test-output/${name}-${Date.now()}.${image.type.split('/')[1]}`;
  await writeFile(file, Buffer.from(await image.arrayBuffer()), { flag: 'wx' });
  console.log(`Saved ${file} (${image.type})`);
};
try {
  console.log('Model:', imageModel());
  await mkdir('test-output', { recursive: true });
  let first: Blob;
  if (process.argv[2]) {
    first = new Blob([new Uint8Array(await readFile(process.argv[2]))]);
    await save('flux-edit', await repairImage({ previous: first, requirements: [], instruction: 'Change the background into a beautiful mountain landscape.', preserve: ['the red sports car, including its shape, colour, position and left-facing direction'] }));
    console.log('EDIT REQUEST PASSED. Compare both images: the car must be the same one.');
  } else {
    first = await generateImage({ prompt: 'A photorealistic red sports car parked beside a beautiful blue lake at sunset, facing left.', ratio: '4:3' });
    await save('flux-generate', first);
    console.log('GENERATION PASSED');
  }
} catch (e: any) { console.error('LIVE TEST FAILED:', e.detail ?? e.message); process.exitCode = 1; }
