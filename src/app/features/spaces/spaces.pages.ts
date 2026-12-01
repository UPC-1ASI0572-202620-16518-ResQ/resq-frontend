import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  Injector,
  OnInit,
  computed,
  signal,
  viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatIconModule } from '@angular/material/icon';
import {
  SensitivityLevel,
  Space,
  SpaceThresholds,
} from '../../core/models/resq.models';
import { SpaceService } from '../../core/services/data.services';
import { BuildingStoreService } from '../../core/services/building-store.service';
import { SensorHistoryComponent } from '../../shared/ui/sensor-history.component';
import { ResponseActivityComponent } from '../../shared/ui/response-activity.component';
import {
  capabilityCategory,
  capabilityDefinition,
  sensorDefinitions,
} from '../../core/models/device-domain';
import { StatusBadgeComponent } from '../../shared/ui/ui.components';
import { AlertWorkspaceFacade } from '../alerts/alert-workspace.facade';
import {
  ComparisonOperator,
  DetectionRuleRecord,
} from '../risk-detection/data-access/risk-detection.gateway';
import {
  MONITORING_GATEWAY,
  MonitoringGateway,
  ZoneMonitoringRuleInput,
} from '../monitoring/data-access/monitoring.gateway';
import {
  DEVICE_GATEWAY,
  DeviceCatalogRecord,
  DeviceGateway,
} from '../devices/data-access/device.gateway';
import { LanguageService } from '../../core/services/language.service';
import { capabilityLabel } from '../../shared/presentation/domain-labels';
import { ZoneThresholdsService } from '../../shared/sensors/zone-thresholds.service';

