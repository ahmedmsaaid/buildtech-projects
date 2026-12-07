/** Checks on what patients and staff type. */

const arabicDigits = '٠١٢٣٤٥٦٧٨٩';

/** Reads a text field from a submitted form, trimmed and capped. */
export function text(form: FormData, name: string, maxLength = 200): string {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

/** Reads a whole number from a form, or null when it is missing or out of range. */
export function wholeNumber(form: FormData, name: string, min: number, max: number): number | null {
  const raw = text(form, name, 12);
  if (!/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return value >= min && value <= max ? value : null;
}

/**
 * Normalizes an Egyptian mobile number to 01XXXXXXXXX. Accepts Arabic
 * digits, spaces, and a +20 or 0020 prefix. Returns null for anything else.
 */
export function egyptianMobile(input: string): string | null {
  const digits = localDigits(input);
  return /^01[0125]\d{8}$/.test(digits) ? digits : null;
}

/** Western digits without spaces or punctuation, with a +20 or 0020 prefix turned into the leading 0. */
function localDigits(input: string): string {
  let digits = [...input].map((char) => (arabicDigits.includes(char) ? String(arabicDigits.indexOf(char)) : char)).join('');
  digits = digits.replace(/[\s\-()]/g, '').replace(/^(\+|00)/, '');
  return digits.startsWith('20') ? `0${digits.slice(2)}` : digits;
}

/**
 * A place's own phone, which is optional and need not be a mobile: a mobile,
 * a landline with its area code (0223456789), or a five-digit hotline (19123).
 * Returns it normalized, '' when left empty, and null for anything else.
 */
export function placePhone(input: string): string | null {
  if (input === '') return '';
  const digits = localDigits(input);
  return /^01[0125]\d{8}$/.test(digits) || /^0[2-9]\d{7,8}$/.test(digits) || /^1\d{4}$/.test(digits) ? digits : null;
}

/** A place's WhatsApp number, which is optional: a mobile, '' when left empty, and null for anything else. */
export function optionalMobile(input: string): string | null {
  return input === '' ? '' : egyptianMobile(input);
}

/** What the settings pages say when a place's numbers are refused. */
export const phoneProblem = 'رقم التليفون مش صحيح. اكتب موبايل (01xxxxxxxxx) أو أرضي بكود المحافظة أو خط ساخن.';
export const whatsappProblem = 'رقم الواتساب لازم يكون 11 رقم ويبدأ بـ 01.';

/** The number in the form WhatsApp links need: 201XXXXXXXXX. */
export function whatsappNumber(mobile: string): string {
  return `2${mobile}`;
}

export function isHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value);
}
