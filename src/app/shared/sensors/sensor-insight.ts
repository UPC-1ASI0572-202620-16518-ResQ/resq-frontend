import { MonitoringMeasurement } from '../../features/monitoring/data-access/monitoring.gateway';
import { DetectionRuleRecord } from '../../features/risk-detection/data-access/risk-detection.gateway';

/**
 * Presentation helpers that turn raw Monitoring measurements into
 * something a non-technical operator can read: a level, a freshness
 * state, a threshold source and a plain-language interpretation.
 *
 * Nothing here invents data: every value comes from a measurement,
 * a zone monitoring profile or the firmware reference constants.
 */

export type SensorLevel =
  | 'normal'
  | 'warning'
  | 'critical'
  | 'unknown';

export type DataFreshness =
  | 'live'
  | 'stale'
  | 'none';

export type ThresholdSource =
  | 'ZONE_PROFILE'
  | 'FIRMWARE_REFERENCE'
  | 'NONE';

export interface SensorThresholds {
  warning?: number;
  critical?: number;
  source: ThresholdSource;
}

export const SENSOR_VARIABLES = [
  'TEMPERATURE_C',
  'HUMIDITY',
  'GAS_ADC',
  'MOTION',
  'WIFI_RSSI',
] as const;

export type SensorVariable = typeof SENSOR_VARIABLES[number];

/** ESP32 ADC is 12-bit: raw MQ-2 readings range from 0 to 4095. */
export const GAS_ADC_MAX = 4095;

/**
 * Reference values compiled into the ResQ firmware (resq-firmware/sketch/ResQConfig.h).
 * They are only used when the zone has no monitoring profile rule for the variable,
 * and the UI always labels them as a firmware reference.
 */
const FIRMWARE_REFERENCE: Partial<Record<string, { warning: number; critical: number }>> = {
  GAS_ADC: { warning: 1400, critical: 2500 },
  TEMPERATURE_C: { warning: 40, critical: 50 },
  HUMIDITY: { warning: 90, critical: 95 },
};

/** Readings older than this are shown as stale instead of live. */
export const LIVE_WINDOW_MS = 120_000;

export function normalizeVariable(value: string): string {
  return value.trim().toUpperCase();
}

export function thresholdsFor(
  variableType: string,
  rules: readonly DetectionRuleRecord[] = [],
): SensorThresholds {
  const variable = normalizeVariable(variableType);
  const matching = rules.filter((rule) =>
    rule.status === 'ACTIVE'
    && normalizeVariable(rule.condition.variableType) === variable
    && rule.condition.operator.startsWith('GREATER')
    && normalizeVariable(rule.severityCode) !== 'INFO');

  if (matching.length) {
    const critical = matching.filter((rule) => isCriticalSeverity(rule.severityCode));
    const warning = matching.filter((rule) => !isCriticalSeverity(rule.severityCode));
    return {
      warning: warning.length ? Math.min(...warning.map((rule) => rule.condition.threshold)) : undefined,
      critical: critical.length ? Math.min(...critical.map((rule) => rule.condition.threshold)) : undefined,
      source: 'ZONE_PROFILE',
    };
  }

  const reference = FIRMWARE_REFERENCE[variable];
  return reference
    ? { ...reference, source: 'FIRMWARE_REFERENCE' }
    : { source: 'NONE' };
}

export function levelFor(value: number | null | undefined, thresholds: SensorThresholds): SensorLevel {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'unknown';
  if (thresholds.critical !== undefined && value >= thresholds.critical) return 'critical';
  if (thresholds.warning !== undefined && value >= thresholds.warning) return 'warning';
  return 'normal';
}

export function freshnessOf(measuredAt: Date | undefined, now = Date.now()): DataFreshness {
  if (!measuredAt || !Number.isFinite(measuredAt.getTime())) return 'none';
  return now - measuredAt.getTime() <= LIVE_WINDOW_MS ? 'live' : 'stale';
}

export function relativeTime(date: Date | undefined, now = Date.now()): string {
  if (!date || !Number.isFinite(date.getTime())) return 'never';
  const seconds = Math.max(0, Math.round((now - date.getTime()) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} d ago`;
}

export interface SignalQuality {
  bars: 0 | 1 | 2 | 3 | 4;
  label: 'Excellent' | 'Good' | 'Fair' | 'Weak' | 'Very weak' | 'No reading';
}

export function signalQuality(rssi: number | null | undefined): SignalQuality {
  if (rssi === null || rssi === undefined || !Number.isFinite(rssi)) return { bars: 0, label: 'No reading' };
  if (rssi >= -55) return { bars: 4, label: 'Excellent' };
  if (rssi >= -67) return { bars: 3, label: 'Good' };
  if (rssi >= -75) return { bars: 2, label: 'Fair' };
  if (rssi >= -85) return { bars: 1, label: 'Weak' };
  return { bars: 0, label: 'Very weak' };
}

export function latestByVariable(
  measurements: readonly MonitoringMeasurement[],
): Map<string, MonitoringMeasurement> {
  const latest = new Map<string, MonitoringMeasurement>();
  for (const measurement of measurements) {
    const variable = normalizeVariable(measurement.variableType);
    const current = latest.get(variable);
    if (!current || measurement.measuredAt.getTime() > current.measuredAt.getTime()) {
      latest.set(variable, measurement);
    }
  }
  return latest;
}

export function seriesFor(
  measurements: readonly MonitoringMeasurement[],
  variableType: string,
  from?: Date,
): MonitoringMeasurement[] {
  const variable = normalizeVariable(variableType);
  return measurements
    .filter((item) => normalizeVariable(item.variableType) === variable && (!from || item.measuredAt >= from))
    .sort((a, b) => a.measuredAt.getTime() - b.measuredAt.getTime());
}

/** Plain-language interpretation of a level for each variable. */
export function interpretation(variableType: string, level: SensorLevel): string {
  const variable = normalizeVariable(variableType);
  if (level === 'unknown') return 'No reading available yet';
  const texts: Partial<Record<string, Record<Exclude<SensorLevel, 'unknown'>, string>>> = {
    TEMPERATURE_C: {
      normal: 'Temperature within the expected range',
      warning: 'Temperature above the caution threshold',
      critical: 'Temperature above the danger threshold',
    },
    HUMIDITY: {
      normal: 'Humidity within the expected range',
      warning: 'Humidity above the caution threshold',
      critical: 'Humidity above the danger threshold',
    },
    GAS_ADC: {
      normal: 'Gas/smoke concentration at baseline',
      warning: 'Gas/smoke concentration rising',
      critical: 'High gas/smoke concentration',
    },
  };
  return texts[variable]?.[level] ?? (level === 'normal' ? 'Within range' : 'Needs attention');
}

function isCriticalSeverity(code: string): boolean {
  const normalized = normalizeVariable(code);
  return normalized.includes('CRIT') || normalized.includes('HIGH') || normalized.includes('DANGER');
}
