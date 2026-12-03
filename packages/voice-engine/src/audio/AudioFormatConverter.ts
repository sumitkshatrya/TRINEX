export interface AudioMimeMetadata {
  valid: boolean;
  normalizedMime: string;
  ext: string;
  format: string;
}

const ALLOWED_AUDIO_MIME_BASES = new Map<string, { normalizedMime: string; ext: string; format: string }>([
  ['audio/webm', { normalizedMime: 'audio/webm', ext: 'webm', format: 'webm' }],
  ['audio/mp4', { normalizedMime: 'audio/mp4', ext: 'mp4', format: 'mp4' }],
  ['audio/m4a', { normalizedMime: 'audio/mp4', ext: 'm4a', format: 'mp4' }],
  ['audio/x-m4a', { normalizedMime: 'audio/mp4', ext: 'm4a', format: 'mp4' }],
  ['audio/aac', { normalizedMime: 'audio/aac', ext: 'aac', format: 'aac' }],
  ['audio/wav', { normalizedMime: 'audio/wav', ext: 'wav', format: 'wav' }],
  ['audio/x-wav', { normalizedMime: 'audio/wav', ext: 'wav', format: 'wav' }],
  ['audio/wave', { normalizedMime: 'audio/wav', ext: 'wav', format: 'wav' }],
  ['audio/mpeg', { normalizedMime: 'audio/mpeg', ext: 'mp3', format: 'mp3' }],
  ['audio/mp3', { normalizedMime: 'audio/mpeg', ext: 'mp3', format: 'mp3' }],
  ['audio/ogg', { normalizedMime: 'audio/ogg', ext: 'ogg', format: 'ogg' }]
]);

export function getSupportedAudioMimeTypes(): string[] {
  return Array.from(ALLOWED_AUDIO_MIME_BASES.keys());
}

export function normalizeAudioMimeType(rawMime?: string): AudioMimeMetadata {
  const cleaned = String(rawMime || 'audio/webm')
    .trim()
    .toLowerCase();
  const base = cleaned.split(';')[0]?.trim() || '';
  const match = ALLOWED_AUDIO_MIME_BASES.get(base);
  if (!match) {
    return { valid: false, normalizedMime: base, ext: 'webm', format: 'webm' };
  }
  return { valid: true, ...match };
}

/**
 * Validates that a binary buffer contains a non-empty RIFF/WAVE header and audio payload (>44 bytes).
 */
export function isValidWavBytes(bytes: Uint8Array): boolean {
  if (!bytes || bytes.byteLength <= 44) return false;
  // "RIFF" (0x52 0x49 0x46 0x46) and "WAVE" (0x57 0x41 0x56 0x45)
  return (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45
  );
}
