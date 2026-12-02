import { createHash, randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { knex } from '../database/knex';
import {
  HttpValidationError,
  requireNonEmptyString,
} from '../middleware/errorHandler';

export type SupportedLocale = string;
export type LanguageCategory = 'regional_indigenous' | 'national_official';

export interface LanguageCountry {
  iso2: string;
  name: string;
  flag: string;
}

export interface LanguageMetadata {
  code: string;
  english_name: string;
  native_name: string;
  aliases: string[];
  category: LanguageCategory;
  countries: LanguageCountry[];
  has_custom_ui_bundle: boolean;
}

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

const KE = { iso2: 'KE', name: 'Kenya', flag: '🇰🇪' };
const TZ = { iso2: 'TZ', name: 'Tanzania', flag: '🇹🇿' };
const UG = { iso2: 'UG', name: 'Uganda', flag: '🇺🇬' };
const RW = { iso2: 'RW', name: 'Rwanda', flag: '🇷🇼' };
const BI = { iso2: 'BI', name: 'Burundi', flag: '🇧🇮' };
const CD = { iso2: 'CD', name: 'Democratic Republic of the Congo', flag: '🇨🇩' };
const SO = { iso2: 'SO', name: 'Somalia', flag: '🇸🇴' };
const ET = { iso2: 'ET', name: 'Ethiopia', flag: '🇪🇹' };
const DJ = { iso2: 'DJ', name: 'Djibouti', flag: '🇩🇯' };
const SD = { iso2: 'SD', name: 'Sudan', flag: '🇸🇩' };
const SS = { iso2: 'SS', name: 'South Sudan', flag: '🇸🇸' };
const GB = { iso2: 'GB', name: 'United Kingdom', flag: '🇬🇧' };
const US = { iso2: 'US', name: 'United States', flag: '🇺🇸' };
const FR = { iso2: 'FR', name: 'France', flag: '🇫🇷' };
const ES = { iso2: 'ES', name: 'Spain', flag: '🇪🇸' };
const PT = { iso2: 'PT', name: 'Portugal', flag: '🇵🇹' };
const BR = { iso2: 'BR', name: 'Brazil', flag: '🇧🇷' };
const CN = { iso2: 'CN', name: 'China', flag: '🇨🇳' };
const IN = { iso2: 'IN', name: 'India', flag: '🇮🇳' };
const RU = { iso2: 'RU', name: 'Russia', flag: '🇷🇺' };
const DE = { iso2: 'DE', name: 'Germany', flag: '🇩🇪' };
const JP = { iso2: 'JP', name: 'Japan', flag: '🇯🇵' };
const KR = { iso2: 'KR', name: 'South Korea', flag: '🇰🇷' };

function countryList(...countries: LanguageCountry[]): LanguageCountry[] {
  return countries;
}

const SUPPORTED: LanguageMetadata[] = [
  { code: 'en', english_name: 'English', native_name: 'English', aliases: ['English'], category: 'national_official', countries: countryList(KE, UG, RW, SD, SS, GB, US), has_custom_ui_bundle: true },
  { code: 'sw', english_name: 'Swahili', native_name: 'Kiswahili', aliases: ['Kiswahili'], category: 'national_official', countries: countryList(KE, TZ, UG, RW, BI, CD), has_custom_ui_bundle: true },
  { code: 'fr', english_name: 'French', native_name: 'Français', aliases: ['French'], category: 'national_official', countries: countryList(FR, RW, BI, CD, { iso2: 'CA', name: 'Canada', flag: '🇨🇦' }, { iso2: 'CM', name: 'Cameroon', flag: '🇨🇲' }, { iso2: 'CI', name: 'Côte d’Ivoire', flag: '🇨🇮' }, { iso2: 'SN', name: 'Senegal', flag: '🇸🇳' }, { iso2: 'ML', name: 'Mali', flag: '🇲🇱' }, { iso2: 'NE', name: 'Niger', flag: '🇳🇪' }, { iso2: 'BF', name: 'Burkina Faso', flag: '🇧🇫' }), has_custom_ui_bundle: true },
  { code: 'ln', english_name: 'Lingala', native_name: 'Lingála', aliases: ['Ngala'], category: 'regional_indigenous', countries: countryList(CD, { iso2: 'CG', name: 'Republic of the Congo', flag: '🇨🇬' }), has_custom_ui_bundle: true },
  { code: 'lg', english_name: 'Luganda', native_name: 'Luganda', aliases: ['Ganda'], category: 'regional_indigenous', countries: countryList(UG), has_custom_ui_bundle: true },
  { code: 'tuv', english_name: 'Turkana', native_name: "Ng'aturkana", aliases: ['Ngaturkana', 'Aturkanan'], category: 'regional_indigenous', countries: countryList(KE), has_custom_ui_bundle: true },
  { code: 'ki', english_name: 'Kikuyu', native_name: 'Gĩkũyũ', aliases: ['Gikuyu'], category: 'regional_indigenous', countries: countryList(KE), has_custom_ui_bundle: true },
  { code: 'luo', english_name: 'Dholuo / Luo', native_name: 'Dholuo', aliases: ['Luo', 'Dholuo'], category: 'regional_indigenous', countries: countryList(KE, TZ), has_custom_ui_bundle: true },
  { code: 'luy', english_name: 'Luhya', native_name: 'Luluhya', aliases: ['Lubukusu', 'Oluluyia', 'Bukusu'], category: 'regional_indigenous', countries: countryList(KE, UG), has_custom_ui_bundle: true },
  { code: 'kln', english_name: 'Kalenjin', native_name: 'Kalenjin', aliases: ['Nandi', 'Kipsigis', 'Keiyo', 'Marakwet'], category: 'regional_indigenous', countries: countryList(KE, UG), has_custom_ui_bundle: true },
  { code: 'so', english_name: 'Somali', native_name: 'Af-Soomaali', aliases: ['Somali'], category: 'national_official', countries: countryList(KE, SO, ET, DJ), has_custom_ui_bundle: false },
  { code: 'apd', english_name: 'Sudanese Arabic', native_name: 'لهجة سودانية', aliases: ['Sudani', 'Sudanese Colloquial Arabic'], category: 'regional_indigenous', countries: countryList(SD), has_custom_ui_bundle: false },
  { code: 'pga', english_name: 'Juba Arabic', native_name: 'Arabi Juba', aliases: ['South Sudanese Arabic', 'Bimbashi'], category: 'regional_indigenous', countries: countryList(SS), has_custom_ui_bundle: false },
  { code: 'din', english_name: 'Dinka', native_name: 'Thuɔŋjäŋ', aliases: ['Jieng', 'Thuongjang'], category: 'regional_indigenous', countries: countryList(SS), has_custom_ui_bundle: false },
  { code: 'nus', english_name: 'Nuer', native_name: 'Thok Naath', aliases: ['Naath'], category: 'regional_indigenous', countries: countryList(SS, ET), has_custom_ui_bundle: false },
  { code: 'rw', english_name: 'Kinyarwanda', native_name: 'Ikinyarwanda', aliases: ['Rwanda', 'Kinyarwanda'], category: 'national_official', countries: countryList(RW, UG, CD), has_custom_ui_bundle: true },
  { code: 'rn', english_name: 'Kirundi', native_name: 'Ikirundi', aliases: ['Rundi', 'Kirundi'], category: 'national_official', countries: countryList(BI, TZ), has_custom_ui_bundle: true },
  { code: 'nnb', english_name: 'Kinande / Yira / Lukonzo', native_name: 'Kinande / Ekiyira / Orukonzo', aliases: ['Kinande', 'Yira', 'Ekiyira', 'Lukonzo', 'Orukonzo', 'Konzo', 'Nande'], category: 'regional_indigenous', countries: countryList(CD, UG), has_custom_ui_bundle: true },
  { code: 'es', english_name: 'Spanish', native_name: 'Español', aliases: ['Castilian', 'Español'], category: 'national_official', countries: countryList(ES, { iso2: 'MX', name: 'Mexico', flag: '🇲🇽' }, { iso2: 'AR', name: 'Argentina', flag: '🇦🇷' }, { iso2: 'CO', name: 'Colombia', flag: '🇨🇴' }, { iso2: 'PE', name: 'Peru', flag: '🇵🇪' }, { iso2: 'CL', name: 'Chile', flag: '🇨🇱' }, { iso2: 'CU', name: 'Cuba', flag: '🇨🇺' }), has_custom_ui_bundle: false },
  { code: 'pt', english_name: 'Portuguese', native_name: 'Português', aliases: ['Portuguese'], category: 'national_official', countries: countryList(PT, BR, { iso2: 'AO', name: 'Angola', flag: '🇦🇴' }, { iso2: 'MZ', name: 'Mozambique', flag: '🇲🇿' }, { iso2: 'CV', name: 'Cape Verde', flag: '🇨🇻' }, { iso2: 'GW', name: 'Guinea-Bissau', flag: '🇬🇼' }), has_custom_ui_bundle: false },
  { code: 'ar', english_name: 'Arabic', native_name: 'العربية', aliases: ['Arabic'], category: 'national_official', countries: countryList({ iso2: 'SA', name: 'Saudi Arabia', flag: '🇸🇦' }, { iso2: 'EG', name: 'Egypt', flag: '🇪🇬' }, SD, { iso2: 'AE', name: 'United Arab Emirates', flag: '🇦🇪' }, { iso2: 'DZ', name: 'Algeria', flag: '🇩🇿' }, { iso2: 'MA', name: 'Morocco', flag: '🇲🇦' }, { iso2: 'IQ', name: 'Iraq', flag: '🇮🇶' }, { iso2: 'JO', name: 'Jordan', flag: '🇯🇴' }, { iso2: 'KW', name: 'Kuwait', flag: '🇰🇼' }, { iso2: 'QA', name: 'Qatar', flag: '🇶🇦' }, { iso2: 'OM', name: 'Oman', flag: '🇴🇲' }), has_custom_ui_bundle: false },
  { code: 'zh', english_name: 'Chinese', native_name: '中文', aliases: ['Mandarin', 'Putonghua'], category: 'national_official', countries: countryList(CN, { iso2: 'TW', name: 'Taiwan', flag: '🇹🇼' }, { iso2: 'SG', name: 'Singapore', flag: '🇸🇬' }), has_custom_ui_bundle: false },
  { code: 'hi', english_name: 'Hindi', native_name: 'हिन्दी', aliases: ['Hindi'], category: 'national_official', countries: countryList(IN, { iso2: 'FJ', name: 'Fiji', flag: '🇫🇯' }), has_custom_ui_bundle: false },
  { code: 'ru', english_name: 'Russian', native_name: 'Русский', aliases: ['Russian'], category: 'national_official', countries: countryList(RU, { iso2: 'BY', name: 'Belarus', flag: '🇧🇾' }, { iso2: 'KZ', name: 'Kazakhstan', flag: '🇰🇿' }), has_custom_ui_bundle: false },
  { code: 'de', english_name: 'German', native_name: 'Deutsch', aliases: ['Deutsch'], category: 'national_official', countries: countryList(DE, { iso2: 'AT', name: 'Austria', flag: '🇦🇹' }, { iso2: 'CH', name: 'Switzerland', flag: '🇨🇭' }, { iso2: 'LI', name: 'Liechtenstein', flag: '🇱🇮' }), has_custom_ui_bundle: false },
  { code: 'ja', english_name: 'Japanese', native_name: '日本語', aliases: ['Japanese'], category: 'national_official', countries: countryList(JP), has_custom_ui_bundle: false },
  { code: 'ko', english_name: 'Korean', native_name: '한국어', aliases: ['Korean'], category: 'national_official', countries: countryList(KR, { iso2: 'KP', name: 'North Korea', flag: '🇰🇵' }), has_custom_ui_bundle: false },
  { code: 'it', english_name: 'Italian', native_name: 'Italiano', aliases: ['Italian'], category: 'national_official', countries: countryList({ iso2: 'IT', name: 'Italy', flag: '🇮🇹' }, { iso2: 'SM', name: 'San Marino', flag: '🇸🇲' }, { iso2: 'CH', name: 'Switzerland', flag: '🇨🇭' }), has_custom_ui_bundle: false },
  { code: 'nl', english_name: 'Dutch', native_name: 'Nederlands', aliases: ['Flemish'], category: 'national_official', countries: countryList({ iso2: 'NL', name: 'Netherlands', flag: '🇳🇱' }, { iso2: 'BE', name: 'Belgium', flag: '🇧🇪' }, { iso2: 'SR', name: 'Suriname', flag: '🇸🇷' }), has_custom_ui_bundle: false },
  { code: 'tr', english_name: 'Turkish', native_name: 'Türkçe', aliases: ['Türkçe'], category: 'national_official', countries: countryList({ iso2: 'TR', name: 'Türkiye', flag: '🇹🇷' }, { iso2: 'CY', name: 'Cyprus', flag: '🇨🇾' }), has_custom_ui_bundle: false },
  { code: 'vi', english_name: 'Vietnamese', native_name: 'Tiếng Việt', aliases: ['Vietnamese'], category: 'national_official', countries: countryList({ iso2: 'VN', name: 'Vietnam', flag: '🇻🇳' }), has_custom_ui_bundle: false },
  { code: 'th', english_name: 'Thai', native_name: 'ภาษาไทย', aliases: ['Thai'], category: 'national_official', countries: countryList({ iso2: 'TH', name: 'Thailand', flag: '🇹🇭' }), has_custom_ui_bundle: false },
  { code: 'id', english_name: 'Indonesian', native_name: 'Bahasa Indonesia', aliases: ['Bahasa'], category: 'national_official', countries: countryList({ iso2: 'ID', name: 'Indonesia', flag: '🇮🇩' }), has_custom_ui_bundle: false },
  { code: 'ms', english_name: 'Malay', native_name: 'Bahasa Melayu', aliases: ['Bahasa Melayu'], category: 'national_official', countries: countryList({ iso2: 'MY', name: 'Malaysia', flag: '🇲🇾' }, { iso2: 'BN', name: 'Brunei', flag: '🇧🇳' }, { iso2: 'SG', name: 'Singapore', flag: '🇸🇬' }), has_custom_ui_bundle: false },
  { code: 'pl', english_name: 'Polish', native_name: 'Polski', aliases: ['Polish'], category: 'national_official', countries: countryList({ iso2: 'PL', name: 'Poland', flag: '🇵🇱' }), has_custom_ui_bundle: false },
  { code: 'uk', english_name: 'Ukrainian', native_name: 'Українська', aliases: ['Ukrainian'], category: 'national_official', countries: countryList({ iso2: 'UA', name: 'Ukraine', flag: '🇺🇦' }), has_custom_ui_bundle: false },
  { code: 'ro', english_name: 'Romanian', native_name: 'Română', aliases: ['Moldovan'], category: 'national_official', countries: countryList({ iso2: 'RO', name: 'Romania', flag: '🇷🇴' }, { iso2: 'MD', name: 'Moldova', flag: '🇲🇩' }), has_custom_ui_bundle: false },
  { code: 'el', english_name: 'Greek', native_name: 'Ελληνικά', aliases: ['Greek'], category: 'national_official', countries: countryList({ iso2: 'GR', name: 'Greece', flag: '🇬🇷' }, { iso2: 'CY', name: 'Cyprus', flag: '🇨🇾' }), has_custom_ui_bundle: false },
  { code: 'cs', english_name: 'Czech', native_name: 'Čeština', aliases: ['Czech'], category: 'national_official', countries: countryList({ iso2: 'CZ', name: 'Czechia', flag: '🇨🇿' }), has_custom_ui_bundle: false },
  { code: 'sv', english_name: 'Swedish', native_name: 'Svenska', aliases: ['Swedish'], category: 'national_official', countries: countryList({ iso2: 'SE', name: 'Sweden', flag: '🇸🇪' }, { iso2: 'FI', name: 'Finland', flag: '🇫🇮' }), has_custom_ui_bundle: false },
  { code: 'da', english_name: 'Danish', native_name: 'Dansk', aliases: ['Danish'], category: 'national_official', countries: countryList({ iso2: 'DK', name: 'Denmark', flag: '🇩🇰' }), has_custom_ui_bundle: false },
  { code: 'fi', english_name: 'Finnish', native_name: 'Suomi', aliases: ['Suomi'], category: 'national_official', countries: countryList({ iso2: 'FI', name: 'Finland', flag: '🇫🇮' }), has_custom_ui_bundle: false },
  { code: 'no', english_name: 'Norwegian', native_name: 'Norsk', aliases: ['Norwegian Bokmål', 'Bokmål'], category: 'national_official', countries: countryList({ iso2: 'NO', name: 'Norway', flag: '🇳🇴' }), has_custom_ui_bundle: false },
  { code: 'hu', english_name: 'Hungarian', native_name: 'Magyar', aliases: ['Hungarian'], category: 'national_official', countries: countryList({ iso2: 'HU', name: 'Hungary', flag: '🇭🇺' }), has_custom_ui_bundle: false },
  { code: 'he', english_name: 'Hebrew', native_name: 'עברית', aliases: ['Hebrew', 'Ivrit'], category: 'national_official', countries: countryList({ iso2: 'IL', name: 'Israel', flag: '🇮🇱' }), has_custom_ui_bundle: false },
  { code: 'fa', english_name: 'Persian', native_name: 'فارسی', aliases: ['Farsi', 'Persian'], category: 'national_official', countries: countryList({ iso2: 'IR', name: 'Iran', flag: '🇮🇷' }, { iso2: 'AF', name: 'Afghanistan', flag: '🇦🇫' }, { iso2: 'TJ', name: 'Tajikistan', flag: '🇹🇯' }), has_custom_ui_bundle: false },
  { code: 'ur', english_name: 'Urdu', native_name: 'اردو', aliases: ['Urdu'], category: 'national_official', countries: countryList({ iso2: 'PK', name: 'Pakistan', flag: '🇵🇰' }, IN), has_custom_ui_bundle: false },
  { code: 'bn', english_name: 'Bengali', native_name: 'বাংলা', aliases: ['Bangla'], category: 'national_official', countries: countryList({ iso2: 'BD', name: 'Bangladesh', flag: '🇧🇩' }, IN), has_custom_ui_bundle: false },
  { code: 'ta', english_name: 'Tamil', native_name: 'தமிழ்', aliases: ['Tamil'], category: 'national_official', countries: countryList(IN, { iso2: 'LK', name: 'Sri Lanka', flag: '🇱🇰' }, { iso2: 'SG', name: 'Singapore', flag: '🇸🇬' }), has_custom_ui_bundle: false },
  { code: 'te', english_name: 'Telugu', native_name: 'తెలుగు', aliases: ['Telugu'], category: 'national_official', countries: countryList(IN), has_custom_ui_bundle: false },
  { code: 'mr', english_name: 'Marathi', native_name: 'मराठी', aliases: ['Marathi'], category: 'regional_indigenous', countries: countryList(IN), has_custom_ui_bundle: false },
  { code: 'am', english_name: 'Amharic', native_name: 'አማርኛ', aliases: ['Amharic'], category: 'national_official', countries: countryList(ET), has_custom_ui_bundle: false },
  { code: 'ha', english_name: 'Hausa', native_name: 'Hausa', aliases: ['Hausa'], category: 'national_official', countries: countryList({ iso2: 'NG', name: 'Nigeria', flag: '🇳🇬' }, { iso2: 'NE', name: 'Niger', flag: '🇳🇪' }), has_custom_ui_bundle: false },
  { code: 'yo', english_name: 'Yoruba', native_name: 'Yorùbá', aliases: ['Yoruba'], category: 'regional_indigenous', countries: countryList({ iso2: 'NG', name: 'Nigeria', flag: '🇳🇬' }, { iso2: 'BJ', name: 'Benin', flag: '🇧🇯' }), has_custom_ui_bundle: false },
  { code: 'ig', english_name: 'Igbo', native_name: 'Igbo', aliases: ['Igbo'], category: 'regional_indigenous', countries: countryList({ iso2: 'NG', name: 'Nigeria', flag: '🇳🇬' }), has_custom_ui_bundle: false },
  { code: 'zu', english_name: 'Zulu', native_name: 'IsiZulu', aliases: ['IsiZulu', 'Zulu'], category: 'national_official', countries: countryList({ iso2: 'ZA', name: 'South Africa', flag: '🇿🇦' }), has_custom_ui_bundle: false },
  { code: 'xh', english_name: 'Xhosa', native_name: 'IsiXhosa', aliases: ['IsiXhosa', 'Xhosa'], category: 'national_official', countries: countryList({ iso2: 'ZA', name: 'South Africa', flag: '🇿🇦' }), has_custom_ui_bundle: false },
  { code: 'sn', english_name: 'Shona', native_name: 'ChiShona', aliases: ['ChiShona', 'Shona'], category: 'national_official', countries: countryList({ iso2: 'ZW', name: 'Zimbabwe', flag: '🇿🇼' }), has_custom_ui_bundle: false },
  { code: 'ny', english_name: 'Chichewa', native_name: 'Chichewa', aliases: ['Nyanja', 'Chinyanja'], category: 'national_official', countries: countryList({ iso2: 'MW', name: 'Malawi', flag: '🇲🇼' }, { iso2: 'ZM', name: 'Zambia', flag: '🇿🇲' }), has_custom_ui_bundle: false },
  { code: 'mg', english_name: 'Malagasy', native_name: 'Fiteny Malagasy', aliases: ['Malagasy'], category: 'national_official', countries: countryList({ iso2: 'MG', name: 'Madagascar', flag: '🇲🇬' }), has_custom_ui_bundle: false },
  { code: 'ti', english_name: 'Tigrinya', native_name: 'ትግርኛ', aliases: ['Tigrigna'], category: 'national_official', countries: countryList(ET, { iso2: 'ER', name: 'Eritrea', flag: '🇪🇷' }), has_custom_ui_bundle: false },
  { code: 'om', english_name: 'Oromo', native_name: 'Afaan Oromoo', aliases: ['Oromoo'], category: 'national_official', countries: countryList(ET, KE), has_custom_ui_bundle: false },
];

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
  tuv: {
    app_name: 'KONA Transport',
    transport: 'Eyat',
    trip: 'Awape',
    pickup_eta: 'Ekero ekijaan',
    passenger: 'Eyapongo',
    guest: 'Esa',
    account: 'Akawunti',
    profile: 'Akiriyan',
    helpline: 'Eyiinga',
    complaint: 'Ekiriny',
  },
  ki: {
    app_name: 'KONA Transport',
    transport: 'Thuti',
    trip: 'Rugendo',
    passenger: 'Mũgendi',
    guest: 'Mũgeni',
    account: 'Akawunti',
    profile: 'Ibuku',
    helpline: 'Ũteithio',
    complaint: 'Ũndũ wa kũgaya',
  },
  luo: {
    app_name: 'KONA Transport',
    transport: 'Yo',
    trip: 'Wuoth',
    pickup_eta: 'Seche mar kawo',
    passenger: 'Jasafaria',
    guest: 'Wendo',
    account: 'Account',
    profile: 'Profil',
    helpline: 'Kony',
    complaint: 'Parruok',
  },
  rw: {
    app_name: 'KONA Transport',
    transport: 'Ubwikorezi',
    trip: 'Urugendo',
    pickup_eta: 'Igihe cyo gufata',
    passenger: 'Umugenzi',
    guest: 'Umushyitsi',
    account: 'Konti',
    profile: 'Umwirondoro',
    enterprise: 'Ikigo',
    allowance_token: 'Ikarita y’imfashanyo',
    community: 'Umuryango',
    helpline: 'Umurongo w’ubufasha',
    complaint: 'Ikirego',
  },
  rn: {
    app_name: 'KONA Transport',
    transport: 'Gutwara',
    trip: 'Urugendo',
    pickup_eta: 'Igihe co gufata',
    passenger: 'Umugenzi',
    guest: 'Umushitsi',
    account: 'Konti',
    profile: 'Umwirondoro',
    enterprise: 'Ikigo',
    helpline: 'Umurongo w’ubufasha',
    complaint: 'Ikirego',
  },
  nnb: {
    app_name: 'KONA Transport',
    transport: 'Transport',
    trip: 'Mobembo',
    pickup_eta: 'Kasorere',
    passenger: 'Musafiri',
    guest: 'Mueni',
    account: 'Konti',
    profile: 'Profil',
    enterprise: 'Entreprise',
    community: 'Lisanga',
    helpline: 'Lisungi',
    complaint: 'Ikirego',
  },
};

