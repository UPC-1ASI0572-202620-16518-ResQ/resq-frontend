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
  private readonly requested = new Set<string>();

  constructor(@Inject(MONITORING_GATEWAY) private readonly monitoring: MonitoringGateway) {}

  rulesFor(zoneId: string | undefined): DetectionRuleRecord[] {
    if (!zoneId) return [];
    this.ensure(zoneId);
    return this.profiles()[zoneId] ?? [];
  }

  invalidate(zoneId: string, rules?: DetectionRuleRecord[]): void {
    if (!zoneId) return;
    if (rules) {
      this.requested.add(zoneId);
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
    this.requested.add(zoneId);
    queueMicrotask(() => {
      this.monitoring.getZoneProfile(zoneId).subscribe({
        next: (profile) => this.profiles.update((current) => ({ ...current, [zoneId]: profile.rules ?? [] })),
        error: () => this.profiles.update((current) => ({ ...current, [zoneId]: [] })),
      });
    });
  }
}
