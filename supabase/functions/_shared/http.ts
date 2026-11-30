// Cabeceras CORS y respuestas JSON comunes de las Edge Functions.
// El juego llama desde GitHub Pages y desde localhost (sin cookies: el token va
// en Authorization), así que se permite cualquier origen.
export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

/** Extrae el token del usuario de "Authorization: Bearer <jwt>". */
export function bearer(req: Request): string {
  return (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
}
