import { describe, expect, it } from 'vitest';
import { en } from '@/i18n/en';
import { ar } from '@/i18n/ar';
import { createTranslator } from '@/i18n/translate';
import { DIRECTION, LOCALES, isLocale, toLocale } from '@/i18n/locale';
import { msg, render } from '@/i18n/message';
import { renderReminder } from '@/server/agent/decision';
import { formatMinor } from '@/server/domain/money';

const PLACEHOLDER = /\{(\w+)\}/g;

function placeholders(message: string): Set<string> {
  return new Set([...message.matchAll(PLACEHOLDER)].map((match) => match[1]!));
}

/** Plural stems: an Arabic category key has no English counterpart by design. */
function stem(key: string): string {
  return key.replace(/\.(zero|one|two|few|many|other)$/, '');
}

describe('dictionary parity', () => {
  it('covers every English key in Arabic', () => {
    const missing = Object.keys(en).filter((key) => !(key in ar));
    expect(missing).toEqual([]);
  });

  it('adds no Arabic key that is not an English key or a plural category of one', () => {
    const stems = new Set(Object.keys(en).map(stem));
    const extra = Object.keys(ar).filter((key) => !(key in en) && !stems.has(stem(key)));
    expect(extra).toEqual([]);
  });

  it('uses the same placeholders in both languages', () => {
    const mismatched: string[] = [];
    for (const [key, english] of Object.entries(en)) {
      const arabic = ar[key]!;
      const expected = placeholders(english);
      const actual = placeholders(arabic);
      // {count} is supplied by the plural helper, so a form that spells the
      // number out ("صنف واحد") legitimately omits it.
      const optional = key.match(/\.(zero|one|two|few|many|other)$/) ? 'count' : null;

      for (const name of expected) {
        if (!actual.has(name) && name !== optional) mismatched.push(`${key}: missing {${name}}`);
      }
      for (const name of actual) {
        if (!expected.has(name)) mismatched.push(`${key}: unexpected {${name}}`);
      }
    }
    expect(mismatched).toEqual([]);
  });

  it('leaves no Arabic value empty or still in English', () => {
    // A message that is nothing but placeholders and separators — "{count} ·
    // {filter}" — has no words to translate and is identical by design. Only
    // a value carrying actual Latin prose is a missed translation.
    const hasWords = (value: string) => /[A-Za-z]{2}/.test(value.replace(/\{\w+\}/g, ''));

    const suspicious = Object.entries(en)
      .filter(([key, english]) => {
        const arabic = ar[key]!;
        if (arabic.trim().length === 0) return true;
        if (key === 'common.appName') return false; // A brand name, kept as-is.
        return arabic === english && hasWords(english);
      })
      .map(([key]) => key);
    expect(suspicious).toEqual([]);
  });

  it('contains no tatweel, which breaks letter joining when used decoratively', () => {
    const offenders = Object.entries(ar)
      .filter(([, value]) => value.includes('ـ'))
      .map(([key]) => key);
    expect(offenders).toEqual([]);
  });
});

describe('locale validation', () => {
  it('accepts only supported locales and falls back otherwise', () => {
    expect(LOCALES).toEqual(['en', 'ar']);
    expect(isLocale('ar')).toBe(true);
    expect(isLocale('ar-SA')).toBe(false);
    // A hand-edited cookie must not be able to select anything.
    expect(toLocale('../../etc/passwd')).toBe('en');
    expect(toLocale(undefined)).toBe('en');
    expect(toLocale('ar')).toBe('ar');
  });

  it('maps each locale to a direction', () => {
    expect(DIRECTION.en).toBe('ltr');
    expect(DIRECTION.ar).toBe('rtl');
  });
});

describe('interpolation', () => {
  const t = createTranslator('en');

  it('substitutes named parameters', () => {
    expect(t('guest.rewards.forGuest', { name: 'Mary' })).toBe('For Mary');
  });

  it('leaves an unsupplied placeholder visible rather than printing undefined', () => {
    expect(t('guest.rewards.forGuest')).toBe('For {name}');
  });

  it('does not re-scan a substituted value for further placeholders', () => {
    // A guest-controlled name must never be able to inject another lookup.
    expect(t('guest.rewards.forGuest', { name: '{name}' })).toBe('For {name}');
  });
});

