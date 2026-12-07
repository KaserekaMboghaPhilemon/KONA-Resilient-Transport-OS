import { useCallback, useEffect, useState } from 'react';
import type { LocaleMetadata, UiBundle } from '../client/types';
import type { LocaleService } from '../features/i18n/localeService';

export interface UseLocaleResult {
  locale: string;
  locales: LocaleMetadata[];
  bundle: UiBundle | null;
  loading: boolean;
  cached: boolean;
  error: string | null;
  setLocale: (localeCode: string) => Promise<void>;
  refresh: () => Promise<void>;
  t: (
    key: string,
    variables?: Record<string, string | number>,
  ) => string;
}

export function useLocale(
  localeService: LocaleService,
  initialLocale = 'en',
): UseLocaleResult {
  const [locale, setLocaleState] = useState(initialLocale);
  const [locales, setLocales] = useState<LocaleMetadata[]>([]);
  const [bundles, setBundles] = useState<Record<string, UiBundle>>({});
  const [loading, setLoading] = useState(true);
  const [cached, setCached] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const result = await localeService.loadCatalog();
      setLocales(result.locales);
      setBundles(result.bundles);
      setCached(result.source === 'cache');
      setError(result.error ?? null);
      if (result.bundles[locale]) return;
      const fallback = await localeService.loadBundle(locale);
      setBundles((current) => ({
        ...current,
        [locale]: fallback.bundle,
      }));
      setCached(fallback.source === 'cache');
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Locale data could not be loaded.',
      );
    } finally {
      setLoading(false);
    }
  }, [locale, localeService]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const setLocale = useCallback(
    async (localeCode: string) => {
      setLoading(true);
      try {
        const fallback = await localeService.loadBundle(localeCode);
        setLocaleState(localeCode);
        setBundles((current) => ({
          ...current,
          [localeCode]: fallback.bundle,
        }));
        setCached(fallback.source === 'cache');
        setError(null);
      } catch (caught) {
        setError(
          caught instanceof Error
            ? caught.message
            : 'Selected language bundle is unavailable.',
        );
      } finally {
        setLoading(false);
      }
    },
    [localeService],
  );

  const bundle = bundles[locale] ?? bundles.en ?? null;
  const t = useCallback(
    (key: string, variables: Record<string, string | number> = {}) =>
      localeService.interpolate(bundle, key, variables),
    [bundle, localeService],
  );

  return {
    locale,
    locales,
    bundle,
    loading,
    cached,
    error,
    setLocale,
    refresh,
    t,
  };
}
