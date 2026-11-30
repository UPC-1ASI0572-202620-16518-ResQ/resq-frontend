import { buildEsp32Registration, normalizeThingSpeakChannel, suggestEsp32Code } from './esp32-registration';

describe('ESP32 registration template', () => {
  it('sends one device with the exact ThingSpeak measurement contract', () => {
    expect(buildEsp32Registration(' Nodo ', ' ESP32_A ', 'building', 'zone', '12345')).toEqual({
      name: 'Nodo',
      deviceCode: 'ESP32_A',
      specifications: { manufacturer: 'Espressif', model: 'ESP32' },
      assignment: { buildingId: 'building', zoneId: 'zone' },
      externalReference: { sourceSystem: 'thingspeak', externalDeviceId: '12345' },
      capabilities: [
        { code: 'TEMPERATURE_C', kind: 'measurement', unit: 'C' },
        { code: 'HUMIDITY', kind: 'measurement', unit: 'PERCENT' },
        { code: 'GAS_ADC', kind: 'measurement', unit: 'ADC' },
        { code: 'MOTION', kind: 'measurement', unit: 'BOOLEAN' },
        { code: 'WIFI_RSSI', kind: 'measurement', unit: 'DBM' },
        { code: 'ALERT_FLAG', kind: 'measurement', unit: 'BOOLEAN' },
      ],
    });
  });

  it.each(['', '0', '000', '-5', '1.5', '1e6', 'https://thingspeak.com/15', '9223372036854775808'])(
    'rejects invalid channel %j',
    value => expect(normalizeThingSpeakChannel(value)).toBeUndefined(),
  );

  it('preserves large valid IDs exactly and canonicalizes leading zeros', () => {
    expect(normalizeThingSpeakChannel(' 00012345 ')).toBe('12345');
    expect(normalizeThingSpeakChannel('9223372036854775807')).toBe('9223372036854775807');
  });

  it('suggests a valid ASCII code based on the zone', () => {
    expect(suggestEsp32Code('Área de máquinas', 'ab12')).toBe('ESP32_AREA_DE_MAQUINAS_AB12');
    expect(suggestEsp32Code('P'.repeat(120), 'ab12')).toMatch(/^[A-Z0-9_]{1,64}$/);
  });
});