describe('Arabic plurals', () => {
  const t = createTranslator('ar');

  it('selects all six CLDR categories', () => {
    expect(t.plural('guest.cart.count', 0)).toBe('لا توجد أصناف');
    expect(t.plural('guest.cart.count', 1)).toBe('صنف واحد');
    expect(t.plural('guest.cart.count', 2)).toBe('صنفان');
    expect(t.plural('guest.cart.count', 3)).toBe('3 أصناف');
    expect(t.plural('guest.cart.count', 11)).toBe('11 صنفًا');
    expect(t.plural('guest.cart.count', 100)).toBe('100 صنف');
  });

  it('falls back to .other for a category the dictionary does not define', () => {
    // No .two for this key in either language; it must not render a raw key.
    const rendered = t.plural('assistant.fixture.match', 2, { items: 'أ وب' });
    expect(rendered).not.toContain('assistant.fixture');
    expect(rendered).toContain('أ وب');
  });

  it('still reads correctly in English, which uses two of the six', () => {
    const english = createTranslator('en');
    expect(english.plural('guest.cart.count', 1)).toBe('1 item');
    expect(english.plural('guest.cart.count', 3)).toBe('3 items');
  });
});

describe('deferred messages', () => {
  it('renders a key with parameters at display time', () => {
    const t = createTranslator('ar');
    expect(render(t, msg('staff.activity.FEEDBACK', { rating: 4 }))).toContain('4');
  });

  it('passes a person’s own text through untranslated', () => {
    const t = createTranslator('ar');
    expect(render(t, 'The pasta was cold')).toBe('The pasta was cold');
  });

  it('resolves a message nested inside another message', () => {
    const t = createTranslator('ar');
    const rendered = render(
      t,
      msg('staff.timeline.CONSENT.detail', { source: msg('staff.consentSource.UNSUBSCRIBE_LINK') }),
    );
    expect(rendered).toBe('المصدر: رابط إلغاء الاشتراك');
  });
});

describe('formatting stays business-correct', () => {
  it('keeps the venue currency in Arabic and does not convert it', () => {
    expect(formatMinor(1680, 'USD', 'en')).toBe('$16.80');
    // Same amount, same currency, same symbol-first pattern. Arabic is a
    // language, not a country: it does not imply SAR or AED.
    expect(formatMinor(1680, 'USD', 'ar')).toBe('$16.80');
    expect(formatMinor(1680, 'ETB', 'ar')).toContain('16.80');
  });

  it('emits no right-to-left mark that would reorder a price in an RTL line', () => {
    // U+200F before an amount flips "US$" to "$US" wherever it lands in an
    // Arabic paragraph, below the styling layer where no CSS can reach it.
    expect(formatMinor(1680, 'USD', 'ar')).not.toContain('\u200F');
    expect(formatMinor(1680, 'ETB', 'ar')).not.toContain('\u200F');
  });

  it('leaves the default rendering untouched for non-request callers', () => {
    expect(formatMinor(1680)).toBe('$16.80');
  });
});

describe('reward reminder', () => {
  const decision = {
    action: 'REMIND_REWARD' as const,
    reasonCodes: ['REWARD_EXPIRING' as const],
    rationale: 'Reward expiring.',
    subject: 'مكافأتك بانتظارك',
    body: 'يسعدنا استقبالك مجددًا.',
  };

  const params = {
    decision,
    guestName: 'مريم',
    restaurantName: 'Bella Casa',
    offerTerms: 'طبق مقبلات مجاني مع أي طبق رئيسي.',
    expiresOn: '20 ديسمبر 2026',
    unsubscribeUrl: 'http://localhost:3000/unsubscribe/token',
  };

  it('wraps an Arabic draft in Arabic trusted copy', () => {
    const { subject, body } = renderReminder({ ...params, locale: 'ar' });

    expect(subject).toBe('مكافأتك بانتظارك');
    expect(body).toContain('مرحبًا مريم،');
    // The approved offer wording and the expiry are inserted verbatim.
    expect(body).toContain(params.offerTerms);
    expect(body).toContain('20 ديسمبر 2026');
    // The opt-out is never dropped, whatever the language.
    expect(body).toContain(params.unsubscribeUrl);
    // The URL sits on its own line so no bidi reordering can touch it.
    expect(body.split('\n').some((line) => line.endsWith(params.unsubscribeUrl))).toBe(true);
  });

  it('invents no offer when the model supplied no subject', () => {
    const { subject, body } = renderReminder({
      ...params,
      decision: { ...decision, subject: null },
      locale: 'ar',
    });

    expect(subject).toBe('تذكير من Bella Casa');
    // Nothing resembling a discount, a free meal or a guarantee is added.
    expect(body).not.toMatch(/\d+\s*%|\$\s*\d/);
  });

  it('is unchanged in English when no locale is given', () => {
    const { body } = renderReminder({ ...params, guestName: 'Mary', decision: { ...decision, subject: 'Your offer', body: 'Come back.' } });

    expect(body).toContain('Hello Mary,');
    expect(body).toContain('It expires on 20 ديسمبر 2026.');
    expect(body).toContain('To stop these emails: http://localhost:3000/unsubscribe/token');
  });
});
