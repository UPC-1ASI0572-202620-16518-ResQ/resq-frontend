/**
 * Operational action codes offered in "Record action".
 *
 * The backend (POST /incidents/{id}/actions) accepts any non-empty code of up
 * to 80 characters and stores it upper-cased, so this list is a UI catalogue,
 * not a server enum. ZONE_INSPECTED and AREA_ISOLATED are the codes used by
 * the backend tests; INCIDENT_RELEASED is written by the server itself when an
 * incident is released and is never offered here.
 */
export interface IncidentActionOption {
  code: string;
  label: string;
  hint: string;
  icon: string;
}

export const OTHER_ACTION_CODE = 'OTHER';

export const INCIDENT_ACTION_OPTIONS: readonly IncidentActionOption[] = [
  {
    code: 'ZONE_INSPECTED',
    label: 'Zone inspected on site',
    hint: 'Someone went to the zone and checked the situation in person.',
    icon: 'search',
  },
  {
    code: 'AREA_ISOLATED',
    label: 'Area isolated',
    hint: 'Access to the affected area was restricted.',
    icon: 'block',
  },
  {
    code: 'EVACUATION_STARTED',
    label: 'Evacuation started',
    hint: 'People are leaving the affected zone.',
    icon: 'directions_run',
  },
  {
    code: 'EVACUATION_COMPLETED',
    label: 'Evacuation completed',
    hint: 'Nobody remains in the affected zone.',
    icon: 'groups',
  },
  {
    code: 'VENTILATION_STARTED',
    label: 'Space ventilated',
    hint: 'Doors or windows were opened, or ventilation was turned on.',
    icon: 'air',
  },
  {
    code: 'GAS_SUPPLY_SHUT_OFF',
    label: 'Gas supply shut off',
    hint: 'The gas valve for the zone was closed.',
    icon: 'gas_meter',
  },
  {
    code: 'POWER_SHUT_OFF',
    label: 'Power shut off',
    hint: 'Electrical power to the zone was cut.',
    icon: 'power_off',
  },
  {
    code: 'EMERGENCY_SERVICES_CALLED',
    label: 'Emergency services called',
    hint: 'Firefighters, ambulance or building security were contacted.',
    icon: 'call',
  },
  {
    code: 'SENSOR_CHECKED',
    label: 'Sensor checked',
    hint: 'The ESP32 and its sensors were checked for faults or bad placement.',
    icon: 'memory',
  },
  {
    code: 'FALSE_ALARM_CONFIRMED',
    label: 'False alarm confirmed',
    hint: 'The inspection found no real risk.',
    icon: 'verified',
  },
];

const SYSTEM_ACTION_LABELS: Record<string, string> = {
  INCIDENT_RELEASED: 'Incident released',
};

export function incidentActionLabel(code: string): string {
  const normalized = code.trim().toUpperCase();
  return INCIDENT_ACTION_OPTIONS.find((option) => option.code === normalized)?.label
    ?? SYSTEM_ACTION_LABELS[normalized]
    ?? normalized.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (letter) => letter.toUpperCase());
}

/** Custom codes follow the same shape as the presets: letters, digits and underscores. */
export function normalizeCustomActionCode(value: string): string | undefined {
  const code = value.trim().toUpperCase().replace(/[\s-]+/g, '_');
  return /^[A-Z][A-Z0-9_]{1,79}$/.test(code) ? code : undefined;
}
