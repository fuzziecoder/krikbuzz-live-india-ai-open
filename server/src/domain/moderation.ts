const LEET_MAP: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  '$': 's',
  '!': 'i',
};

const BLOCKLIST = [
  'fuck',
  'shit',
  'bitch',
  'asshole',
  'bastard',
  'cunt',
  'dickhead',
  'killyourself',
] as const;

export function normalizeForModeration(text: string): string {
  const lowered = text.toLowerCase();
  let mapped = '';
  for (const ch of lowered) {
    mapped += LEET_MAP[ch] ?? ch;
  }
  // Collapse whitespace and punctuation so spaced/obfuscated words like "f*u*c*k" match.
  return mapped.replace(/[^a-z]/g, '');
}

export function checkLocalModeration(text: string): { abusive: boolean; reason?: string } {
  const normalized = normalizeForModeration(text);
  for (const term of BLOCKLIST) {
    if (normalized.includes(term)) {
      return { abusive: true, reason: 'Blocked abusive language' };
    }
  }
  return { abusive: false };
}
