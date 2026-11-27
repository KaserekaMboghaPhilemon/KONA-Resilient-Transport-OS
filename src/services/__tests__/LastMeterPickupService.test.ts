import base45 from 'base45';
import {
  BLE_HOMING_GATE_METERS,
  BLE_LOW_BATTERY_CUTOFF_PERCENT,
  BLE_SCAN_ACTIVE_DURATION_MS,
  BLE_SCAN_MAX_CYCLES,
  BLE_SCAN_MAX_TOTAL_DURATION_MS,
  BLE_SCAN_PAUSE_INTERVAL_MS,
  getBleScanPolicy,
  getUnmappedPickupGuidance,
  classifyBleRssi,
  formatPickupCues,
  isValidPickupAnchor,
  runBoundedBleHomingScan,
  validatePickupAnchor,
} from '../LastMeterPickupService';

describe('LastMeterPickupService', () => {
  describe('H3 pickup anchors and accuracy fallback', () => {
    it.each([
      ['8c28308280f1fff', 12],
      ['8d28308280f1fff', 13],
    ])('accepts a structurally valid resolution-%s anchor', (cell, resolution) => {
      expect(isValidPickupAnchor(cell, resolution)).toBe(true);
      expect(() => validatePickupAnchor({ cell, resolution })).not.toThrow();
    });

    it.each([
      ['8d28308280f1fff', 12],
      ['8c28308280f1fff', 13],
      ['8928308280fffff', 9],
      ['not-an-h3-cell', 12],
      ['8c28308280f1ff', 12],
    ])('rejects invalid H3 cell/resolution combinations %s/%s', (cell, resolution) => {
      expect(isValidPickupAnchor(cell, resolution)).toBe(false);
      expect(() => validatePickupAnchor({ cell, resolution })).toThrow(TypeError);
    });

    it('uses accuracy bands to select explicit unmapped-pickup guidance', () => {
      expect(
        getUnmappedPickupGuidance({
          has_coordinates: true,
          accuracy_meters: 8,
        }).status,
      ).toBe('gps_high_accuracy');
      expect(
        getUnmappedPickupGuidance({
          has_coordinates: true,
          accuracy_meters: 30,
        }).status,
      ).toBe('gps_limited_accuracy');
      expect(
        getUnmappedPickupGuidance({
          has_coordinates: true,
          accuracy_meters: 15,
        }).status,
      ).toBe('gps_high_accuracy');
      expect(
        getUnmappedPickupGuidance({
          has_coordinates: true,
          accuracy_meters: 50,
        }).status,
      ).toBe('gps_limited_accuracy');
      expect(
        getUnmappedPickupGuidance({
          has_coordinates: true,
          accuracy_meters: 90,
          pickup_anchor: { cell: '8c28308280f1fff', resolution: 12 },
        }),
      ).toMatchObject({
        status: 'h3_anchor_fallback',
        pickup_anchor_h3_res: 12,
      });
    });

    it('requests a landmark when GPS and a usable H3 anchor are unavailable', () => {
      expect(
        getUnmappedPickupGuidance({
          has_coordinates: false,
          pickup_anchor: { cell: '8928308280fffff', resolution: 9 },
        }),
      ).toMatchObject({
        status: 'landmark_required',
        guidance: expect.stringContaining('share a landmark'),
        pickup_anchor_h3_cell: null,
      });
    });

    it('does not claim high accuracy when accuracy metadata is absent', () => {
      expect(
        getUnmappedPickupGuidance({ has_coordinates: true }),
      ).toMatchObject({
        status: 'gps_accuracy_unknown',
        accuracy_meters: null,
      });
    });
  });

  describe('BLE RSSI proximity bands', () => {
    it.each([
      [-45, '<2m'],
      [-50, '<2m'],
      [-60, '~5m'],
      [-65, '~5m'],
      [-75, '~15m'],
      [-82, '~15m'],
      [-90, 'out_of_range'],
    ] as const)('maps RSSI %s dBm to %s', (rssi, band) => {
      expect(classifyBleRssi(rssi)).toBe(band);
    });

    it.each([-128, 1, Number.NaN])('rejects invalid RSSI %s', (rssi) => {
      expect(() => classifyBleRssi(rssi)).toThrow(RangeError);
    });
  });

  describe('battery-safe BLE scan policy', () => {
    it('enables bounded scanning only inside the active 50-meter homing gate', () => {
      const policy = getBleScanPolicy({
        ble_homing_active: true,
        pickup_distance_meters: BLE_HOMING_GATE_METERS - 0.1,
        battery_percent: 50,
      });

      expect(policy).toMatchObject({
        enabled: true,
        active_scan_duration_ms: BLE_SCAN_ACTIVE_DURATION_MS,
        pause_interval_ms: BLE_SCAN_PAUSE_INTERVAL_MS,
        max_scan_cycles: BLE_SCAN_MAX_CYCLES,
        max_total_duration_ms: BLE_SCAN_MAX_TOTAL_DURATION_MS,
        duty_cycle_percent: 30,
        disabled_reason: null,
      });
      expect(
        getBleScanPolicy({
          ble_homing_active: true,
          pickup_distance_meters: BLE_HOMING_GATE_METERS,
          battery_percent: 50,
        }).enabled,
      ).toBe(false);
      expect(
        getBleScanPolicy({
          ble_homing_active: false,
          pickup_distance_meters: 10,
          battery_percent: 50,
        }).enabled,
      ).toBe(false);
    });

    it('disables scanning below the low-battery cutoff and enables it at the cutoff', () => {
      const input = {
        ble_homing_active: true,
        pickup_distance_meters: 10,
      };
      expect(
        getBleScanPolicy({
          ...input,
          battery_percent: BLE_LOW_BATTERY_CUTOFF_PERCENT - 1,
        }).enabled,
      ).toBe(false);
      expect(
        getBleScanPolicy({
          ...input,
          battery_percent: BLE_LOW_BATTERY_CUTOFF_PERCENT,
        }).enabled,
      ).toBe(true);
      expect(
        getBleScanPolicy({
          ble_homing_active: true,
          pickup_distance_meters: 10,
        }).enabled,
      ).toBe(false);
      expect(
        getBleScanPolicy({
          ble_homing_active: true,
          pickup_distance_meters: 10,
        }).disabled_reason,
      ).toBe('battery_unknown');
    });

    it('rejects invalid scan inputs rather than widening scan bounds', () => {
      expect(() =>
        getBleScanPolicy({
          ble_homing_active: true,
          pickup_distance_meters: -1,
        }),
      ).toThrow(RangeError);
      expect(() =>
        getBleScanPolicy({
          ble_homing_active: true,
          pickup_distance_meters: 10,
          battery_percent: 101,
        }),
      ).toThrow(RangeError);
    });

    it('does not call the scanner outside the homing gate', async () => {
      const scanner = {
        scan: jest.fn().mockResolvedValue(-45),
        stop: jest.fn(),
      };

      const result = await runBoundedBleHomingScan(
        {
          ble_homing_active: true,
          pickup_distance_meters: BLE_HOMING_GATE_METERS,
          battery_percent: 50,
        },
        scanner,
      );

      expect(result.cycles_run).toBe(0);
      expect(scanner.scan).not.toHaveBeenCalled();
    });

    it('aborts and stops a scan when its active window times out', async () => {
      jest.useFakeTimers();
      try {
        let scanSignal: AbortSignal | undefined;
        const scanner = {
          scan: jest.fn((signal: AbortSignal) => {
            scanSignal = signal;
            return new Promise<number | null>(() => undefined);
          }),
          stop: jest.fn(),
        };
        const resultPromise = runBoundedBleHomingScan(
          {
            ble_homing_active: true,
            pickup_distance_meters: 10,
            battery_percent: 50,
          },
          scanner,
        );
        await Promise.resolve();
        await jest.advanceTimersByTimeAsync(BLE_SCAN_ACTIVE_DURATION_MS);

        await expect(resultPromise).resolves.toMatchObject({
          cycles_run: 1,
          timed_out: true,
          proximity_band: 'out_of_range',
        });
        expect(scanSignal?.aborted).toBe(true);
        expect(scanner.stop).toHaveBeenCalledTimes(1);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('compact landmark and voice cues', () => {
    it('formats app, SMS/Base45, and USSD cues without changing existing wire envelopes', () => {
      const cues = formatPickupCues({
        pickup_landmark: '  Near the   blue clinic ',
        voice_cue_code: 'TURN_LEFT',
        voice_cue_text: 'Turn left at the clinic',
      });

      expect(cues.app).toEqual({
        pickup_landmark: 'Near the blue clinic',
        voice_cue_code: 'TURN_LEFT',
        voice_cue_text: 'Turn left at the clinic',
      });
      expect(cues.sms).toBe('L:Near the blue clinic V:TURN_LEFT');
      expect(base45.decode(cues.base45).toString('utf8')).toBe(cues.sms);
      expect(cues.base45.length).toBeLessThan(160);
      expect(cues.ussd).toBe('LANDMARK Near the blue clinic | CUE TURN_LEFT');
    });

    it('strips control characters, bounds compact fields, and handles absent cues', () => {
      const cues = formatPickupCues({
        pickup_landmark: `${'A'.repeat(50)}\nB`,
        voice_cue_text: '  Turn\r\n right  ',
      });

      expect(cues.app.pickup_landmark).toBe('A'.repeat(40));
      expect(cues.app.voice_cue_text).toBe('Turn right');
      expect(cues.sms).toBe(`L:${'A'.repeat(40)} V:Turn right`);
      expect(formatPickupCues({}).sms).toBe('');
      expect(formatPickupCues({}).base45).toBe('');
      expect(formatPickupCues({}).ussd).toBe('');
    });
  });
});
