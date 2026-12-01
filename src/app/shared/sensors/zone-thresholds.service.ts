import { Inject, Injectable, signal } from '@angular/core';
import { MONITORING_GATEWAY, MonitoringGateway } from '../../features/monitoring/data-access/monitoring.gateway';
import { DetectionRuleRecord } from '../../features/risk-detection/data-access/risk-detection.gateway';

/**
 * Caches zone monitoring profiles (GET /monitoring/zones/{id}/profile) so the
 * sensor widgets can draw the thresholds that the backend actually evaluates.
 */
@Injectable({ providedIn: 'root' })
export class ZoneThresholdsService {
  private readonly profiles = signal<Record<string, DetectionRuleRecord[]>>({});
  private readonly requested = new Map<string, symbol | null>();

  constructor(@Inject(MONITORING_GATEWAY) private readonly monitoring: MonitoringGateway) {}

  rulesFor(zoneId: string | undefined): DetectionRuleRecord[] {
    if (!zoneId) return [];
    this.ensure(zoneId);
    return this.profiles()[zoneId] ?? [];
  }

  invalidate(zoneId: string, rules?: DetectionRuleRecord[]): void {
    if (!zoneId) return;
    if (rules) {
      this.requested.set(zoneId, null);
      this.profiles.update((current) => ({ ...current, [zoneId]: [...rules] }));
      return;
    }
    this.requested.delete(zoneId);
    this.profiles.update((current) => {
      const next = { ...current };
      delete next[zoneId];
      return next;
    });
  }

  private ensure(zoneId: string): void {
    if (this.requested.has(zoneId)) return;
    const request = Symbol();
    this.requested.set(zoneId, request);
    queueMicrotask(() => {
      if (this.requested.get(zoneId) !== request) return;
      this.monitoring.getZoneProfile(zoneId).subscribe({
        next: (profile) => {
          if (this.requested.get(zoneId) !== request) return;
          this.invalidate(zoneId, profile.rules);
        },
        error: () => {
          if (this.requested.get(zoneId) !== request) return;
          this.invalidate(zoneId, []);
        },
      });
    });
  }
}
