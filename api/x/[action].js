// Vercel function: every /api/x/* route in ONE function (the Hobby plan allows 12 functions per deployment).
// Sign in with X (login, callback, me, logout) and agent-wallet actions (fees, claim, withdraw, swap, launch).
import { handleX } from '../../lib/xauth.js';

const METHODS = { login: 'GET', callback: 'GET', me: 'GET', fees: 'GET', logout: 'POST', claim: 'POST', withdraw: 'POST', swap: 'POST', launch: 'POST' };
const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function run(request) {
  const action = new URL(request.url, 'http://localhost').pathname.replace(/\/+$/, '').split('/').pop();
  if (!Object.hasOwn(METHODS, action)) return json({ error: 'not_found' }, 404);
  if (request.method !== METHODS[action]) return json({ error: 'method' }, 405);
  return handleX(request, action);
}
export const GET = run;
export const POST = run;
