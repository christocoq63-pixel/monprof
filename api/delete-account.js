// api/delete-account.js — Vercel serverless endpoint
// Supprime le compte (auth.users) de l'utilisateur connecté via l'API Admin Supabase.
//
// Sécurité : l'identité est TOUJOURS déduite du jeton de session envoyé dans
// l'en-tête Authorization. Sans jeton valide, rien n'est supprimé, et un
// utilisateur ne peut supprimer que son propre compte.
//
// Variables d'environnement (Vercel → Settings → Environment Variables) :
//   - VITE_SUPABASE_URL (ou SUPABASE_URL)
//   - VITE_SUPABASE_PUBLISHABLE_KEY / VITE_SUPABASE_ANON_KEY (vérification du jeton)
//   - SUPABASE_SERVICE_ROLE_KEY  (SECRET — serveur uniquement)

import { json, requireUser, supabaseConfig } from './_lib/auth.js';

export const config = { runtime: 'edge' };

export default async function handler(req) {
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  const { url: supabaseUrl, serviceKey } = supabaseConfig();
  if (!supabaseUrl || !serviceKey) {
    return json({ error: 'Server not configured (missing SUPABASE_SERVICE_ROLE_KEY).' }, 500);
  }

  const { user, response } = await requireUser(req);
  if (response) return response;

  // Le corps est facultatif ; s'il précise un user_id, il doit correspondre au jeton.
  let body = {};
  try { body = await req.json(); } catch { /* corps vide accepté */ }
  if (body?.user_id && body.user_id !== user.id) {
    return json({ error: 'user_id mismatch' }, 403);
  }

  try {
    const delRes = await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(user.id)}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
      },
    });
    if (!delRes.ok) {
      const txt = await delRes.text().catch(() => '');
      return json({ error: `Supabase admin delete failed: ${delRes.status} ${txt.slice(0, 300)}` }, 500);
    }
  } catch (e) {
    return json({ error: e.message }, 500);
  }

  return json({ ok: true, deleted: user.id });
}
