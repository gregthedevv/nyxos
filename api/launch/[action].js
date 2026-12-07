// Vercel function: /api/launch/options and /api/launch/prepare in ONE function (Hobby plan: 12 functions per deployment).
//   GET  /api/launch/options → Montra fee-per-trade tiers and anti-snipe choices for HYPE launches
//   POST /api/launch/prepare → build a Montra launch for the visitor's own browser wallet to sign
import { handleLaunchOptions, handleLaunchPrepare } from '../../lib/launch-wallet.js';

const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const action = request => new URL(request.url, 'http://localhost').pathname.replace(/\/+$/, '').split('/').pop();

export function GET(request) {
  return action(request) === 'options' ? handleLaunchOptions() : json({ error: 'not_found' }, 404);
}
export function POST(request) {
  if (action(request) !== 'prepare') return json({ error: 'not_found' }, 404);
  return handleLaunchPrepare(request, (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'anon');
}
