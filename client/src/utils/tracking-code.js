// Tracking code input helpers (same rules as server/src/security/tracking-code.js).
// Formats: legacy "MZ-1234", short "MZ-7K29", long "MZ-7K9D-4Q2H-X8PM".
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const BODY = /^[0123456789ABCDEFGHJKMNPQRSTVWXYZ]+$/;

// Which format new requests get in this build (placeholder only; the
// server decides and always accepts every format).
export const ACTIVE_FORMAT =
  import.meta.env?.VITE_TRACKING_CODE_FORMAT === 'short' ? 'short' : 'long';
export const TRACKING_PLACEHOLDER =
  ACTIVE_FORMAT === 'short' ? 'MZ-7K29' : 'MZ-XXXX-XXXX-XXXX';

// Compact body without the MZ prefix: digits normalized, spaces and dash
// variants dropped, upper case, look-alikes folded (O→0, I/L→1).
export function trackingBody(value) {
  let code = String(value ?? '')
    .replace(/[٠-٩]/g, (digit) => String(ARABIC_DIGITS.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String(PERSIAN_DIGITS.indexOf(digit)))
    .replace(/[\s\-‐-―−ـ_]/g, '')
    .toUpperCase();
  if (code.startsWith('MZ')) code = code.slice(2);
  return code.replace(/O/g, '0').replace(/[IL]/g, '1');
}

// What the field shows while the citizen types or pastes.
export function formatTrackingInput(value) {
  const body = trackingBody(value)
    .replace(/[^0-9A-Z]/g, '')
    .slice(0, 12);
  if (!body) return String(value ?? '').trim() ? 'MZ-' : '';
  return `MZ-${body.match(/.{1,4}/g).join('-')}`;
}

// null when the code can be sent, otherwise an Arabic message.
export function trackingCodeProblem(value) {
  const body = trackingBody(value);
  if (!body) return 'اكتب كود المتابعة اللي ظهر لك بعد إرسال الطلب.';
  if (!BODY.test(body))
    return 'الكود فيه حروف مش مستخدمة. الكود بيبدأ بـ MZ وبعده حروف إنجليزي وأرقام.';
  if (body.length !== 4 && body.length !== 12)
    return 'الكود ناقص أو زيادة. مثال: MZ-7K29 أو MZ-7K9D-4Q2H-X8PM';
  return null;
}

// Arabic text for the lookup errors the server can return.
export function trackingErrorMessage(error) {
  if (error?.code === 'TRACKING_TEMPORARILY_LIMITED' || error?.status === 429)
    return 'محاولات كتير بأكواد غير صحيحة. استنى شوية وحاول تاني.';
  if (error?.code === 'INVALID_TRACKING_CODE')
    return 'صيغة الكود مش صحيحة. راجع الكود وحاول تاني.';
  if (error?.status === 404)
    return 'مش لاقيين طلب بالكود ده. راجع الكود حرف حرف وحاول تاني.';
  return error?.message ?? 'تعذر البحث الآن. حاول مرة أخرى.';
}