const GLOSSARY: Record<string, Record<string, string>> = {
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
    const raw = (locale ?? 'en').trim().toLowerCase();
    const base = raw.split(/[-_]/)[0];
    const direct = SUPPORTED.find((language) => language.code === base);
    if (direct) return direct.code;
    const aliasMatch = SUPPORTED.find((language) =>
      language.aliases.some((alias) =>
        alias.toLowerCase().replace(/[^a-z0-9]/g, '') ===
        raw.replace(/[^a-z0-9]/g, ''),
      ),
    );
    return aliasMatch?.code ?? 'en';
  }

  resolveAliasLocale(locale: string): string {
    return this.normalizeLocale(locale);
  }

  listSupportedLanguages(
    options: {
      q?: string;
      country?: string;
      category?: LanguageCategory;
    } = {},
  ): LanguageMetadata[] {
    const query = options.q?.trim().toLowerCase();
    const countryQuery = options.country?.trim().toLowerCase();
    return SUPPORTED
      .filter((language) => {
        if (options.category && language.category !== options.category) return false;
        if (countryQuery) {
          const matchesCountry = language.countries.some((country) =>
            country.iso2.toLowerCase() === countryQuery ||
            country.name.toLowerCase().includes(countryQuery),
          );
          if (!matchesCountry) return false;
        }
        if (query) {
          const searchable = [
            language.code,
            language.english_name,
            language.native_name,
            ...language.aliases,
            ...language.countries.flatMap((country) => [country.name, country.iso2]),
          ].join(' ').toLowerCase();
          if (!searchable.includes(query)) return false;
        }
        return true;
      })
      .map((language) => ({
        ...language,
        aliases: [...language.aliases],
        countries: language.countries.map((country) => ({ ...country })),
      }));
  }

  getUiBundle(locale?: string): {
    locale: SupportedLocale;
    version: string;
    strings: Record<string, string>;
  } {
    const normalized = this.normalizeLocale(locale);
    const strings: Record<string, string> = {};
    const localeOverrides = UI_BUNDLES[normalized] ?? {};
    for (const key of Object.keys(UI_BUNDLES.en)) {
      strings[key] = localeOverrides[key] ?? UI_BUNDLES.en[key];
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
    const targetCandidate = rawTargetLocale.split(/[-_]/)[0];
    const targetBase = this.normalizeLocale(rawTargetLocale);
    const targetSupported = SUPPORTED.some((language) =>
      language.code === targetCandidate ||
      language.aliases.some((alias) =>
        alias.toLowerCase().replace(/[^a-z0-9]/g, '') ===
        rawTargetLocale.replace(/[^a-z0-9]/g, ''),
      ),
    );
    if (!targetSupported) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'target_locale must be a supported language code or alias.',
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
    const dictionary = GLOSSARY[targetLocale] ?? {};
    let translated = text;
    for (const [phrase, replacement] of Object.entries(dictionary)) {
      const pattern = new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
      translated = translated.replace(pattern, replacement);
    }
    return translated;
  }
}
