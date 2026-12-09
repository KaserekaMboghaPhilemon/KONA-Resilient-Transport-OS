import type { ApiClient } from '../../client/apiClient';
import type {
  LanguageMetadata,
  LocaleMetadata,
  UiBundle,
} from '../../client/types';
import { endpoints } from '../../client/endpoints';
import type { OfflineStorageAdapter } from '../../storage/storeTypes';

export interface LocaleCatalogResponse {
  status: 'ok';
  total: number;
  languages: LanguageMetadata[];
}

export interface LocaleServiceOptions {
  apiClient: ApiClient;
  storage: OfflineStorageAdapter;
}

export interface LocaleLoadResult {
  locales: LocaleMetadata[];
  bundles: Record<string, UiBundle>;
  source: 'network' | 'cache';
  error?: string;
}

const RTL_CODES = new Set(['ar', 'he', 'fa', 'ur']);

export function normalizeLocaleMetadata(
  language: LanguageMetadata,
): LocaleMetadata {
  const countries = language.countries.map((country) => {
    const iso2 = country.iso2.trim().toUpperCase();
    return {
      ...country,
      iso2,
      flag: country.flag.trim() || regionalIndicatorFlag(iso2),
    };
  });
  return {
    code: language.code,
    endonym: language.native_name,
    englishName: language.english_name,
    aliases: [...language.aliases],
    category: language.category,
    countries,
    flags: countries.map((country) => country.flag),
    rtl: RTL_CODES.has(language.code),
    hasCustomUiBundle: language.has_custom_ui_bundle,
  };
}

export function regionalIndicatorFlag(iso2: string): string {
  const code = iso2.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return '🌐';
  return String.fromCodePoint(
    code.codePointAt(0)! - 65 + 0x1F1E6,
    code.codePointAt(1)! - 65 + 0x1F1E6,
  );
}

export function searchLocales(
  locales: LocaleMetadata[],
  query: string,
): LocaleMetadata[] {
  const terms = normalizeSearchText(query).split(' ').filter(Boolean);
  if (terms.length === 0) return locales;

  return locales.filter((locale) => {
    const searchableText = normalizeSearchText(
      [
        locale.code,
        locale.endonym,
        locale.englishName,
        ...locale.aliases,
        ...locale.countries.flatMap((country) => [
          country.name,
          country.iso2,
        ]),
      ].join(' '),
    );
    return terms.every((term) => searchableText.includes(term));
  });
}

export function localeRegionLabel(locale: LocaleMetadata): string {
  const countries = locale.countries.map((country) => country.name.trim()).filter(Boolean);
  return countries.length > 0 ? countries.join(', ') : locale.code.toUpperCase();
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

export class LocaleService {
  private englishBundle: UiBundle | undefined;
  constructor(private readonly options: LocaleServiceOptions) {}

  async loadCatalog(): Promise<LocaleLoadResult> {
    let locales: LocaleMetadata[] = [];
    let source: 'network' | 'cache' = 'cache';
    let error: string | undefined;
    try {
      await this.options.storage.initialize();
      const response = await this.options.apiClient.get<LocaleCatalogResponse>(
        endpoints.i18n.languages,
      );
      locales = response.languages.map(normalizeLocaleMetadata);
      await this.options.storage.putEntity(
        'language_catalog',
        'catalog',
        locales,
      );
      source = 'network';
    } catch (caught) {
      const cached = await this.options.storage.getEntity(
        'language_catalog',
        'catalog',
      );
      if (Array.isArray(cached)) {
        locales = cached as LocaleMetadata[];
      }
      error =
        caught instanceof Error
          ? caught.message
          : 'Language catalog could not be loaded.';
    }
    const bundles: Record<string, UiBundle> = {};
    try {
      const english = await this.loadBundle('en');
      this.englishBundle = english.bundle;
      bundles.en = english.bundle;
    } catch {
      const cachedEnglish = await this.options.storage.getEntity(
        'language_bundle',
        'en',
      );
      if (isUiBundle(cachedEnglish)) {
        this.englishBundle = cachedEnglish;
        bundles.en = cachedEnglish;
      }
    }
    for (const locale of locales) {
      try {
        const bundle = await this.loadBundle(locale.code);
        bundles[locale.code] = bundle.bundle;
      } catch {
        const cached = await this.options.storage.getEntity(
          'language_bundle',
          locale.code,
        );
        if (isUiBundle(cached)) bundles[locale.code] = cached;
      }
    }
    if (source === 'cache' && locales.length === 0) {
      const enFallback = await this.options.storage.getEntity(
        'language_bundle',
        'en',
      );
      if (isUiBundle(enFallback)) bundles.en = enFallback;
    }
    return { locales, bundles, source, ...(error ? { error } : {}) };
  }

  async loadBundle(localeCode: string): Promise<{
    bundle: UiBundle;
    source: 'network' | 'cache';
  }> {
    const normalized = localeCode.trim() || 'en';
    try {
      const response = await this.options.apiClient.get<
        UiBundle & { status: 'ok' }
      >(
        `${endpoints.i18n.bundle}?locale=${encodeURIComponent(normalized)}`,
      );
      const bundle: UiBundle = {
        status: 'ok',
        locale: response.locale ?? normalized,
        version: response.version ?? '1.0.0',
        strings: response.strings ?? {},
      };
      if (normalized === 'en') {
        this.englishBundle = bundle;
      } else if (this.englishBundle) {
        bundle.strings = {
          ...this.englishBundle.strings,
          ...bundle.strings,
        };
      }
      await this.options.storage.putEntity(
        'language_bundle',
        normalized,
        bundle,
      );
      return { bundle, source: 'network' };
    } catch (caught) {
      const cached = await this.options.storage.getEntity(
        'language_bundle',
        normalized,
      );
      if (isUiBundle(cached)) {
        if (normalized === 'en') {
          this.englishBundle = cached;
        } else if (this.englishBundle) {
          cached.strings = {
            ...this.englishBundle.strings,
            ...cached.strings,
          };
        }
        return { bundle: cached, source: 'cache' };
      }
      if (normalized !== 'en') {
        const english = await this.options.storage.getEntity(
          'language_bundle',
          'en',
        );
        if (isUiBundle(english)) {
          return { bundle: english, source: 'cache' };
        }
      }
      throw caught;
    }
  }

  interpolate(
    bundle: UiBundle | undefined,
    key: string,
    variables: Record<string, string | number> = {},
  ): string {
    const template =
      bundle?.strings[key] ??
      this.englishBundle?.strings[key] ??
      key;
    return Object.keys(variables).reduce(
      (text, variable) =>
        text.replace(
          new RegExp(`\\{\\{${escapeRegExp(variable)}\\}\\}`, 'g'),
          String(variables[variable]),
        ),
      template,
    );
  }
}

function isUiBundle(value: unknown): value is UiBundle {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<UiBundle>;
  return (
    candidate.status === 'ok' &&
    typeof candidate.locale === 'string' &&
    typeof candidate.version === 'string' &&
    !!candidate.strings &&
    typeof candidate.strings === 'object'
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
