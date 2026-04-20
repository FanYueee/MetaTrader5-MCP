export type OutputLanguage = 'en' | 'zh-TW' | 'zh-CN';

export function resolveOutputLanguage(input?: string): OutputLanguage {
  const normalized = (input ?? process.env.MT5_OUTPUT_LANGUAGE ?? 'en').trim().toLowerCase();

  if (
    normalized === 'zh' ||
    normalized === 'zh-tw' ||
    normalized === 'zh-hant' ||
    normalized === 'zh-hk' ||
    normalized === 'zh-mo'
  ) {
    return 'zh-TW';
  }

  if (
    normalized === 'zh-cn' ||
    normalized === 'zh-hans' ||
    normalized === 'cn' ||
    normalized === 'sc'
  ) {
    return 'zh-CN';
  }

  return 'en';
}

export function toIntlLocale(language: OutputLanguage): string {
  switch (language) {
    case 'zh-TW':
      return 'zh-TW';
    case 'zh-CN':
      return 'zh-CN';
    case 'en':
      return 'en-US';
  }
}

export function toHtmlLang(language: OutputLanguage): string {
  switch (language) {
    case 'zh-TW':
      return 'zh-Hant';
    case 'zh-CN':
      return 'zh-Hans';
    case 'en':
      return 'en';
  }
}
