/** Feishu sends a plain number or a native telephone object with a national number and country code. */
export function normalizeOfferPhone(value: unknown): string | null {
  let text: string;
  if (typeof value === 'string') {
    text = value;
  } else {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 2) return null;
    const { country_code, national_number } = value as Record<string, unknown>;
    if (typeof country_code !== 'string' || !/^\+[1-9]\d{0,2}$/.test(country_code) ||
        typeof national_number !== 'string' || !/^[0-9 ()+-]+$/.test(national_number)) return null;
    text = country_code + national_number;
  }
  if (!/^[0-9 ()+-]+$/.test(text)) return null;
  const normalized = text.replace(/[ ()+-]/g, '').replace(/^0086/, '86').replace(/^86(?=1\d{10}$)/, '');
  return /^\d{8,15}$/.test(normalized) ? normalized : null;
}

export async function sha256Hex(text: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

// Python's str.strip and re \s include these control characters and exclude U+FEFF.
const pythonWhitespace = /[\p{White_Space}\u001c-\u001f]/u;
const phoneSeparators = new RegExp(pythonWhitespace.source.replace(']', '().-]'), 'gu');
const pythonTrim = new RegExp('^' + pythonWhitespace.source + '+|' + pythonWhitespace.source + '+$', 'gu');

export async function hashMobilePhone(value: string | number, country?: string): Promise<string> {
  const text = typeof value === 'string' ? value.normalize('NFKC') : Number.isInteger(value) ? String(value) : '';
  const digits = text.replace(phoneSeparators, '').replace(/^00/, '+');
  if (digits.startsWith('+')) return /^\+[1-9][0-9]{6,14}$/.test(digits) ? sha256Hex(digits) : '';
  if (!/^[0-9]{7,15}$/.test(digits)) return '';
  if (/^1[3-9][0-9]{9}$/.test(digits)) return sha256Hex('+86' + digits);
  if (/^861[3-9][0-9]{9}$/.test(digits)) return sha256Hex('+' + digits);
  const region = country?.normalize('NFKC').replace(pythonTrim, '').toUpperCase();
  const prefix = region === 'TH' ? '66' : region === 'VN' ? '84' : '';
  if (prefix) {
    if (/^0[0-9]{9}$/.test(digits)) return sha256Hex('+' + prefix + digits.slice(1));
    if (/^[356789][0-9]{8}$/.test(digits)) return sha256Hex('+' + prefix + digits);
    if (digits.length === 11 && digits.startsWith(prefix)) return sha256Hex('+' + digits);
  }
  return sha256Hex(digits);
}

export function normalizeEnterpriseEmail(value: string): string {
  const email = value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email) ? email : '';
}