@Component({
  selector: 'resq-spaces-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, MatIconModule, StatusBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="filters">
      <label class="search"
        ><mat-icon>search</mat-icon
        ><input
          [(ngModel)]="query"
          (ngModelChange)="apply()"
          placeholder="Search rooms or spaces..." /></label
      ><select [(ngModel)]="building" (ngModelChange)="apply()">
        <option value="">All buildings</option>
        @for (item of buildings(); track item.id) {
          <option [value]="item.id">{{ item.name }}</option>
        }</select
      ><select [(ngModel)]="type" (ngModelChange)="apply()">
        <option value="">All types</option>
        @for (item of types; track item) {
          <option>{{ item }}</option>
        }</select
      ><select [(ngModel)]="risk" (ngModelChange)="apply()">
        <option value="">All risk levels</option>
        <option>Normal</option>
        <option>Warning</option>
        <option>Critical</option>
        <option>Offline</option>
      </select>
      <div class="views">
        <button
          aria-label="Card view"
          [class.active]="view() === 'cards'"
          (click)="view.set('cards')"
        >
          <mat-icon>grid_view</mat-icon></button
        ><button
          aria-label="Table view"
          [class.active]="view() === 'table'"
          (click)="view.set('table')"
        >
          <mat-icon>table_rows</mat-icon>
        </button>
      </div>
    </div>
    <div class="result-count">
      <b>{{ filtered().length }} spaces</b><span>Data from the ResQ API</span>
    </div>
    @if (view() === 'cards') {
      <div class="space-grid">
        @for (space of filtered(); track space.id) {
          <a [routerLink]="'/spaces/' + space.id"
            ><div class="card-head">
              <span class="type-icon">{{ icon(space) }}</span
              ><resq-status-badge [status]="space.hasLiveData ? space.status : 'NoData'" [label]="space.hasLiveData ? '' : 'No data'" />
            </div>
            <h3>{{ space.name }}</h3>
            <p>Room {{ space.roomNumber || '—' }} · {{ space.configurationPersisted ? space.type : 'Not set' }}</p>
            <div class="location">
              ▥ {{ buildingName(space.buildingId) }} <span>›</span> {{ floorName(space.floorId) }}
            </div>
            <div class="space-stats">
              <span
                ><b>{{ space.devices.length }}</b
                >Devices</span
              ><span
                ><b>{{ space.configurationPersisted ? space.sensitivity : 'Not set' }}</b
                >Sensitivity</span
              ><span
                ><b>{{ alertCount(space.id) }}</b
                >Alerts</span
              >
            </div>
            <footer>Open space details <span>→</span></footer></a
          >
        }
      </div>
    } @else {
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Space</th>
              <th>Type</th>
              <th>Building</th>
              <th>Floor</th>
              <th>Sensitivity</th>
              <th>Risk</th>
              <th>Devices</th>
              <th>Alerts</th>
            </tr>
          </thead>
          <tbody>
            @for (space of filtered(); track space.id) {
              <tr [routerLink]="'/spaces/' + space.id">
                <td>
                  <b>{{ space.name }}</b
                  ><small>Room {{ space.roomNumber }}</small>
                </td>
                <td>{{ space.configurationPersisted ? space.type : 'Not set' }}</td>
                <td>{{ buildingName(space.buildingId) }}</td>
                <td>{{ floorName(space.floorId) }}</td>
                <td>{{ space.configurationPersisted ? space.sensitivity : 'Not set' }}</td>
                <td><resq-status-badge [status]="space.hasLiveData ? space.status : 'NoData'" [label]="space.hasLiveData ? '' : 'No data'" /></td>
                <td>{{ space.devices.length }}</td>
                <td>{{ alertCount(space.id) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
  styleUrl: './spaces.pages.scss',
})
export class SpacesPage {
  private readonly store = inject(BuildingStoreService);
  private readonly alertWorkspace = inject(AlertWorkspaceFacade);
  readonly alertItems = this.alertWorkspace.rows;
  readonly buildings = this.store.buildings;
  readonly types = [
    'Laboratory',
    'Classroom',
    'Office',
    'ServerRoom',
    'Storage',
    'Hallway',
    'Stairs',
    'Restroom',
  ];
  private readonly filterRevision = signal(0);
  readonly filtered = computed(() => {
    this.filterRevision();
    const q = this.query.toLowerCase();
    return this.store.spaces().filter((space) =>
      (!q || `${space.name} ${space.roomNumber}`.toLowerCase().includes(q)) &&
      (!this.building || space.buildingId === this.building) &&
      (!this.type || space.type === this.type) &&
      (!this.risk || space.status === this.risk),
    );
  });
  readonly view = signal<'cards' | 'table'>('cards');
  query = '';
  building = '';
  type = '';
  risk = '';
  constructor() {
    this.alertWorkspace.loadAlerts().subscribe();
  }
  apply(): void {
    this.filterRevision.update((revision) => revision + 1);
  }
  icon(space: Space): string {
    return space.type === 'Laboratory'
      ? '⚗'
      : space.type === 'ServerRoom'
        ? '▤'
        : space.type === 'Classroom'
          ? '▥'
          : space.type === 'Restroom'
            ? 'WC'
            : space.type === 'Stairs'
              ? '≋'
              : '⌂';
  }
  buildingName(id: string) {
    return this.store.getBuilding(id)?.name ?? '—';
  }
  floorName(id: string) {
    return this.store.getFloorById(id)?.name ?? '—';
  }
  alertCount(id: string) {
    return this.alertItems().filter((a) => a.location.zoneId === id).length;
  }
}

@Component({
  selector: 'resq-space-detail',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    RouterLink,
    MatIconModule,
    StatusBadgeComponent,
    ResponseActivityComponent,
    SensorHistoryComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (space()) {
      <div class="detail-head">
        <div>
          <a routerLink="/spaces"><mat-icon>arrow_back</mat-icon>Spaces</a>
          <div class="title">
            <span><mat-icon>grid_view</mat-icon></span>
            <div>
              <h2>{{ space()!.name }}</h2>
              <p>Room {{ space()!.roomNumber }} · {{ buildingName() }} · {{ floorName() }}</p>
            </div>
          </div>
        </div>
        <resq-status-badge [status]="space()!.status" />
      </div>
      <nav class="tabs">
        <button [class.active]="tab() === 'Overview'" (click)="tab.set('Overview')">
          <mat-icon>dashboard</mat-icon>Overview</button
        ><button [class.active]="tab() === 'Devices'" (click)="tab.set('Devices')">
          <mat-icon>sensors</mat-icon>Devices</button
        ><button [class.active]="tab() === 'Alerts'" (click)="tab.set('Alerts')">
          <mat-icon>warning_amber</mat-icon>Alerts</button
        ><button
          [class.active]="tab() === 'Monitoring Configuration'"
          (click)="tab.set('Monitoring Configuration')"
        >
          <mat-icon>tune</mat-icon>Monitoring Configuration</button
        ><button [class.active]="tab() === 'History'" (click)="tab.set('History')">
          <mat-icon>history</mat-icon>History
        </button>
      </nav>
      @if (tab() === 'Overview') {
        <div class="overview-grid">
          <article>
            <h3>Current Conditions</h3>
            <div class="reading-grid">
              @for (device of sensors(); track device.id) {
                <div>
                  <span>{{ device.type }}</span>
                  @if (device.readings.at(-1); as reading) {
                    <b>{{ reading.value }} {{ reading.unit }}</b>
                  } @else {
                    <span>No current reading</span>
                  }
                  <resq-status-badge [status]="device.status" />
                </div>
              }
            </div>
            <h3>Environmental History</h3>
            <resq-sensor-history [devices]="space()!.devices" />
          </article>
          <aside>
            <h3>Space information</h3>
            <dl>
              <dt>Room</dt>
              <dd>{{ space()!.roomNumber }}</dd>
              <dt>Type</dt>
              <dd>{{ space()!.configurationPersisted ? space()!.type : 'Not set' }}</dd>
              <dt>Sensitivity</dt>
              <dd>{{ space()!.configurationPersisted ? space()!.sensitivity : 'Not set' }}</dd>
              <dt>Devices</dt>
              <dd>{{ space()!.devices.length }}</dd>
              <dt>Risk status</dt>
              <dd><resq-status-badge [status]="space()!.hasLiveData ? space()!.status : 'NoData'" [label]="space()!.hasLiveData ? '' : 'No data'" /></dd>
            </dl>
          </aside>
        </div>
      }
      @if (tab() === 'Devices') {
        <div class="device-groups">
          <section>
            <h3><mat-icon>sensors</mat-icon>Sensores</h3>
            <div class="list-panel">
              @for (device of sensors(); track device.id) {
                <a [routerLink]="'/devices/' + device.id"
                  ><span><mat-icon>sensors</mat-icon></span>
                  <div>
                    <b>{{ device.displayName || device.name }}</b
                    ><small>{{ device.code }} · {{ device.type }}</small>
                  </div>
                  <resq-status-badge [status]="device.status" /><mat-icon
                    >chevron_right</mat-icon
                  ></a
                >
              }
            </div>
          </section>
          <section>
            <h3><mat-icon>bolt</mat-icon>Actuadores</h3>
            <div class="list-panel actuator-list">
              @for (item of actuators(); track item.code) {
                <div>
                  <span
                    ><mat-icon>{{ item.icon }}</mat-icon></span
                  >
                  <div>
                    <b>{{ item.name }}</b
                    ><small>{{ item.description }}</small>
                  </div>
                  <resq-status-badge [status]="item.state" />
                </div>
              }
            </div>
          </section>
          <section>
            <h3><mat-icon>display_settings</mat-icon>Visualización local</h3>
            <div class="list-panel actuator-list">
              @for (item of displays(); track item.code) {
                <div>
                  <span><mat-icon>display_settings</mat-icon></span>
                  <div>
                    <b>{{ item.name }}</b
                    ><small>{{ item.description }}</small>
                  </div>
                  <resq-status-badge [status]="item.state" />
                </div>
              }
            </div>
          </section>
        </div>
        <resq-response-activity [spaceId]="space()!.id" />
      }
      @if (tab() === 'Alerts') {
        <div class="list-panel">
          @for (alert of alerts(); track alert.id) {
            <a [routerLink]="'/alerts/' + alert.id"
              ><span><mat-icon>warning_amber</mat-icon></span>
              <div>
                <b>{{ alert.title }}</b
                ><small>{{ alert.riskTypeLabel }} · {{ alert.description }}</small>
              </div>
              <resq-status-badge [status]="alert.severity" /><mat-icon>chevron_right</mat-icon></a
            >
          }
        </div>
      }
      @if (tab() === 'Monitoring Configuration') {
        <section class="config rules-config">
          <div class="config-intro">
            <div>
              <h3>Zone Monitoring Profile</h3>
              <p>{{ profileSource() === 'ZONE_OVERRIDE'
                ? 'Zone-specific rules active for ' + space()!.name + ' (ZONE_OVERRIDE).'
                : 'Global fallback rules active for ' + space()!.name + ' (GLOBAL_FALLBACK).' }}</p>
            </div>
            <button type="button" [disabled]="ruleBusy() || rulesLoading() || !!rulesError() || showRuleForm()" (click)="openNewRule()">Add rule</button>
          </div>
          <p class="contract-note">{{ profileSource() === 'ZONE_OVERRIDE'
            ? 'This zone uses its own monitoring profile and overrides global rules during server-side evaluation.'
            : 'No zone-specific rules are saved yet. Adding a rule creates a zone profile that overrides the global fallback.' }}</p>
          @if (showRuleForm()) {
            <h4 id="zone-rule-form-title">{{ editingRuleId() ? 'Edit rule' : 'Add rule' }}</h4>
            @if (editingRuleId()) {
              <p class="contract-note" id="zone-rule-history-note">Changes apply to the current profile. Earlier incidents retain the rule and evidence that triggered their detection.</p>
            }
            <form class="rule-form" aria-labelledby="zone-rule-form-title" [attr.aria-busy]="ruleBusy()"
              [attr.aria-describedby]="editingRuleId() ? 'zone-rule-history-note' : null"
              [attr.inert]="ruleBusy() ? '' : null" (ngSubmit)="createRule()">
              <label>Risk type
                <select #ruleRiskSelect name="riskTypePreset" [(ngModel)]="ruleRiskTypeChoice" (ngModelChange)="onRiskTypeChoiceChange($event)" required>
                  <option value="" disabled>{{ selectRiskTypePlaceholder() }}</option>
                  @for (code of availableRiskTypes(); track code) {
                    <option [value]="code">{{ riskTypeOptionLabel(code) }}</option>
                  }
                  <option value="__CUSTOM__">{{ customRiskTypeLabel() }}</option>
                </select>
                @if (ruleRiskTypeChoice === '__CUSTOM__') {
                  <input name="riskTypeCode" [(ngModel)]="ruleRiskType" required pattern="[A-Za-z][A-Za-z0-9_]*" maxlength="50" placeholder="HIGH_TEMPERATURE" />
                }
              </label>
              <label>Severity<select name="severityCode" [(ngModel)]="ruleSeverity"><option value="Info">Info</option><option value="Warning">Warning</option><option value="Critical">Critical</option></select></label>
              <label>Measurement variable
                @if (measurableCapabilities().length) {
                  <select name="variableType" [(ngModel)]="ruleVariableType" required>
                    @if (editingRule(); as current) {
                      @if (!appliesToZone(current)) {
                        <option [value]="current.condition.variableType">{{ current.condition.variableType }}</option>
                      }
                    }
                    @for (capability of measurableCapabilities(); track capability.code) {
                      <option [value]="capability.code">{{ capabilityOptionLabel(capability) }}</option>
                    }
                  </select>
                } @else {
                  <input name="variableType" [(ngModel)]="ruleVariableType" required maxlength="50" placeholder="TEMPERATURE_C" />
                }
              </label>
              <label>Operator<select name="operator" [(ngModel)]="ruleOperator">@for (operator of operators; track operator) {<option [value]="operator">{{ operatorLabel(operator) }}</option>}</select></label>
              <label>Threshold @if (selectedVariableUnit(); as unit) {<span class="notranslate">({{ unit }})</span>}
                <input name="threshold" type="number" step="any" [(ngModel)]="ruleThreshold" required />
              </label>
              <div class="rule-actions">
                <button type="submit" [disabled]="ruleBusy() || rulesLoading() || !!rulesError() || profileUnconfirmed() || !ruleRiskType.trim() || !ruleVariableType.trim() || ruleThreshold === null">{{ editingRuleId() ? 'Save changes' : 'Save monitoring profile' }}</button>
                <button class="rule-secondary" type="button" [disabled]="ruleBusy()" (click)="closeRuleForm()">Cancel</button>
              </div>
            </form>
            @if (isAlertFlagSelected()) {
              <p class="contract-note">{{ alertFlagNotice() }}</p>
            }
          }
          @if (ruleError()) {<p class="contract-note rule-error" role="alert">{{ ruleError() }}</p>}
          @if (profileUnconfirmed()) {
            <p class="contract-note rule-error" role="alert">The server did not confirm the zone profile. Reload the profile before retrying.</p>
            <button type="button" [disabled]="rulesLoading()" (click)="loadRules()">Reload profile</button>
          }
          @if (rulesLoading()) {<p class="contract-note">Loading effective zone rules…</p>}
          @if (rulesError()) {<p class="contract-note">{{ rulesError() }} <button type="button" [disabled]="ruleBusy()" (click)="loadRules()">Retry</button></p>}
          @if (rules().length === 1 && !rulesLoading() && !rulesError()) {
            <p class="contract-note" id="zone-rule-removal-note">A zone profile must keep at least one rule. You can edit the last rule.</p>
          }
          <div class="rule-list">
            @for (rule of rules(); track rule.ruleId) {
              <article [class.inactive]="rule.status === 'INACTIVE'" [class.editing]="editingRuleId() === rule.ruleId">
                <div class="rule-risk">
                  @if (riskName(rule.riskTypeCode); as name) {<b>{{ name }}</b>}
                  <code>{{ rule.riskTypeCode }}</code>
                  <resq-status-badge [status]="rule.severityCode" />
                </div>
                <div class="rule-measurement">
                  <b>{{ measurementName(rule.condition.variableType) }}
                    <span class="notranslate">{{ operatorLabel(rule.condition.operator) }} {{ rule.condition.threshold }} {{ measurementUnit(rule.condition.variableType) }}</span>
                  </b>
                  <code>{{ rule.condition.variableType }}</code>
                  <small>{{ appliesToZone(rule) ? 'Variable present in this zone' : 'Variable not present here' }}</small>
                </div>
                <div class="rule-actions">
                  <button class="rule-secondary" type="button" [disabled]="ruleBusy() || rulesLoading() || !!rulesError() || showRuleForm()" (click)="editRule(rule)"><mat-icon aria-hidden="true">edit</mat-icon><span>Edit rule</span></button>
                  <button class="rule-danger" type="button" [disabled]="ruleBusy() || rulesLoading() || !!rulesError() || profileUnconfirmed() || showRuleForm() || rules().length === 1"
                    [attr.aria-describedby]="rules().length === 1 ? 'zone-rule-removal-note' : null"
                    (click)="toggleRule(rule)"><mat-icon aria-hidden="true">delete_outline</mat-icon><span>{{ profileSource() === 'ZONE_OVERRIDE' ? 'Remove rule' : 'Exclude from zone profile' }}</span></button>
                </div>
                <small class="rule-trace">Rule ID <code>{{ rule.ruleId }}</code></small>
              </article>
            } @empty {
              @if (!rulesLoading() && !rulesError()) {
                <p class="contract-note">{{ profileSource() === 'ZONE_OVERRIDE' ? 'No rules are active in this zone profile.' : 'No global or zone detection rules are configured yet.' }}</p>
              }
            }
          </div>
        </section>
      }
      @if (tab() === 'History') {
        <resq-response-activity [spaceId]="space()!.id" />
      }
    } @else {
      <div class="not-found">
        <h2>Space not found</h2>
        <a routerLink="/dashboard">Back to Dashboard</a>
      </div>
    }
  `,
  styleUrls: ['./space-detail.page.scss', './space-detail.improvements.scss'],
})
export class SpaceDetailPage implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly service = inject(SpaceService);
  private readonly alertWorkspace = inject(AlertWorkspaceFacade);
  private readonly monitoringGateway = inject<MonitoringGateway>(MONITORING_GATEWAY);
  private readonly deviceGateway = inject<DeviceGateway>(DEVICE_GATEWAY);
  private readonly zoneThresholds = inject(ZoneThresholdsService);
  private readonly language = inject(LanguageService);
  private readonly injector = inject(Injector);
  private readonly ruleRiskSelect = viewChild<ElementRef<HTMLSelectElement>>('ruleRiskSelect');
  readonly store = inject(BuildingStoreService);
  private readonly snack = inject(MatSnackBar);
  private readonly zoneDevices = signal<DeviceCatalogRecord[]>([]);
  readonly alertItems = this.alertWorkspace.rows;
  readonly space = computed(() =>
    this.store.spaces().find((space) => space.id === this.route.snapshot.paramMap.get('spaceId')),
  );
  readonly tab = signal('Overview');
  readonly activeSensitivity = signal<SensitivityLevel>('Normal');
  readonly thresholdProfiles = signal<Partial<Record<SensitivityLevel, SpaceThresholds>>>({});
  readonly metrics = ['Temperature', 'Smoke', 'Gas', 'Humidity', 'Motion'] as const;
  readonly rules = signal<DetectionRuleRecord[]>([]);
  readonly rulesLoading = signal(false);
  readonly rulesError = signal('');
  readonly ruleError = signal('');
  readonly profileUnconfirmed = signal(false);
  readonly ruleBusy = signal(false);
  readonly showRuleForm = signal(false);
  readonly editingRuleId = signal<string | null>(null);
  readonly editingRule = computed(() => this.rules().find((rule) => rule.ruleId === this.editingRuleId()));
  readonly profileSource = signal<'ZONE_OVERRIDE' | 'GLOBAL_FALLBACK'>('GLOBAL_FALLBACK');
  readonly operators: ComparisonOperator[] = [
    'GREATER_THAN',
    'GREATER_THAN_OR_EQUAL',
    'LESS_THAN',
    'LESS_THAN_OR_EQUAL',
    'EQUAL',
  ];
  ruleRiskTypeChoice = '';
  ruleRiskType = '';
  ruleSeverity = 'Warning';
  ruleVariableType = '';
  ruleOperator: ComparisonOperator = 'GREATER_THAN_OR_EQUAL';
  ruleThreshold: number | null = null;
  readonly availableRiskTypes = computed(() => [
    ...KNOWN_RISK_TYPES,
    ...new Set(
      this.rules()
        .map((rule) => rule.riskTypeCode.trim().toUpperCase())
        .filter((code) => code && !KNOWN_RISK_TYPES.includes(code as (typeof KNOWN_RISK_TYPES)[number])),
    ),
  ]);
  onRiskTypeChoiceChange(choice: string): void {
    this.ruleRiskTypeChoice = choice;
    this.ruleRiskType = choice === '__CUSTOM__' ? '' : choice;
  }
  riskTypeOptionLabel(code: string): string {
    const label = this.riskName(code);
    return label ? `${label} — ${code}` : code;
  }
  riskName(code: string): string | undefined {
    return RISK_TYPE_LABELS[code]?.[this.language.language()];
  }
  selectRiskTypePlaceholder(): string {
    return this.language.language() === 'es' ? 'Selecciona un tipo de riesgo' : 'Select risk type';
  }
  customRiskTypeLabel(): string {
    return this.language.language() === 'es' ? 'Código personalizado…' : 'Custom code…';
  }
  isAlertFlagSelected(): boolean {
    return this.ruleVariableType.trim().toUpperCase() === 'ALERT_FLAG';
  }
  alertFlagNotice(): string {
    return this.language.language() === 'es'
      ? 'ALERT_FLAG es una bandera agregada del firmware (gas, temperatura, humedad o movimiento) y no identifica por sí misma el tipo de riesgo.'
      : 'ALERT_FLAG is an aggregated firmware flag (gas, temperature, humidity, or motion) and does not identify a specific risk type on its own.';
  }
  readonly measurableCapabilities = computed(() => {
    const sourceDevices = this.zoneDevices().length
      ? this.zoneDevices()
      : (this.space()?.devices ?? []);
    const byCode = new Map<string, { code: string; unit?: string }>();
    for (const device of sourceDevices) {
      for (const capability of device.capabilities) {
        if (capability.kind !== 'MEASUREMENT') continue;
        const code = capability.code.trim().toUpperCase();
        if (!code) continue;
        const existing = byCode.get(code);
        if (!existing || (!existing.unit && capability.unit)) {
          byCode.set(code, { code, unit: capability.unit });
        }
      }
    }
    return [...byCode.values()].sort(compareMeasurementCapabilities);
  });
  readonly availableVariableTypes = computed(() =>
    this.measurableCapabilities().map((capability) => capability.code),
  );
  selectedVariableUnit(): string {
    return this.measurementUnit(this.ruleVariableType);
  }
  measurementUnit(code: string): string {
    const match = this.measurableCapabilities().find((item) => item.code === code.trim().toUpperCase());
    return formatMeasurementUnit(match?.unit);
  }
  measurementName(code: string): string {
    return MEASUREMENT_LABELS[code]?.[this.language.language()] ?? capabilityLabel(code);
  }
  capabilityOptionLabel(capability: { code: string; unit?: string }): string {
    const label = this.measurementName(capability.code);
    const unit = formatMeasurementUnit(capability.unit);
    return unit ? `${label} — ${capability.code} — ${unit}` : `${label} — ${capability.code}`;
  }
  sensors() {
    return (
      this.space()?.devices.filter((device) =>
        device.capabilities.some((cap) => capabilityCategory(cap) === 'SENSOR'),
      ) ?? []
    );
  }
  private capabilityItems(category: 'ACTUATOR' | 'DISPLAY') {
    return (this.space()?.devices ?? []).flatMap((device) =>
      device.capabilities
        .filter((capability) => capabilityCategory(capability) === category)
        .map((capability) => ({
          code: `${device.id}:${capability.code}`,
          name: capability.name,
          description: capability.description ?? capability.hardware,
          state: capability.state ?? (capability.kind === 'ACTUATION' ? 'INACTIVE' : 'NORMAL'),
          icon:
            capabilityDefinition(capability.code)?.icon ??
            (category === 'DISPLAY' ? 'display_settings' : 'bolt'),
        })),
    );
  }
  actuators() {
    return this.capabilityItems('ACTUATOR');
  }
  displays() {
    return this.capabilityItems('DISPLAY');
  }
  readonly sensitivityLevels: SensitivityLevel[] = ['Low', 'Normal', 'High', 'Custom'];
  readonly form = this.fb.nonNullable.group(
    {
      sensitivity: ['Normal' as SensitivityLevel, Validators.required],
      TemperatureWarning: [0, Validators.required],
      TemperatureCritical: [0, Validators.required],
      SmokeWarning: [0, Validators.required],
      SmokeCritical: [0, Validators.required],
      GasWarning: [0, Validators.required],
      GasCritical: [0, Validators.required],
      HumidityWarning: [0, Validators.required],
      HumidityCritical: [0, Validators.required],
      MotionWarning: [0, Validators.required],
      MotionCritical: [0, Validators.required],
    },
    { validators: thresholdOrderValidator(['Temperature', 'Smoke', 'Gas', 'Humidity', 'Motion']) },
  );

  ngOnInit(): void {
    // The legacy sensitivity matrix is retained as a read-only visual summary;
    // effective thresholds are edited as backend zone rules below.
    this.form.disable({ emitEvent: false });
    const found = this.store
      .spaces()
      .find((space) => space.id === this.route.snapshot.paramMap.get('spaceId'));
    this.alertWorkspace.loadAlerts().subscribe();
    this.loadZoneCapabilities();
    this.loadRules();
    if (!found) return;

    const profiles: Partial<Record<SensitivityLevel, SpaceThresholds>> = {};
    for (const level of this.sensitivityLevels) {
      profiles[level] = this.cloneThresholds(found.thresholdProfiles?.[level] ?? found.thresholds);
    }
    this.thresholdProfiles.set(profiles);
    this.activeSensitivity.set(found.sensitivity);
    this.patchConfiguration(found.sensitivity, profiles[found.sensitivity]!);
  }

  private loadZoneCapabilities(): void {
    const zoneId = this.route.snapshot.paramMap.get('spaceId') ?? '';
    if (!zoneId) return;
    this.deviceGateway.getDevices({ zoneId }, { page: 0, size: 100 }).subscribe({
      next: (page) => {
        this.zoneDevices.set(page.items);
        this.syncDefaultVariableType();
      },
      error: () => undefined,
    });
  }

  private syncDefaultVariableType(): void {
    if (this.editingRuleId()) return;
    const available = this.availableVariableTypes();
    if (!available.length) return;
    if (!this.ruleVariableType || !available.includes(this.ruleVariableType.trim().toUpperCase())) {
      this.ruleVariableType = available[0];
    }
  }

  loadRules(): void {
    if (this.ruleBusy() || this.rulesLoading()) return;
    this.rulesLoading.set(true);
    this.rulesError.set('');
    const zoneId = this.route.snapshot.paramMap.get('spaceId') ?? '';
    this.monitoringGateway.getZoneProfile(zoneId).subscribe({
      next: (profile) => {
        this.rules.set(profile.rules);
        this.profileSource.set(profile.source);
        this.zoneThresholds.invalidate(zoneId, profile.rules);
        this.rulesLoading.set(false);
        this.ruleError.set('');
        this.profileUnconfirmed.set(false);
        this.syncDefaultVariableType();
      },
      error: (error: { message?: string }) => {
        this.rulesLoading.set(false);
        this.rulesError.set(error.message ?? 'Zone monitoring profile could not be loaded.');
      },
    });
  }

  openNewRule(): void {
    if (this.ruleBusy() || this.rulesLoading() || this.rulesError()) return;
    this.ruleError.set('');
    this.editingRuleId.set(null);
    this.ruleRiskTypeChoice = '';
    this.ruleRiskType = '';
    this.ruleSeverity = 'Warning';
    this.ruleVariableType = '';
    this.ruleOperator = 'GREATER_THAN_OR_EQUAL';
    this.ruleThreshold = null;
    this.syncDefaultVariableType();
    this.openRuleForm();
  }

  editRule(rule: DetectionRuleRecord): void {
    if (this.ruleBusy() || this.rulesLoading() || this.rulesError()) return;
    this.ruleError.set('');
    this.editingRuleId.set(rule.ruleId);
    this.ruleRiskTypeChoice = rule.riskTypeCode;
    this.ruleRiskType = rule.riskTypeCode;
    this.ruleSeverity = rule.severityCode;
    this.ruleVariableType = rule.condition.variableType;
    this.ruleOperator = rule.condition.operator;
    this.ruleThreshold = rule.condition.threshold;
    this.openRuleForm();
  }

  private openRuleForm(): void {
    this.showRuleForm.set(true);
    afterNextRender(() => this.ruleRiskSelect()?.nativeElement.focus(), { injector: this.injector });
  }

  closeRuleForm(): void {
    if (this.ruleBusy()) return;
    this.ruleError.set('');
    this.editingRuleId.set(null);
    this.showRuleForm.set(false);
  }

  createRule(): void {
    if (this.ruleBusy() || this.rulesLoading() || this.rulesError() || this.profileUnconfirmed()) return;
    this.ruleError.set('');
    const zoneId = this.space()?.id ?? this.route.snapshot.paramMap.get('spaceId') ?? '';
    const riskTypeCode = this.ruleRiskType.trim().toUpperCase();
    const variableType = this.ruleVariableType.trim().toUpperCase().replace(/[- ]/g, '_');
    const editingRuleId = this.editingRuleId();
    if (!zoneId) return;
    if (editingRuleId && !this.editingRule()) {
      this.ruleError.set('This rule has changed. Close the form and select the current rule.');
      return;
    }
    if (!CODE_PATTERN.test(riskTypeCode) || !CODE_PATTERN.test(variableType)) {
      this.ruleError.set('Use up to 50 letters, digits or underscores for each code, starting with a letter.');
      return;
    }
    const available = this.availableVariableTypes();
    if (available.length && !available.includes(variableType) &&
      this.editingRule()?.condition.variableType !== variableType) {
      this.ruleError.set('Choose a measurement variable available in this zone.');
      return;
    }
    if (!['Info', 'Warning', 'Critical'].includes(this.ruleSeverity) || !this.operators.includes(this.ruleOperator)) {
      this.ruleError.set('Choose a valid severity and comparison operator.');
      return;
    }
    if (this.ruleThreshold === null || !Number.isFinite(this.ruleThreshold)) {
      this.ruleError.set('Enter a finite number for the threshold.');
      return;
    }
    const duplicateScope = this.rules().filter(
      (rule) =>
        rule.ruleId !== editingRuleId &&
        rule.status === 'ACTIVE' &&
        rule.riskTypeCode === riskTypeCode &&
        rule.severityCode.toUpperCase() === this.ruleSeverity.toUpperCase() &&
        rule.condition.variableType === variableType,
    );
    if (
      duplicateScope.length &&
      !window.confirm(this.duplicateRuleConfirm(duplicateScope.length))
    ) return;
    const definition: ZoneMonitoringRuleInput = {
      riskTypeCode,
      severityCode: this.ruleSeverity,
      variableType,
      operator: this.ruleOperator,
      threshold: this.ruleThreshold,
    };
    const nextRules = this.rules().map((rule) => rule.ruleId === editingRuleId ? definition : ({
      riskTypeCode: rule.riskTypeCode,
      severityCode: rule.severityCode,
      ...rule.condition,
    }));
    if (!editingRuleId) nextRules.push(definition);
    this.saveRules(zoneId, nextRules);
  }

  toggleRule(rule: DetectionRuleRecord): void {
    if (this.ruleBusy() || this.rulesLoading() || this.rulesError() || this.profileUnconfirmed()) return;
    this.ruleError.set('');
    const zoneId = this.space()?.id ?? this.route.snapshot.paramMap.get('spaceId') ?? '';
    const current = this.rules();
    const remaining = current.filter((item) => item.ruleId !== rule.ruleId);
    if (!zoneId || !remaining.length || remaining.length === current.length ||
      !window.confirm(this.removeRuleConfirm())) return;
    this.saveRules(zoneId, remaining.map((item) => ({
      riskTypeCode: item.riskTypeCode, severityCode: item.severityCode, ...item.condition,
    })));
  }

  private saveRules(zoneId: string, rules: ZoneMonitoringRuleInput[]): void {
    this.ruleBusy.set(true);
    this.monitoringGateway.saveZoneProfile(zoneId, rules).subscribe({
      next: (savedProfile) => {
        this.ruleBusy.set(false);
        if (savedProfile.zoneId !== zoneId || savedProfile.source !== 'ZONE_OVERRIDE' ||
          savedProfile.rules.length !== rules.length || savedProfile.rules.some((item) => item.status !== 'ACTIVE')) {
          this.profileUnconfirmed.set(true);
          return;
        }
        this.rules.set(savedProfile.rules);
        this.profileSource.set(savedProfile.source);
        this.zoneThresholds.invalidate(zoneId, savedProfile.rules);
        this.closeRuleForm();
        this.ruleThreshold = null;
        this.snack.open('Zone monitoring profile saved.', 'Close', { duration: 3000 });
      },
      error: (error: { status?: number; message?: string }) => {
        this.ruleBusy.set(false);
        const rejected = error.status && error.status >= 400 && error.status < 500;
        if (rejected) {
          this.ruleError.set(error.message ?? 'Rule could not be saved.');
        } else {
          this.profileUnconfirmed.set(true);
        }
      },
    });
  }

  private duplicateRuleConfirm(count: number): string {
    const isZone = this.profileSource() === 'ZONE_OVERRIDE';
    if (this.language.language() === 'es') {
      return isZone
        ? `Ya existen ${count} regla(s) activa(s) en el perfil de esta zona para este riesgo, severidad y variable. ¿Deseas agregar otra regla activa?`
        : `Ya existen ${count} regla(s) global(es) activa(s) para este riesgo, severidad y variable. ¿Deseas crear otra regla activa en el perfil de esta zona?`;
    }
    return isZone
      ? `There are already ${count} active zone rule(s) for this risk, severity and variable. Add another active rule anyway?`
      : `There are already ${count} active global rule(s) for this risk, severity and variable. Create another active rule anyway?`;
  }

  private removeRuleConfirm(): string {
    const isZone = this.profileSource() === 'ZONE_OVERRIDE';
    if (this.language.language() === 'es') {
      return isZone
        ? '¿Eliminar esta regla del perfil de la zona?'
        : '¿Excluir esta regla global creando un perfil propio para la zona?';
    }
    return isZone
      ? 'Remove this rule from the zone profile?'
      : 'Exclude this global rule by saving a zone-specific profile?';
  }

  appliesToZone(rule: DetectionRuleRecord): boolean {
    return this.availableVariableTypes().includes(rule.condition.variableType.trim().toUpperCase());
  }

  operatorLabel(operator: ComparisonOperator): string {
    return ({
      GREATER_THAN: '>',
      GREATER_THAN_OR_EQUAL: '≥',
      LESS_THAN: '<',
      LESS_THAN_OR_EQUAL: '≤',
      EQUAL: '=',
    } as const)[operator];
  }

  changeSensitivity(next: SensitivityLevel): void {
    const previous = this.activeSensitivity();
    this.thresholdProfiles.update((profiles) => ({
      ...profiles,
      [previous]: this.thresholdsFromForm(),
    }));
    this.activeSensitivity.set(next);
    const profile = this.thresholdProfiles()[next] ?? this.space()?.thresholds;
    if (profile) this.patchConfiguration(next, profile);
  }

  alerts() {
    return this.alertItems()
      .filter(
        (alert) => alert.status === 'ACTIVE' && alert.location.zoneId === this.space()?.id,
      )
      .slice(0, 8);
  }
  buildingName() {
    const id = this.space()?.buildingId;
    return id ? (this.store.getBuilding(id)?.name ?? '—') : '—';
  }
  floorName() {
    const id = this.space()?.floorId;
    return id ? (this.store.getFloorById(id)?.name ?? '—') : '—';
  }
  unit(metric: string) {
    return sensorDefinitions.find((item) => item.type === metric)?.unit ?? '';
  }
  thresholdError(metric: (typeof this.metrics)[number]): boolean {
    return Boolean(this.form.errors?.['thresholdOrder']?.[metric]);
  }

  save(): void {
    const space = this.space();
    if (!space || this.form.invalid) {
      this.form.markAllAsTouched();
      this.snack.open(
        'Warning threshold must be lower than the critical threshold for every metric.',
        'Close',
        { duration: 3500 },
      );
      return;
    }
    const sensitivity = this.activeSensitivity();
    const thresholds = this.thresholdsFromForm();
    const profiles = { ...this.thresholdProfiles(), [sensitivity]: thresholds };
    this.thresholdProfiles.set(profiles);
    try {
      this.service.updateConfiguration(space.id, sensitivity, thresholds, profiles);
    } catch (error) {
      this.snack.open(
        error instanceof Error ? error.message : 'Configuration could not be saved.',
        'Close',
        { duration: 3000 },
      );
      return;
    }
    this.snack.open(`${sensitivity} sensitivity configuration updated.`, 'Close', {
      duration: 2500,
    });
  }

  private thresholdsFromForm(): SpaceThresholds {
    const value = this.form.getRawValue();
    return {
      Temperature: { warning: value.TemperatureWarning, critical: value.TemperatureCritical },
      Smoke: { warning: value.SmokeWarning, critical: value.SmokeCritical },
      Gas: { warning: value.GasWarning, critical: value.GasCritical },
      Humidity: { warning: value.HumidityWarning, critical: value.HumidityCritical },
      Motion: { warning: value.MotionWarning, critical: value.MotionCritical },
    };
  }

  private patchConfiguration(sensitivity: SensitivityLevel, thresholds: SpaceThresholds): void {
    this.form.patchValue(
      {
        sensitivity,
        TemperatureWarning: thresholds.Temperature?.warning,
        TemperatureCritical: thresholds.Temperature?.critical,
        SmokeWarning: thresholds.Smoke?.warning,
        SmokeCritical: thresholds.Smoke?.critical,
        GasWarning: thresholds.Gas?.warning,
        GasCritical: thresholds.Gas?.critical,
        HumidityWarning: thresholds.Humidity?.warning,
        HumidityCritical: thresholds.Humidity?.critical,
        MotionWarning: thresholds.Motion?.warning,
        MotionCritical: thresholds.Motion?.critical,
      },
      { emitEvent: false },
    );
  }

  private cloneThresholds(thresholds: SpaceThresholds): SpaceThresholds {
    return Object.fromEntries(
      Object.entries(thresholds).map(([metric, value]) => [metric, value ? { ...value } : value]),
    ) as SpaceThresholds;
  }
}

const CODE_PATTERN = /^[A-Z][A-Z0-9_]{0,49}$/;
const KNOWN_RISK_TYPES = ['FIRE', 'GAS_LEAK', 'EARTHQUAKE'] as const;
const RISK_TYPE_LABELS: Record<string, { en: string; es: string }> = {
  FIRE: { en: 'Fire', es: 'Incendio' },
  GAS_LEAK: { en: 'Gas leak', es: 'Fuga de gas' },
  EARTHQUAKE: { en: 'Earthquake', es: 'Sismo' },
};

const PREFERRED_MEASUREMENT_ORDER = [
  'TEMPERATURE_C',
  'HUMIDITY',
  'GAS_ADC',
  'MOTION',
  'WIFI_RSSI',
];

const MEASUREMENT_LABELS: Record<string, { en: string; es: string }> = {
  TEMPERATURE_C: { en: 'Temperature', es: 'Temperatura' },
  HUMIDITY: { en: 'Humidity', es: 'Humedad' },
  GAS_ADC: { en: 'Gas level', es: 'Nivel de gas' },
  MOTION: { en: 'Motion', es: 'Movimiento' },
  WIFI_RSSI: { en: 'Wi-Fi signal', es: 'Señal Wi-Fi' },
  ALERT_FLAG: { en: 'Alert flag', es: 'Bandera de alerta' },
};

function compareMeasurementCapabilities(
  a: { code: string },
  b: { code: string },
): number {
  if (a.code === 'ALERT_FLAG' && b.code !== 'ALERT_FLAG') return 1;
  if (b.code === 'ALERT_FLAG' && a.code !== 'ALERT_FLAG') return -1;
  const rankA = PREFERRED_MEASUREMENT_ORDER.indexOf(a.code);
  const rankB = PREFERRED_MEASUREMENT_ORDER.indexOf(b.code);
  if (rankA !== -1 && rankB !== -1) return rankA - rankB;
  if (rankA !== -1) return -1;
  if (rankB !== -1) return 1;
  return a.code.localeCompare(b.code);
}

function formatMeasurementUnit(unit?: string): string {
  if (!unit) return '';
  const units: Record<string, string> = {
    C: '°C',
    CELSIUS: '°C',
    PERCENT: '%',
    ADC: 'ADC',
    BOOLEAN: 'Boolean',
    DBM: 'dBm',
  };
  return units[unit.trim().toUpperCase()] ?? unit.trim();
}

function thresholdOrderValidator(metrics: readonly string[]): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const invalid = Object.fromEntries(
      metrics
        .filter((metric) => {
          const warning = Number(control.get(`${metric}Warning`)?.value);
          const critical = Number(control.get(`${metric}Critical`)?.value);
          return !Number.isFinite(warning) || !Number.isFinite(critical) || warning >= critical;
        })
        .map((metric) => [metric, true]),
    );
    return Object.keys(invalid).length ? { thresholdOrder: invalid } : null;
  };
}
