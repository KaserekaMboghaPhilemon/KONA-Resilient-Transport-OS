import crypto from 'crypto';

const GENESIS_ANCHOR = 'GENESIS_BLOCK_ANCHOR_00000000';

export interface IncomingLedgerRow {
  id: number;
  payload: string;
  previous_row_hash: string;
  row_signature: string;
  device_id?: string;
  device_seq?: number;
  envelope_version?: 'ledger-envelope-v1' | 'legacy-v1';
}

export type ReconciliationErrorCode =
  | 'GAP_DETECTED'
  | 'INVALID_SIGNATURE'
  | 'GENESIS_MISMATCH'
  | 'DEVICE_MISMATCH'
  | 'DEVICE_SEQ_GAP'
  | 'DEVICE_SEQ_REPLAY'
  | 'DEVICE_ENVELOPE_INVALID';

export type ReconciliationResult =
  | { success: true; orderedRows: IncomingLedgerRow[] }
  | {
      success: false;
      error: ReconciliationErrorCode;
      failedRowId: number;
    };

export class ServerLedgerReconciler {
  /**
   * Validates an incoming batch of local ledger rows against the expected chain rules.
   */
  public static async verifyIncomingChain(
    rows: IncomingLedgerRow[],
    lastValidServerHash: string | null,
    deviceSecret: string,
    lastDeviceSequence = 0,
  ): Promise<ReconciliationResult> {
    if (rows.length === 0) {
      return { success: true, orderedRows: [] };
    }

    let expectedPreviousHash = lastValidServerHash || GENESIS_ANCHOR;

    const sortedRows = [...rows].sort((a, b) => a.id - b.id);
    let expectedRowId = sortedRows[0].id;
    const versionedRows = sortedRows.filter((row) => row.envelope_version === 'ledger-envelope-v1');
    let deviceId: string | null = null;
    let expectedDeviceSequence = lastDeviceSequence + 1;

    if (versionedRows.length > 0 && versionedRows.length !== sortedRows.length) {
      return {
        success: false,
        error: 'DEVICE_ENVELOPE_INVALID',
        failedRowId: versionedRows[0].id,
      };
    }
    if (versionedRows.length > 0) {
      deviceId = versionedRows[0].device_id?.trim() || '';
      if (!deviceId) {
        return {
          success: false,
          error: 'DEVICE_ENVELOPE_INVALID',
          failedRowId: versionedRows[0].id,
        };
      }
    }

    for (const row of sortedRows) {
      if (row.id !== expectedRowId) {
        return { success: false, error: 'GAP_DETECTED', failedRowId: row.id };
      }

      if (row.previous_row_hash !== expectedPreviousHash) {
        return { success: false, error: 'GENESIS_MISMATCH', failedRowId: row.id };
      }

      if (row.envelope_version === 'ledger-envelope-v1') {
        if (
          !row.device_id?.trim() ||
          row.device_id.trim() !== deviceId
        ) {
          return { success: false, error: 'DEVICE_MISMATCH', failedRowId: row.id };
        }
        if (!Number.isSafeInteger(row.device_seq) || Number(row.device_seq) < 1) {
          return {
            success: false,
            error: 'DEVICE_ENVELOPE_INVALID',
            failedRowId: row.id,
          };
        }
        if (Number(row.device_seq) <= lastDeviceSequence) {
          return {
            success: false,
            error: 'DEVICE_SEQ_REPLAY',
            failedRowId: row.id,
          };
        }
        if (Number(row.device_seq) !== expectedDeviceSequence) {
          const error =
            Number(row.device_seq) > expectedDeviceSequence
              ? 'DEVICE_SEQ_GAP'
              : 'DEVICE_SEQ_REPLAY';
          return { success: false, error, failedRowId: row.id };
        }
        expectedDeviceSequence++;
      } else if (row.envelope_version && row.envelope_version !== 'legacy-v1') {
        return {
          success: false,
          error: 'DEVICE_ENVELOPE_INVALID',
          failedRowId: row.id,
        };
      }

      const compoundBlock = `${row.payload}:${expectedPreviousHash}`;
      const computedSig = crypto
        .createHmac('sha256', deviceSecret)
        .update(compoundBlock)
        .digest('hex')
        .substring(0, 8)
        .toUpperCase();

      if (row.row_signature !== computedSig) {
        return { success: false, error: 'INVALID_SIGNATURE', failedRowId: row.id };
      }

      expectedPreviousHash = row.row_signature;
      expectedRowId++;
    }

    return { success: true, orderedRows: sortedRows };
  }

  public static verifyBatchSignature(
    rows: IncomingLedgerRow[],
    providedSignatureHex: string,
    deviceSecret: string,
    deviceId: string,
  ): boolean {
    const canonical = `${deviceId}:${rows
      .map((row) =>
        `${row.id}:${row.row_signature}:${row.envelope_version ?? 'legacy-v1'}:` +
        `${row.device_id?.trim() ?? ''}:${row.device_seq ?? ''}`,
      )
      .join('|')}`;
    const computed = crypto
      .createHmac('sha256', deviceSecret)
      .update(canonical)
      .digest('hex')
      .toUpperCase();

    return this.timingSafeEqualHex(computed, providedSignatureHex.toUpperCase());
  }

  public static verifyIdempotencyReceipt(
    existing: {
      payload_hash: string;
      device_id: string;
      device_seq: number | string;
    } | undefined,
    incoming: {
      payloadHash: string;
      deviceId: string;
      deviceSeq: number;
    },
  ): { conflict: boolean } {
    if (!existing) {
      return { conflict: false };
    }
    return {
      conflict:
        existing.payload_hash !== incoming.payloadHash ||
        existing.device_id !== incoming.deviceId ||
        Number(existing.device_seq) !== incoming.deviceSeq,
    };
  }

  /**
   * Generates an administrative sweep payload capable of resetting a locked device status.
   */
  public static generateAdminSweepToken(
    adminSecret: string,
    deviceId: string,
    nonce: number,
  ): string {
    const payload = `SWEEP:${deviceId}:${nonce}`;
    return crypto
      .createHmac('sha256', adminSecret)
      .update(payload)
      .digest('hex');
  }

  public static verifyAdminSweepSignature(
    adminSecret: string,
    deviceId: string,
    nonce: number,
    providedSignatureHex: string,
  ): boolean {
    const payload = `AUTH_CLEAR_LOCK:${deviceId}:${nonce}`;
    const expected = crypto
      .createHmac('sha256', adminSecret)
      .update(payload)
      .digest('hex')
      .toUpperCase();

    return this.timingSafeEqualHex(expected, providedSignatureHex.toUpperCase());
  }

  private static timingSafeEqualHex(left: string, right: string): boolean {
    if (left.length !== right.length) {
      return false;
    }

    const leftBuffer = Buffer.from(left, 'utf8');
    const rightBuffer = Buffer.from(right, 'utf8');
    return crypto.timingSafeEqual(leftBuffer, rightBuffer);
  }
}
