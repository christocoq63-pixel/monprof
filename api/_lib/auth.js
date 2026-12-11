// api/_lib/auth.js — helpers partagés par les fonctions serverless.
// Le préfixe « _ » empêche Vercel d'exposer ce fichier comme une route.
//
// requireUser(req) vérifie le jeton Supabase envoyé par le navigateur
// (en-tête « Authorization: Bearer <access_token> ») auprès de Supabase Auth.
// Renvoie { user } si le jeton est valide, sinon { response } : une réponse
// d'erreur prête à être retournée par le handler.

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
  });
}

export function supabaseConfig() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anonKey =
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return { url, anonKey, serviceKey };
}

export async function requireUser(req) {
  const { url, anonKey, serviceKey } = supabaseConfig();
  const apiKey = anonKey || serviceKey;
  if (!url || !apiKey) {
    // On refuse plutôt que de laisser passer sans vérification.
    return { response: json({ error: 'Server auth not configured (Supabase URL/key missing).' }, 500) };
  }

  const auth = req.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) {
    return { response: json({ error: 'Authentication required' }, 401) };
  }

  try {
    const res = await fetch(`${url}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: apiKey },
    });
    if (!res.ok) {
      return { response: json({ error: 'Invalid or expired session' }, 401) };
    }
    const user = await res.json();
    if (!user?.id) {
      return { response: json({ error: 'Invalid or expired session' }, 401) };
    }
    return { user };
  } catch (e) {
    return { response: json({ error: 'Auth check failed' }, 502) };
  }
}
