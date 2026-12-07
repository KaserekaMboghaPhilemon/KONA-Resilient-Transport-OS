import { useCallback, useState } from 'react';
import type {
  PaymentCheckoutLifecycle,
  PaymentCheckoutRequest,
  PaymentIntent,
  PaymentReceipt,
} from '../client/types';
import { PaymentCheckoutService } from '../features/payments/paymentCheckoutService';

export interface UsePaymentCheckoutOptions {
  service: PaymentCheckoutService;
}

export interface UsePaymentCheckoutResult {
  lifecycle: PaymentCheckoutLifecycle;
  intent: PaymentIntent | null;
  receipt: PaymentReceipt | null;
  idempotencyKey: string | null;
  error: string | null;
  submitting: boolean;
  submit: (request: PaymentCheckoutRequest) => Promise<void>;
  reconcile: () => Promise<void>;
  reset: () => void;
}

export function usePaymentCheckout(
  options: UsePaymentCheckoutOptions,
): UsePaymentCheckoutResult {
  const [lifecycle, setLifecycle] = useState<PaymentCheckoutLifecycle>('idle');
  const [intent, setIntent] = useState<PaymentIntent | null>(null);
  const [receipt, setReceipt] = useState<PaymentReceipt | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = useCallback(async (request: PaymentCheckoutRequest) => {
    setSubmitting(true);
    setLifecycle('validating');
    setError(null);
    try {
      const result = await options.service.submit(request);
      setLifecycle(result.lifecycle);
      setIntent(result.intent ?? null);
      setReceipt(result.receipt ?? null);
      setIdempotencyKey(result.idempotencyKey);
      setError(result.error ?? null);
    } catch (caught) {
      setLifecycle('failed');
      setError(caught instanceof Error ? caught.message : 'Payment checkout failed.');
    } finally {
      setSubmitting(false);
    }
  }, [options.service]);

  const reconcile = useCallback(async () => {
    if (!intent?.intent_id || !idempotencyKey) return;
    setSubmitting(true);
    setLifecycle('timed_out_reconciling');
    try {
      const result = await options.service.reconcile(intent.intent_id, idempotencyKey);
      setLifecycle(result.lifecycle);
      setIntent(result.intent ?? null);
      setReceipt(result.receipt ?? null);
      setError(result.error ?? null);
    } catch (caught) {
      setLifecycle('failed');
      setError(caught instanceof Error ? caught.message : 'Status reconciliation failed.');
    } finally {
      setSubmitting(false);
    }
  }, [options.service, intent?.intent_id, idempotencyKey]);

  const reset = useCallback(() => {
    setLifecycle('idle');
    setIntent(null);
    setReceipt(null);
    setIdempotencyKey(null);
    setError(null);
    setSubmitting(false);
  }, []);

  return {
    lifecycle,
    intent,
    receipt,
    idempotencyKey,
    error,
    submitting,
    submit,
    reconcile,
    reset,
  };
}
