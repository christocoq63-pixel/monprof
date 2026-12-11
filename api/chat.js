// api/chat.js — Vercel serverless proxy to the Anthropic API
// Handles both non-streaming and streaming (SSE) requests, and forwards
// prompt-caching content blocks (cache_control) as-is.
//
// Sécurité : seuls les utilisateurs connectés (jeton Supabase valide) peuvent
// appeler ce proxy ; le modèle est limité à une liste blanche et max_tokens
// est plafonné, pour éviter qu'un tiers consomme les crédits Anthropic.
//
// Env vars required: ANTHROPIC_API_KEY, VITE_SUPABASE_URL,
// VITE_SUPABASE_PUBLISHABLE_KEY (ou VITE_SUPABASE_ANON_KEY)

import { json, requireUser } from './_lib/auth.js';

export const config = { runtime: 'edge' };

// Modèles que l'appli a le droit d'utiliser (doit couvrir ceux de src/App.jsx).
const ALLOWED_MODELS = new Set([
  'claude-haiku-4-5',
  'claude-3-5-haiku-latest',
  'claude-sonnet-4-20250514',
]);
const DEFAULT_MODEL = 'claude-haiku-4-5';
const MAX_TOKENS_CAP = 2000;
const MAX_BODY_CHARS = 200_000; // garde-fou contre les requêtes démesurées

export default async function handler(req) {
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return json({ error: 'ANTHROPIC_API_KEY not configured' }, 500);
  }

  const { response } = await requireUser(req);
  if (response) return response;

  let raw;
  try { raw = await req.text(); } catch {
    return json({ error: 'Invalid body' }, 400);
  }
  if (raw.length > MAX_BODY_CHARS) {
    return json({ error: 'Request too large' }, 413);
  }
  let body;
  try { body = JSON.parse(raw); } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const { model, max_tokens = 1000, system, messages, stream = false } = body;

  if (model && !ALLOWED_MODELS.has(model)) {
    return json({ error: { type: 'invalid_request_error', message: `Model not allowed: ${model}` } }, 400);
  }
  if (!Array.isArray(messages) || messages.length === 0) {
    return json({ error: { type: 'invalid_request_error', message: 'messages is required' } }, 400);
  }

  const payload = {
    model: model || DEFAULT_MODEL,
    max_tokens: Math.min(Math.max(1, Number(max_tokens) || 1000), MAX_TOKENS_CAP),
    messages,
    ...(system ? { system } : {}),
    ...(stream ? { stream: true } : {}),
  };

  try {
    const upstream = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(payload),
    });

    // Streaming: forward the SSE stream as-is
    if (stream) {
      return new Response(upstream.body, {
        status: upstream.status,
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          'Connection': 'keep-alive',
        },
      });
    }

    // Non-streaming: forward JSON response
    const data = await upstream.text();
    return new Response(data, {
      status: upstream.status,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return json({ error: { message: e.message } }, 500);
  }
}
