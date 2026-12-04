// Read-only performance probe. No registration, payment or authenticated requests.
import { performance } from 'node:perf_hooks';
const base = process.env.P2P_PREVIEW_URL;
if (!base) throw new Error('Set P2P_PREVIEW_URL to an approved preview URL.');
const url = new URL('/api/tournaments', base);
if (url.protocol !== 'https:') throw new Error('HTTPS required');
const samples = [];
for (let i = 0; i < 5; i++) {
  const start = performance.now();
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
  const body = await response.json();
  if (!response.ok || body.success !== true || !Array.isArray(body.tournaments)) throw new Error('Tournament API check failed: ' + response.status);
  samples.push(Math.round(performance.now() - start));
  await new Promise(resolve => setTimeout(resolve, 1000));
}
const sorted = [...samples].sort((a,b)=>a-b);
console.log(JSON.stringify({samplesMs:samples,medianMs:sorted[2],maxMs:sorted[4]},null,2));
