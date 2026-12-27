// An address at the edge (Authentik) carrying the page's language where the edge honours it (slice 2.5, ADR 0015).

/**
 * Authentik's flow pages (`/if/flow/…`) read `?locale=` and draw their own screens in it when Authentik ships that
 * language (French and German; Hindi and Malayalam readers get English). Any other address is left as it is: whether a
 * locale survives the outpost's start of sign-in is not verified (ADR 0015), and an address Keepsake cannot read is never
 * changed. Today, under HomersLab, only the invitation (KEEPSAKE_INVITE_URL) is a flow page; the sign-in (the outpost's
 * start) and the way to ask to join (Google's sign-in) are not, so they carry nothing.
 */
export function withEdgeLanguage(url: string, lang: string, origin: string = location.origin): string {
  let u: URL;
  try { u = new URL(url, origin); } catch { return url; }
  if (!/\/if\/flow\//.test(u.pathname) || lang === 'pseudo') return url;
  u.searchParams.set('locale', lang);
  return u.origin === new URL(origin).origin && url.startsWith('/') ? u.pathname + u.search + u.hash : u.href;
}
