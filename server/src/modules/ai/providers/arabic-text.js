// Arabic text normalization shared by the deterministic providers. Requests
// arrive in Modern Standard Arabic, Egyptian dialect and Franco-Arabic
// (Latin letters and digits), often with Arabic-Indic digits.

const DIGITS = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

export function normalizeArabic(text) {
  return (
    String(text ?? '')
      .replace(/[٠-٩۰-۹]/g, (digit) => DIGITS[digit])
      // Tanween al-fath carries a written alif ("طعامًا", "مكانًا"); drop both
      // so the word matches its stem ("طعام", "مكان").
      .replace(/(?:\u064Bا|ا\u064B)(?=[^\p{L}]|$)/gu, '')
      .replace(/[ً-ْٰـ]/g, '') // diacritics, tatweel
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .toLowerCase()
  );
}

// Clitics that attach to the front of Arabic words: و ف ب ل ك and the
// article ال in their common combinations.
const PREFIXES = [
  'وبال',
  'وال',
  'بال',
  'فال',
  'كال',
  'لل',
  'ال',
  'و',
  'ف',
  'ب',
  'ل',
];

// Tokens with and without their leading clitics, so a stem such as "مياه"
// matches "المياه", "والمياه" and "بمياه".
export function tokensOf(text) {
  const words = normalizeArabic(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const tokens = [];
  for (const word of words) {
    tokens.push(word);
    for (const prefix of PREFIXES)
      if (word.startsWith(prefix) && word.length - prefix.length >= 2)
        tokens.push(word.slice(prefix.length));
  }
  return { words, tokens };
}
