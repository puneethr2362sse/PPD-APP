/**
 * Defensive RSS/HTML text & image sanitizer for VerifyAI mobile news cards.
 * Strips CDATA, raw HTML/XML tags, and decodes single/double-encoded HTML entities
 * without fabricating article content or images.
 */
export function cleanNewsText(input?: string): string {
  if (!input || typeof input !== 'string') return '';

  let text = input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')
    .replace(/<[^>]+>/g, ' ');

  // Decode up to 2 passes so double-encoded entities like &amp;lt;a&amp;gt; are stripped cleanly
  for (let pass = 0; pass < 2; pass++) {
    text = text
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&#(\d+);/g, (_m, dec) => {
        const code = Number(dec);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : '';
      })
      .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : '';
      })
      .replace(/<[^>]+>/g, ' ');
  }

  return text.replace(/\s+/g, ' ').trim();
}

export function sanitizeNewsImageUrl(url?: string): string | undefined {
  if (!url || typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!/^https?:\/\/[^\s]+$/i.test(trimmed)) return undefined;
  return trimmed;
}

export function sanitizeNewsLink(url?: string): string | undefined {
  if (!url || typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!/^https?:\/\/[^\s]+$/i.test(trimmed)) return undefined;
  return trimmed;
}
