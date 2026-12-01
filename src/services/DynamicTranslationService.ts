import { createHash, randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { knex } from '../database/knex';
import {
  HttpValidationError,
  requireNonEmptyString,
} from '../middleware/errorHandler';

export type SupportedLocale = 'en' | 'sw' | 'fr' | 'ln' | 'lg';

export interface TranslationCacheRow {
  cache_id: string;
  source_hash: string;
  source_locale: string;
  target_locale: string;
  source_text: string;
  translated_text: string;
  provider: string;
  created_at: Date;
}

export interface TranslationAdapterInput {
  text: string;
  sourceLocale: string;
  targetLocale: string;
}

export interface TranslationAdapterResult {
  translatedText: string;
  provider: string;
}

export type TranslationAdapter =
  (input: TranslationAdapterInput) => Promise<TranslationAdapterResult>;

export interface TranslationResult {
  id?: string;
  source_text: string;
  translated_text: string;
  source_locale: string;
  target_locale: string;
  provider: string;
  cached: boolean;
  fallback_used: boolean;
}

export interface TranslateTextInput {
  text: string;
  source_locale?: string;
  target_locale: string;
}

export interface TranslateBatchInput {
  items: Array<{ id?: string; text: string }>;
  source_locale?: string;
  target_locale: string;
}

export interface DynamicTranslationServiceOptions {
  store?: TranslationCacheStore;
  translator?: TranslationAdapter;
  clock?: () => Date;
}

export interface TranslationCacheStore {
  get(
    sourceHash: string,
    sourceLocale: string,
    targetLocale: string,
  ): Promise<TranslationCacheRow | null>;
  save(row: TranslationCacheRow): Promise<TranslationCacheRow>;
}

export class InMemoryTranslationCacheStore implements TranslationCacheStore {
  private readonly rows = new Map<string, TranslationCacheRow>();

  async get(
    sourceHash: string,
    sourceLocale: string,
    targetLocale: string,
  ): Promise<TranslationCacheRow | null> {
    const row = this.rows.get(`${sourceHash}:${sourceLocale}:${targetLocale}`);
    return row ? { ...row, created_at: new Date(row.created_at) } : null;
  }

  async save(row: TranslationCacheRow): Promise<TranslationCacheRow> {
    const key = `${row.source_hash}:${row.source_locale}:${row.target_locale}`;
    const existing = this.rows.get(key);
    const saved = existing ?? { ...row, created_at: new Date(row.created_at) };
    this.rows.set(key, saved);
    return { ...saved, created_at: new Date(saved.created_at) };
  }
}

class KnexTranslationCacheStore implements TranslationCacheStore {
  constructor(private readonly db: Knex) {}

  async get(
    sourceHash: string,
    sourceLocale: string,
    targetLocale: string,
  ): Promise<TranslationCacheRow | null> {
    const row = await this.db('translation_cache')
      .where({
        source_hash: sourceHash,
        source_locale: sourceLocale,
        target_locale: targetLocale,
      })
      .first<TranslationCacheRow>();
    return row ?? null;
  }

  async save(row: TranslationCacheRow): Promise<TranslationCacheRow> {
    const [saved] = await this.db('translation_cache')
      .insert(row)
      .onConflict(['source_hash', 'source_locale', 'target_locale'])
      .merge({
        source_text: row.source_text,
        translated_text: row.translated_text,
        provider: row.provider,
      })
      .returning('*') as TranslationCacheRow[];
    return saved;
  }
}

const SUPPORTED = [
  { code: 'en', name: 'English', native_name: 'English' },
  { code: 'sw', name: 'Kiswahili', native_name: 'Kiswahili' },
  { code: 'fr', name: 'French', native_name: 'Français' },
  { code: 'ln', name: 'Lingala', native_name: 'Lingála' },
  { code: 'lg', name: 'Luganda', native_name: 'Luganda' },
] as const;

const UI_BUNDLES: Record<SupportedLocale, Record<string, string>> = {
  en: {
    app_name: 'KONA Transport',
    transport: 'Transport',
    trip: 'Trip',
    pickup_eta: 'Pickup ETA',
    passenger: 'Passenger',
    guest: 'Guest',
    account: 'Account',
    profile: 'Profile',
    enterprise: 'Enterprise',
    allowance_token: 'Allowance token',
    quota: 'Quota',
    community: 'Community',
    comments: 'Comments',
    follows: 'Follows',
    subscriptions: 'Subscriptions',
    helpline: 'Helpline',
    complaint: 'Complaint',
    submit: 'Submit',
    cancel: 'Cancel',
    retry: 'Retry',
    not_found: 'Route not found.',
    validation_error: 'Please check the provided information.',
    unexpected_error: 'An unexpected internal error occurred.',
  },
  sw: {
    app_name: 'Usafiri wa KONA',
    transport: 'Usafiri',
    trip: 'Safari',
    pickup_eta: 'Wakati wa kuchukua',
    passenger: 'Abiria',
    guest: 'Mgeni',
    account: 'Akaunti',
    profile: 'Wasifu',
    enterprise: 'Biashara',
    allowance_token: 'Kifaa cha posho',
    quota: 'Ugawaji',
    community: 'Jamii',
    comments: 'Maoni',
    follows: 'Wafuasi',
    subscriptions: 'Usajili',
    helpline: 'Laini ya msaada',
    complaint: 'Lalamiko',
    submit: 'Wasilisha',
    cancel: 'Ghairi',
    retry: 'Jaribu tena',
    not_found: 'Njia haijapatikana.',
    validation_error: 'Tafadhali angalia taarifa ulizotoa.',
    unexpected_error: 'Hitilafu ya ndani imetokea.',
  },
  fr: {
    app_name: 'Transport KONA',
    transport: 'Transport',
    trip: 'Trajet',
    pickup_eta: 'Heure estimée de prise en charge',
    passenger: 'Passager',
    guest: 'Invité',
    account: 'Compte',
    profile: 'Profil',
    enterprise: 'Entreprise',
    allowance_token: 'Jeton d’allocation',
    quota: 'Quota',
    community: 'Communauté',
    comments: 'Commentaires',
    follows: 'Abonnements',
    subscriptions: 'Abonnements',
    helpline: 'Assistance',
    complaint: 'Plainte',
    submit: 'Envoyer',
    cancel: 'Annuler',
    retry: 'Réessayer',
    not_found: 'Route introuvable.',
    validation_error: 'Veuillez vérifier les informations fournies.',
    unexpected_error: 'Une erreur interne inattendue est survenue.',
  },
  ln: {
    app_name: 'KONA Transport',
    transport: 'Transport',
    trip: 'Mobembo',
    pickup_eta: 'Ntango ya kozwa',
    passenger: 'Motambwisi',
    guest: 'Moyambi',
    account: 'Konti',
    profile: 'Profil',
    enterprise: 'Entreprise',
    allowance_token: 'Jeton ya alloansi',
    quota: 'Quota',
    community: 'Lisanga',
    comments: 'Bamakanisi',
    follows: 'Kolanda',
    subscriptions: 'Komibɔngisɛ',
    helpline: 'Lisungi',
    complaint: 'Botɔmbisi',
    submit: 'Tindela',
    cancel: 'Longola',
    retry: 'Meka lisusu',
    not_found: 'Nzela ezwamaki te.',
    validation_error: 'Tala malamu basango opesaki.',
    unexpected_error: 'Libunga ya kati esalemi.',
  },
  lg: {
    app_name: 'KONA Transport',
    transport: 'Entambula',
    trip: 'Olugendo',
    pickup_eta: 'Ekiseera eky’okutwalibwa',
    passenger: 'Omugenzi',
    guest: 'Omugenyi',
    account: 'Akawunti',
    profile: 'Profayiro',
    enterprise: 'Ebitongole',
    allowance_token: 'Ekifo ky’empeera',
    quota: 'Omugatte',
    community: 'Ekibiina',
    comments: 'Ebigambo',
    follows: 'Abagoberera',
    subscriptions: 'Okwewandiisa',
    helpline: 'Omulanga gw’obuyambi',
    complaint: 'Okwemulugunya',
    submit: 'Waayo',
    cancel: 'Sazaamu',
    retry: 'Ddamu ogeze',
    not_found: 'Engeri terabise.',
    validation_error: 'Kebera ebigambo by’owadde.',
    unexpected_error: 'Ensobi ey’eky’omunda etuuse.',
  },
};

const GLOSSARY: Record<SupportedLocale, Record<string, string>> = {
  en: {},
  sw: {
    'hello': 'hujambo',
    'thank you': 'asante',
    'trip': 'safari',
    'pickup': 'kuchukua',
    'passenger': 'abiria',
    'guest': 'mgeni',
    'account': 'akaunti',
    'complaint': 'lalamiko',
    'helpline': 'laini ya msaada',
  },
  fr: {
    'hello': 'bonjour',
    'thank you': 'merci',
    'trip': 'trajet',
    'pickup': 'prise en charge',
    'passenger': 'passager',
    'guest': 'invité',
    'account': 'compte',
    'complaint': 'plainte',
    'helpline': 'assistance',
  },
  ln: {
    'hello': 'mbote',
    'thank you': 'matondo',
    'trip': 'mobembo',
    'pickup': 'kozwa',
    'passenger': 'motambwisi',
    'guest': 'moyambi',
    'account': 'konti',
    'complaint': 'botɔmbisi',
    'helpline': 'lisungi',
  },
  lg: {
    'hello': 'wasuze otya',
    'thank you': 'webale',
    'trip': 'olugendo',
    'pickup': 'okutwalibwa',
    'passenger': 'omugenzi',
    'guest': 'omugenyi',
    'account': 'akawunti',
    'complaint': 'okwemulugunya',
    'helpline': 'omulanga gw’obuyambi',
  },
};

export class DynamicTranslationService {
  private readonly store: TranslationCacheStore;
  private readonly translator?: TranslationAdapter;
  private readonly clock: () => Date;

  constructor(options: DynamicTranslationServiceOptions = {}) {
    this.store = options.store ?? new KnexTranslationCacheStore(knex);
    this.translator = options.translator;
    this.clock = options.clock ?? (() => new Date());
  }

  normalizeLocale(locale?: string): SupportedLocale {
    const normalized = (locale ?? 'en').trim().toLowerCase().split(/[-_]/)[0];
    return normalized === 'sw' || normalized === 'fr' ||
      normalized === 'ln' || normalized === 'lg'
      ? normalized
      : 'en';
  }

  listSupportedLanguages() {
    return SUPPORTED.map((language) => ({ ...language }));
  }

  getUiBundle(locale?: string): {
    locale: SupportedLocale;
    version: string;
    strings: Record<string, string>;
  } {
    const normalized = this.normalizeLocale(locale);
    const strings: Record<string, string> = {};
    for (const key of Object.keys(UI_BUNDLES.en)) {
      strings[key] = UI_BUNDLES[normalized][key] ?? UI_BUNDLES.en[key];
    }
    return { locale: normalized, version: '1.0.0', strings };
  }

  async translateText(input: TranslateTextInput): Promise<TranslationResult> {
    const text = requireNonEmptyString(input?.text, 'text');
    const sourceLocale = this.normalizeLocale(input?.source_locale);
    const rawTargetLocale = requireNonEmptyString(
      input?.target_locale,
      'target_locale',
    ).trim().toLowerCase();
    const targetBase = rawTargetLocale.split(/[-_]/)[0];
    if (!['en', 'sw', 'fr', 'ln', 'lg'].includes(targetBase)) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'target_locale must be one of: en, sw, fr, ln, lg.',
        { field: 'target_locale' },
      );
    }
    const targetLocale = targetBase as SupportedLocale;
    const normalizedText = this.normalizeSourceText(text);
    const sourceHash = createHash('sha256').update(normalizedText, 'utf8').digest('hex');

    if (sourceLocale === targetLocale) {
      return {
        source_text: text,
        translated_text: text,
        source_locale: sourceLocale,
        target_locale: targetLocale,
        provider: 'identity',
        cached: false,
        fallback_used: false,
      };
    }

    const cached = await this.store.get(sourceHash, sourceLocale, targetLocale);
    if (cached) {
      return {
        source_text: text,
        translated_text: cached.translated_text,
        source_locale: sourceLocale,
        target_locale: targetLocale,
        provider: cached.provider,
        cached: true,
        fallback_used: cached.provider === 'dictionary_fallback',
      };
    }

    let translatedText: string;
    let provider: string;
    let fallbackUsed: boolean;
    if (this.translator) {
      try {
        const result = await this.translator({
          text,
          sourceLocale,
          targetLocale,
        });
        translatedText = requireNonEmptyString(result.translatedText, 'translatedText');
        provider = requireNonEmptyString(result.provider, 'provider');
        fallbackUsed = false;
      } catch {
        translatedText = this.dictionaryTranslate(normalizedText, targetLocale);
        provider = 'dictionary_fallback';
        fallbackUsed = true;
      }
    } else {
      translatedText = this.dictionaryTranslate(normalizedText, targetLocale);
      provider = 'dictionary_fallback';
      fallbackUsed = true;
    }

    await this.store.save({
      cache_id: randomUUID(),
      source_hash: sourceHash,
      source_locale: sourceLocale,
      target_locale: targetLocale,
      source_text: normalizedText,
      translated_text: translatedText,
      provider,
      created_at: this.clock(),
    });
    return {
      source_text: text,
      translated_text: translatedText,
      source_locale: sourceLocale,
      target_locale: targetLocale,
      provider,
      cached: false,
      fallback_used: fallbackUsed,
    };
  }

  async translateBatch(input: TranslateBatchInput): Promise<TranslationResult[]> {
    if (!Array.isArray(input?.items) || input.items.length === 0) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'items must be a non-empty array.',
        { field: 'items' },
      );
    }
    if (input.items.length > 50) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'items must contain at most 50 entries.',
        { field: 'items' },
      );
    }
    if (!input.target_locale) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'target_locale must be a non-empty string.',
        { field: 'target_locale' },
      );
    }
    const results: TranslationResult[] = [];
    for (const item of input.items) {
      if (!item || typeof item.text !== 'string') {
        throw new HttpValidationError(
          400,
          'VALIDATION_ERROR',
          'Each batch item must include text.',
          { field: 'items.text' },
        );
      }
      requireNonEmptyString(item.text, 'items.text');
      if (item.id !== undefined && typeof item.id !== 'string') {
        throw new HttpValidationError(
          400,
          'VALIDATION_ERROR',
          'items.id must be a string.',
          { field: 'items.id' },
        );
      }
      const result = await this.translateText({
        text: item.text,
        source_locale: input.source_locale,
        target_locale: input.target_locale,
      });
      results.push(item.id === undefined ? result : { ...result, id: item.id });
    }
    return results;
  }

  private normalizeSourceText(text: string): string {
    return text.trim().replace(/\s+/g, ' ');
  }

  private dictionaryTranslate(text: string, targetLocale: SupportedLocale): string {
    if (targetLocale === 'en') return text;
    const dictionary = GLOSSARY[targetLocale];
    let translated = text;
    for (const [phrase, replacement] of Object.entries(dictionary)) {
      const pattern = new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
      translated = translated.replace(pattern, replacement);
    }
    return translated;
  }
}
