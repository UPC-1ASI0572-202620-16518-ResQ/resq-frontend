import type { ExternalDeviceReferenceResourceDto, RegisterDeviceResourceDto } from '../../devices/data-access/device.dto';
import type { DeviceCatalogRecord } from '../../devices/data-access/device.gateway';

export const ESP32_SPECIFICATIONS = { manufacturer: 'Espressif', model: 'ESP32' } as const;
export const ESP32_CAPABILITIES = [
  { code: 'TEMPERATURE_C', kind: 'measurement', unit: 'C' },
  { code: 'HUMIDITY', kind: 'measurement', unit: 'PERCENT' },
  { code: 'GAS_ADC', kind: 'measurement', unit: 'ADC' },
  { code: 'MOTION', kind: 'measurement', unit: 'BOOLEAN' },
  { code: 'WIFI_RSSI', kind: 'measurement', unit: 'DBM' },
  { code: 'ALERT_FLAG', kind: 'measurement', unit: 'BOOLEAN' },
] as const;

export function normalizeThingSpeakChannel(value: string): string | undefined {
  const digits = value.trim();
  if (!/^\d{1,120}$/.test(digits)) return undefined;
  const channel = digits.replace(/^0+/, '');
  const maximum = '9223372036854775807'; // ThingSpeakOptions.ChannelId is an Int64.
  return channel && (channel.length < maximum.length ||
    (channel.length === maximum.length && channel <= maximum)) ? channel : undefined;
}

export function suggestEsp32Code(zone: string, suffix: string): string {
  const slug = zone.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  return ['ESP32', slug, suffix.toUpperCase()].filter(Boolean).join('_');
}

export function buildEsp32Registration(
  name: string, code: string, buildingId: string, zoneId: string, channel: string,
): RegisterDeviceResourceDto & { externalReference: ExternalDeviceReferenceResourceDto } {
  return {
    name: name.trim(),
    deviceCode: code.trim(),
    specifications: { ...ESP32_SPECIFICATIONS },
    assignment: { buildingId, zoneId },
    externalReference: { sourceSystem: 'thingspeak', externalDeviceId: channel },
    capabilities: ESP32_CAPABILITIES.map(capability => ({ ...capability })),
  };
}

export function isCompatibleEsp32(device: Pick<DeviceCatalogRecord, 'externalReference' | 'capabilities'>): boolean {
  return device.externalReference?.sourceSystem.toLowerCase() === 'thingspeak' &&
    ESP32_CAPABILITIES.every(expected => device.capabilities.some(actual =>
      actual.code.toUpperCase() === expected.code && actual.kind === 'MEASUREMENT' &&
      actual.unit?.toUpperCase() === expected.unit));
}
