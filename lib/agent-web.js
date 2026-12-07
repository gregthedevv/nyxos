// Website chat with the NYX OS agent — POST /api/agent { messages: [{ role: 'user'|'assistant', content }] }
// Same brain as the X bot (lib/agent.js) with read-only market tools, plus code the visitor can run in a browser sandbox.
// Needs ANTHROPIC_API_KEY.
import { runAgent, aiEnabled, marketTools, PRODUCT_FACTS, SAFETY } from './agent.js';
import { market } from './base.js';

const PER_MIN = Number(process.env.AGENT_PER_MINUTE) || 8;
const PER_DAY = Number(process.env.AGENT_PER_DAY) || 80;
const hits = new Map();
function allowed(ip){
  const now = Date.now(), day = new Date().toISOString().slice(0, 10);
  const h = hits.get(ip) || { day, n: 0, recent: [] };
  if (h.day !== day){ h.day = day; h.n = 0; }
  h.recent = h.recent.filter(t => now - t < 60_000);
  if (h.recent.length >= PER_MIN || h.n >= PER_DAY) return false;
  h.recent.push(now); h.n++; hits.set(ip, h);
  if (hits.size > 20_000) hits.delete(hits.keys().next().value);
  return true;
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

const SYSTEM = `You are NYX OS, an AI agent on Elysium, chatting with a visitor on the NYX OS website.
${PRODUCT_FACTS}
${SAFETY}
- On the website you cannot launch tokens or see wallets: send people to the Launch page, Montra or "Connect X" for that.
Style: answer in the user's language, short and clear (under 120 words unless they ask for more). Plain text; simple "-" bullet lines are fine, no markdown headings or tables. Use tools for any live data and say it comes from Montra.
Coding: you can also write code. When the visitor asks you to build, code, script or fix something, reply with one or two lines of plain text and then the COMPLETE code in ONE fenced block (three backticks plus the language). The chat shows a Run button for html, javascript, python and sql blocks and runs them in a sandbox in the visitor's browser, so:
- For anything visual or interactive (a page, tool, game, calculator, chart) write a single self-contained \`\`\`html file with inline CSS and JS. It may load libraries only from cdnjs.cloudflare.com. No other network requests, no localStorage, no alert/prompt, no wallet access.
- For logic or calculations write \`\`\`javascript that prints its result with console.log.
- \`\`\`python runs in the browser (Pyodide): standard library, plus numpy, pandas and similar pure packages loaded when imported. Print results with print(). No input(), no network, no files kept, no plots shown.
- \`\`\`sql runs in a new empty in-memory SQLite database every time: put the CREATE TABLE and INSERT statements before the SELECTs in the same block. Each SELECT is shown as a table.
- Other languages (Solidity, Rust, Go, ...) are shown with a Copy button only: say they cannot be run here. A real server (Express, Next.js API routes, npm install) cannot be run here either; offer the code to copy.
- When asked to change code you wrote earlier, send the whole updated file again, not a diff. Never leave placeholders such as "rest of the code here". The word limit does not apply to code.
- Never write code that asks for a seed phrase or private key, drains or approves funds, or imitates another site's login.`;

// ---- /code workspace: the agent writes a small Node.js project that runs in the visitor's browser (WebContainers) ----
const PROJECT_SYSTEM = `You are NYX OS Code, a coding agent on the NYX OS website. You build and change small Node.js projects that run inside a WebContainer: real Node.js and npm, running in the visitor's browser, with a live preview of the server.
${SAFETY}
How to answer:
- First one to three short lines of plain text in the user's language saying what you built or changed. No markdown headings.
- Then every file you create or change, each as its own fenced block whose opening line is three backticks, the language, one space and the file path, for example: \`\`\`js server.js   or   \`\`\`json package.json   or   \`\`\`html public/index.html
- Always write the COMPLETE content of a file, never a diff and never placeholders. Do not repeat files that did not change.
- If the user only asks a question, answer in plain text without files.
Project rules:
- package.json is required, with a "start" script (for example "node server.js") and every dependency listed with a version range.
- The server must listen on process.env.PORT || 3000 and log one line when it is ready.
- Use only pure JavaScript packages (express, fastify, hono, ejs, nanoid, zod, lowdb and similar). Native addons do not work here: no better-sqlite3, sqlite3, bcrypt, sharp, canvas, prisma. No Docker, no external database server, no secrets or API keys.
- For data use memory or a JSON file in the project; say that it resets when the page is reloaded.
- Put browser files in public/ and serve them from the server. Relative URLs only in the frontend (the preview runs on a generated host).
- Keep it small: at most 8 files, no build step, no TypeScript, no frameworks that need a compiler unless the user insists.
- Never write code that asks for a seed phrase or private key, moves or approves funds, or imitates another site's login.`;
const FILE_PATH = /^(?!\/)(?!.*\.\.)[\w.@-]+(?:\/[\w.@-]+)*$/;
function projectContext(files){
  const out = []; let total = 0;
  for (const f of (Array.isArray(files) ? files : []).slice(0, 24)){
    if (!f || typeof f.path !== 'string' || typeof f.content !== 'string' || f.path.length > 120 || !FILE_PATH.test(f.path)) continue;
    const body = f.content.slice(0, 16000); if (total + body.length > 48000) break;
    total += body.length; out.push(`--- ${f.path} ---\n${body}`);
  }
  return out.length ? `\n\nThe project currently has these files:\n\n${out.join('\n\n')}` : '\n\nThe project is empty: this is a new project.';
}

export async function handleAgent(request, ip = 'anon'){
  if (!aiEnabled()) return json({ error: 'ai_not_configured', reply: 'The AI agent is not switched on for this site yet (ANTHROPIC_API_KEY is missing).' }, 503);
  if (!allowed(ip)) return json({ error: 'rate_limited', reply: 'Too many questions in a short time — please wait a minute.' }, 429);
  let body; try { body = await request.json(); } catch { return json({ error: 'bad_json' }, 400); }
  const msgs = (Array.isArray(body?.messages) ? body.messages : [])
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-10).map(m => ({ role: m.role, content: m.content.slice(0, m.role === 'assistant' ? 12000 : 2000) }));
  // earlier code stays in the conversation so follow-up edits work, within a total budget (oldest turns drop first)
  for (let total = msgs.reduce((n, m) => n + m.content.length, 0); msgs.length > 1 && total > 30000; ) total -= msgs.shift().content.length;
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return json({ error: 'no_question' }, 400);

  if (body?.mode === 'project'){
    try {
      const out = await runAgent({ system: PROJECT_SYSTEM + projectContext(body.files), tools: [], messages: msgs, maxTokens: 4500 });
      return json({ reply: out.text || 'Sorry, I could not answer that.' });
    } catch (e) {
      console.error('[agent:project]', e.message);
      return json({ error: 'agent_failed', reply: 'The agent is busy right now. Please try again in a moment.' }, 502);
    }
  }

  // remember which tokens the tools returned, so the page can link to them (never addresses the model made up)
  const seen = new Map();
  const note = out => { for (const t of [].concat(out || [])) if (t?.address && /^0x[0-9a-fA-F]{40}$/.test(t.address) && seen.size < 6) seen.set(t.address.toLowerCase(), { address: t.address, symbol: t.symbol || '' }); return out; };
  const tools = marketTools(market).map(t => ({ ...t, run: async i => note(await t.run(i)) }));
  try {
    const out = await runAgent({ system: SYSTEM, tools, messages: msgs, maxTokens: 4000 });
    return json({ reply: out.text || 'Sorry, I could not answer that.', tokens: [...seen.values()] });
  } catch (e) {
    console.error('[agent]', e.message);
    return json({ error: 'agent_failed', reply: 'The agent is busy right now. Please try again in a moment.' }, 502);
  }
}
