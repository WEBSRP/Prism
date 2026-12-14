// A single, bounded, in-memory history. Never serialize entries or use them as widget IDs.
export const capacity = 10;
export const maxTextBytes = 64 * 1024;
export const maxImageBytes = 1024 * 1024;
export const revealMs = 15000;

export function chooseFormat(types) {
  const supported = ['text/plain;charset=utf-8', 'text/plain', 'utf8_string',
    'text/uri-list', 'image/png', 'image/jpeg'];
  const offers = types.slice(0, 128);
  for (const mime of supported) {
    const match = offers.find(t => t.length < 128 && t.toLowerCase() === mime);
    if (match) return match;
  }
  return null;
}

export function confidential(text, types = []) {
  // Hints and recognizable patterns are a convenience. Only masking every copy
  // can cover arbitrary passphrases that look like normal text.
  if (types.some(t => /passwordmanagerhint|application\/x-keepass|x-kde-secret|sensitive|concealed/i.test(t))) return true;
  if (/(?:^|[^a-zA-Z0-9])(?:password|passwd|passphrase|api[-_ ]?key|access[-_ ]?token|secret|otp|one[- ]time (?:code|password)|verification code|bearer|authorization)\b/i.test(text)) return true;
  if (/^\s*(?:\d{4,8}|\d{3}[- ]\d{3})\s*$|\b(?:login|security|your|auth) code\b/i.test(text)) return true;
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-|gh[pousr]_|github_pat_|AKIA|AIza|xox[baprs]-|eyJ)[\w./+-]{6,}/.test(text)) return true;
  if (/\b[a-z][a-z0-9+.-]{0,24}:\/\/[^/\s:@]+:[^/\s@]+@/i.test(text)) return true;
  const word = text.trim();
  return !/\s/.test(word) && !/^https?:\/\//i.test(word) &&
    ((word.length >= 8 && /[a-zA-Z]/.test(word) && /\d/.test(word)) ||
     (word.length >= 8 && /[a-z]/.test(word) && /[A-Z]/.test(word) && /[^a-zA-Z]/.test(word)) ||
     word.length >= 24);
}

export function isCode(text) {
  return /[\r\n\t]|^ {2}|[{};]|=>|^\s*(?:def|class|import|function|const|let|var|SELECT|sudo|git)\s/i.test(text);
}

export class ClipboardHistory {
  items = [];
  add(item, sequence) {
    const previous = this.items.find(row => item.bytes ?
      row.mime === item.mime && row.bytes?.equal(item.bytes) : row.text === item.text);
    if (previous) {
      // Neither recopy nor a clipboard manager's ownership change moves a row.
      if (!item.locked || previous.locked) return false;
      previous.locked = true;
      return true;
    }
    if (this.items.length === capacity && sequence < this.items.at(-1).sequence) return false;
    this.items.push({...item, sequence});
    this.items.sort((a, b) => b.sequence - a.sequence);
    if (this.items.length > capacity) this.items.pop();
    return true;
  }
  protect(item) {
    if (this.items.includes(item)) item.locked = true;
  }
  protectAll() {
    for (const item of this.items) item.locked = true;
  }
  clear() {
    this.items.length = 0;
  }
}
