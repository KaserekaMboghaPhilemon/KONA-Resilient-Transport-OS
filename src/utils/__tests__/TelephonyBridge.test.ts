import {
  base45Decode,
  decodeSMSToAction,
  encodeActionToSMS,
  encodeQueuedActionToSMS,
  utf8Decode,
} from '../TelephonyBridge';

describe('TelephonyBridge mileage deduction compatibility', () => {
  const orderId = '123e4567-e89b-42d3-a456-426614174001';

  it('round-trips compact MileageDeduction fields within the single-frame limit', () => {
    const wire = encodeActionToSMS(orderId, 'mileage_deduction', {
      actual_km: '12.375',
      phase: 'progress',
      ignored_internal_field: 'not sent over SMS',
    });

    expect(wire.length).toBeLessThanOrEqual(160);
    expect(decodeSMSToAction(wire)).toEqual({
      order_id: orderId,
      action_type: 'mileage_deduction',
      payload: { actual_km: '12.375', phase: 'progress' },
    });
  });

  it('preserves Sprint 22 metadata in queued Base45 SMS envelopes', () => {
    const wire = encodeQueuedActionToSMS(
      'mileage-idempotency-key',
      orderId,
      'mileage_deduction',
      { actual_km: '4.125', phase: 'complete' },
      'device-17',
      9,
      'ledger-envelope-v1',
    );
    const decoded = JSON.parse(utf8Decode(base45Decode(wire))) as Record<string, unknown>;

    expect(decoded).toEqual({
      idempotency_key: 'mileage-idempotency-key',
      action_type: 'MILEAGE_DEDUCTION',
      payload: { actual_km: '4.125', phase: 'complete', order_id: orderId },
      device_id: 'device-17',
      device_seq: 9,
      envelope_version: 'ledger-envelope-v1',
    });
  });

  it('keeps the legacy queued action envelope unchanged when no device metadata is supplied', () => {
    const wire = encodeQueuedActionToSMS(
      'legacy-key',
      orderId,
      'booking_reversal',
      { reversal_reason: 'timeout' },
    );
    const decoded = JSON.parse(utf8Decode(base45Decode(wire))) as Record<string, unknown>;

    expect(decoded).toEqual({
      idempotency_key: 'legacy-key',
      action_type: 'BOOKING_REVERSAL',
      payload: { reversal_reason: 'timeout', order_id: orderId },
    });
  });
});
