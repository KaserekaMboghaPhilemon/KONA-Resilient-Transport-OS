import {
  DynamicTranslationService,
  InMemoryTranslationCacheStore,
} from '../DynamicTranslationService';

jest.mock('../../database/knex', () => ({ knex: {} }));

describe('DynamicTranslationService', () => {
  it('normalizes locale tags and exposes supported UI bundles with English fallback', () => {
    const service = new DynamicTranslationService({
      store: new InMemoryTranslationCacheStore(),
    });

    const languages = service.listSupportedLanguages();
    expect(languages.map((language) => language.code)).toEqual(
      expect.arrayContaining(['en', 'sw', 'fr', 'ln', 'lg', 'tuv', 'ki', 'luo', 'luy', 'kln', 'so', 'rw', 'rn', 'nnb']),
    );
    expect(service.listSupportedLanguages({ country: 'KE' }).map((language) => language.code)).toEqual(
      expect.arrayContaining(['tuv', 'ki', 'luo', 'luy', 'kln', 'so', 'sw', 'en']),
    );
    expect(service.listSupportedLanguages({ q: 'Kinande' }).map((language) => language.code)).toContain('nnb');
    expect(service.listSupportedLanguages({ q: 'Yira' }).map((language) => language.code)).toContain('nnb');
    expect(service.listSupportedLanguages({ q: 'Lukonzo' }).map((language) => language.code)).toContain('nnb');
    expect(service.listSupportedLanguages({ q: 'Gĩkũyũ' }).map((language) => language.code)).toContain('ki');
    const kenyaLanguages = service.listSupportedLanguages({ country: 'KE' });
    for (const code of ['tuv', 'ki', 'luo', 'luy', 'kln', 'so']) {
      const language = kenyaLanguages.find((entry) => entry.code === code);
      expect(language?.countries).toEqual(
        expect.arrayContaining([{ iso2: 'KE', name: 'Kenya', flag: '🇰🇪' }]),
      );
    }
    const rw = service.listSupportedLanguages({ q: 'Kinyarwanda' })[0];
    expect(rw.countries).toEqual(expect.arrayContaining([{ iso2: 'RW', name: 'Rwanda', flag: '🇷🇼' }]));
    const rn = service.listSupportedLanguages({ q: 'Kirundi' })[0];
    expect(rn.countries).toEqual(expect.arrayContaining([{ iso2: 'BI', name: 'Burundi', flag: '🇧🇮' }]));
    const nnb = service.listSupportedLanguages({ q: 'Kinande' })[0];
    expect(nnb.countries).toEqual(expect.arrayContaining([
      { iso2: 'CD', name: 'Democratic Republic of the Congo', flag: '🇨🇩' },
      { iso2: 'UG', name: 'Uganda', flag: '🇺🇬' },
    ]));
    for (const [tag, locale] of [
      ['en-US', 'en'],
      ['sw-KE', 'sw'],
      ['fr-CD', 'fr'],
      ['ln', 'ln'],
      ['lg', 'lg'],
      ['tuv-KE', 'tuv'],
      ['ki-KE', 'ki'],
      ['luo-KE', 'luo'],
      ['rw-RW', 'rw'],
      ['rn-BI', 'rn'],
      ['nnb-CD', 'nnb'],
    ] as const) {
      const bundle = service.getUiBundle(tag);
      expect(bundle.locale).toBe(locale);
      expect(bundle.version).toBe('1.0.0');
      expect(bundle.strings.app_name).toBeTruthy();
      expect(bundle.strings.transport).toBeTruthy();
      expect(bundle.strings.allowance_token).toBeTruthy();
      expect(bundle.strings.community).toBeTruthy();
      expect(bundle.strings.helpline).toBeTruthy();
      expect(bundle.strings.validation_error).toBeTruthy();
    }
  });

  it('returns identity translations and cache-free provider results for same locale', async () => {
    const translator = jest.fn();
    const service = new DynamicTranslationService({
      store: new InMemoryTranslationCacheStore(),
      translator,
    });
    await expect(
      service.translateText({
        text: 'Hello',
        source_locale: 'sw-KE',
        target_locale: 'sw',
      }),
    ).resolves.toMatchObject({
      translated_text: 'Hello',
      provider: 'identity',
      cached: false,
      fallback_used: false,
    });
    expect(translator).not.toHaveBeenCalled();
  });

  it('uses the adapter and caches the dynamic translation', async () => {
    const store = new InMemoryTranslationCacheStore();
    const translator = jest.fn().mockResolvedValue({
      translatedText: 'Habari',
      provider: 'test-provider',
    });
    const service = new DynamicTranslationService({ store, translator });

    const first = await service.translateText({
      text: 'Hello',
      source_locale: 'en',
      target_locale: 'sw-KE',
    });
    const replay = await service.translateText({
      text: 'Hello',
      source_locale: 'en-US',
      target_locale: 'sw',
    });

    expect(first).toMatchObject({
      translated_text: 'Habari',
      provider: 'test-provider',
      cached: false,
      fallback_used: false,
    });
    expect(replay.cached).toBe(true);
    expect(replay.translated_text).toBe('Habari');
    expect(translator).toHaveBeenCalledTimes(1);
  });

  it('falls back to the built-in dictionary and batch translates up to 50 items', async () => {
    const service = new DynamicTranslationService({
      store: new InMemoryTranslationCacheStore(),
    });
    const translated = await service.translateText({
      text: 'Hello passenger',
      source_locale: 'en',
      target_locale: 'sw',
    });
    expect(translated).toMatchObject({
      provider: 'dictionary_fallback',
      fallback_used: true,
    });
    expect(translated.translated_text).toContain('hujambo');

    const batch = await service.translateBatch({
      items: [
        { id: 'a', text: 'Thank you' },
        { id: 'b', text: 'Trip' },
      ],
      source_locale: 'en',
      target_locale: 'fr',
    });
    expect(batch).toHaveLength(2);
    expect(batch[0]).toMatchObject({ id: 'a', translated_text: 'merci' });

    await expect(
      service.translateBatch({
        items: Array.from({ length: 51 }, (_, index) => ({ text: `Text ${index}` })),
        target_locale: 'en',
      }),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
  });

  it('validates missing text and unsupported target locales', async () => {
    const service = new DynamicTranslationService({
      store: new InMemoryTranslationCacheStore(),
    });
    await expect(
      service.translateText({ text: '  ', target_locale: 'sw' }),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    await expect(
      service.translateText({ text: 'Hello', target_locale: 'xx' }),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
  });
});
