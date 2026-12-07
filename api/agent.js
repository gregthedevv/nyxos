// Vercel function: POST /api/agent → chat with the NYX OS AI agent (Claude + live Montra market data)
import { handleAgent } from '../lib/agent-web.js';
export function POST(request) {
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'anon';
  return handleAgent(request, ip);
}
