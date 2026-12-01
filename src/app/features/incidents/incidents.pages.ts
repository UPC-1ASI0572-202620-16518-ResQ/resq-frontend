import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatIconModule } from '@angular/material/icon';
import { EmptyStateComponent, KpiCardComponent, LoadingStateComponent, StatusBadgeComponent } from '../../shared/ui/ui.components';
import { HelpTipComponent } from '../../shared/ui/help-tip.component';
import { LanguageService } from '../../core/services/language.service';
import { UserFacade } from '../users/data-access/user.facade';
import { monitoringUnitLabel, monitoringValueLabel, monitoringVariableLabel } from '../monitoring/monitoring-presentation';
import {
  IncidentWorkspaceDetail,
  IncidentWorkspaceEvidence,
  IncidentWorkspaceFacade,
  IncidentWorkspaceRow,
} from './incident-workspace.facade';
import {
  INCIDENT_ACTION_OPTIONS,
  OTHER_ACTION_CODE,
  incidentActionLabel,
  normalizeCustomActionCode,
} from './incident-action-codes';
import { IncidentSafetyVerificationRecord } from './data-access/incident.gateway';

@Component({
  selector: 'resq-incidents-page',
  standalone: true,
  imports: [FormsModule, RouterLink, MatIconModule, KpiCardComponent, StatusBadgeComponent, LoadingStateComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="kpis" aria-label="Incident summary">
      <resq-kpi-card icon="emergency" [value]="count('ACTIVE')" label="Active Incidents" tone="red" />
      <resq-kpi-card icon="pending_actions" [value]="count('IN_PROGRESS')" label="In Progress" tone="amber" />
      <resq-kpi-card icon="task_alt" [value]="count('RESOLVED')" label="Resolved" tone="green" />
      <resq-kpi-card icon="schedule" [value]="averageResolution()" label="Avg. Resolution" />
    </section>

    <section class="filters" aria-label="Incident filters">
      <label><mat-icon>search</mat-icon><input [ngModel]="query()" (ngModelChange)="query.set($event)" placeholder="Search incidents, type or zone..." /></label>
      <select [ngModel]="status()" (ngModelChange)="status.set($event)" aria-label="Incident status">
        <option value="">All statuses</option>
        <option value="ACTIVE">Active</option>
        <option value="IN_PROGRESS">In Progress</option>
        <option value="RESOLVED">Resolved</option>
        <option value="CLOSED">Closed</option>
      </select>
      <select [ngModel]="type()" (ngModelChange)="type.set($event)" aria-label="Incident type">
        <option value="">All types</option>
        <option value="GAS_LEAK">Gas leak</option>
        <option value="FIRE">Fire</option>
        <option value="EARTHQUAKE">Earthquake</option>
        <option value="UNKNOWN">Other</option>
      </select>
    </section>

    @if (workspace.loading()) {
      <resq-loading-state message="Loading incidents..." />
    } @else if (workspace.error()) {
      <resq-empty-state title="Incidents could not be loaded" [message]="workspace.error()!.message" />
    } @else if (!filtered().length) {
      <resq-empty-state title="No incidents found" message="Try changing the filters." />
    } @else {
      <div class="incident-grid">
        @for (row of filtered(); track row.incident.incidentId) {
          <article>
            <div class="card-head">
              <span [class]="'severity ' + levelClass(row)">{{ row.levelLabel }}</span>
              <resq-status-badge [status]="row.incident.status" [label]="row.statusLabel" />
            </div>

            <a [routerLink]="['/incidents', row.incident.incidentId]">
              <h3>{{ row.title }}</h3>
              <p>{{ row.description }}</p>
            </a>

            <div class="meta">
              <span>⌖ {{ row.location.buildingName }} · {{ row.location.zoneName }}</span>
              <span>▱ {{ row.location.floorLabel || 'Floor not specified' }}</span>
              <span>◷ {{ age(row.incident.createdAt) }}</span>
              <span>◉ {{ row.assigneeLabel }}</span>
            </div>

            <footer>
              <b>{{ row.incident.incidentId }}</b>
              <a [routerLink]="['/incidents', row.incident.incidentId]">Details →</a>
            </footer>
          </article>
        }
      </div>
    }
  `,
  styleUrls: ['./incidents.pages.scss', './incidents.readability.scss'],
})
export class IncidentsPage implements OnInit {
  readonly workspace = inject(IncidentWorkspaceFacade);
  readonly query = signal('');
  readonly status = signal('');
  readonly type = signal('');

  readonly filtered = computed(() => {
    const query = this.query().trim().toLowerCase();
    return this.workspace.rows().filter((row) => {
      const searchable = `${row.incident.incidentId} ${row.title} ${row.typeLabel} ${row.location.buildingName} ${row.location.zoneName}`.toLowerCase();
      return (
        (!query || searchable.includes(query)) &&
        (!this.status() || row.incident.status === this.status()) &&
        (!this.type() || row.incident.type === this.type())
      );
    });
  });

  ngOnInit(): void {
    this.workspace.loadIncidents().subscribe({ error: () => undefined });
  }

  count(status: string): number {
    return this.workspace.rows().filter((row) => row.incident.status === status).length;
  }

  averageResolution(): string {
    const resolved = this.workspace
      .rows()
      .filter((row) => row.incident.resolvedAt)
      .map((row) => Math.max(0, row.incident.resolvedAt!.getTime() - row.incident.createdAt.getTime()));
    if (!resolved.length) return '—';
    const minutes = Math.round(resolved.reduce((sum, value) => sum + value, 0) / resolved.length / 60_000);
    return minutes >= 60 ? `${Math.round(minutes / 60)} h` : `${minutes} min`;
  }

  age(date: Date): string {
    const minutes = Math.max(0, Math.round((Date.now() - date.getTime()) / 60_000));
    if (minutes < 60) return `${Math.max(1, minutes)} min ago`;
    const hours = Math.round(minutes / 60);
    return hours < 24 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
  }

  levelClass(row: IncidentWorkspaceRow): string {
    return row.incident.level?.toLowerCase() ?? 'unknown';
  }
}

type GuideStepKey = 'detected' | 'assign' | 'act' | 'verify' | 'resolve' | 'close';
type GuideStepState = 'done' | 'current' | 'pending';

interface GuideStep {
  key: GuideStepKey;
  title: string;
  summary: string;
  detail: string;
  state: GuideStepState;
}

@Component({
  selector: 'resq-incident-detail',
  standalone: true,
  imports: [FormsModule, RouterLink, MatIconModule, StatusBadgeComponent, LoadingStateComponent, EmptyStateComponent, HelpTipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (workspace.loading()) {
      <resq-loading-state message="Loading incident..." />
    } @else if (workspace.error()) {
      <resq-empty-state title="Incident could not be loaded" [message]="workspace.error()!.message" />
    } @else if (workspace.detail(); as row) {
      <div class="detail-head">
        <div>
          <a routerLink="/incidents">← Incidents</a>
          <p translate="no">{{ row.incident.incidentId }}</p>
          <h2>{{ row.title }}</h2>
          <span>{{ row.description }}</span>
        </div>
        <div>
          <resq-status-badge [status]="row.incident.level || 'Info'" [label]="row.levelLabel" />
          <resq-status-badge [status]="row.incident.status" [label]="row.statusLabel" />
        </div>
      </div>

      <section class="lifecycle-guide" aria-labelledby="incident-guide-title">
        <header>
          <div>
            <h3 id="incident-guide-title"><mat-icon aria-hidden="true">route</mat-icon>Step-by-step guide</h3>
            <p>Follow these steps to take the incident from detection to closure.</p>
          </div>
          <button type="button" class="link-button" (click)="showGuide.set(!showGuide())" [attr.aria-expanded]="showGuide()">
            {{ showGuide() ? 'Hide help' : 'Show help' }}
          </button>
        </header>
        <ol class="guide-steps">
          @for (step of guideSteps(); track step.key; let index = $index) {
            <li [class]="step.state" [attr.aria-current]="step.state === 'current' ? 'step' : null">
              <span class="step-mark" aria-hidden="true">{{ step.state === 'done' ? '✓' : index + 1 }}</span>
              <span class="step-text"><b>{{ step.title }}</b><small>{{ step.summary }}</small></span>
            </li>
          }
        </ol>
        @if (showGuide()) {
          @if (currentStep(); as step) {
            <div class="guide-callout" role="status">
              <mat-icon aria-hidden="true">lightbulb</mat-icon>
              <div>
                <b><span>Next step:</span> <span>{{ step.title }}</span></b>
                <p>{{ step.detail }}</p>
                @if (step.key === 'act' && assignedToSomeoneElse(row)) {
                  <p class="guide-warning">This incident is assigned to another person. Only the assigned person can record actions.</p>
                }
              </div>
              @switch (step.key) {
                @case ('assign') {
                  @if (workspace.canAssign(row)) {
                    <button type="button" (click)="assignToMe()" [disabled]="busy()">Assign to me</button>
                  }
                }
                @case ('act') {
                  @if (row.incident.status === 'IN_PROGRESS') {
                    <button type="button" (click)="openAction()" [disabled]="busy()">Record action</button>
                  }
                }
                @case ('verify') {
                  @if (row.incident.status === 'IN_PROGRESS') {
                    <button type="button" (click)="verifySafe()" [disabled]="busy()">Verify safe</button>
                  }
                }
                @case ('resolve') {
                  @if (workspace.canResolve(row)) {
                    <button type="button" (click)="openResolve()" [disabled]="busy()">Resolve incident</button>
                  }
                }
                @case ('close') {
                  @if (workspace.canClose(row)) {
                    <button type="button" (click)="closeIncident()" [disabled]="busy()">Close incident</button>
                  }
                }
              }
            </div>
          } @else {
            <div class="guide-callout done" role="status">
              <mat-icon aria-hidden="true">task_alt</mat-icon>
              <div><b>All steps completed</b><p>This incident is closed and kept as history.</p></div>
            </div>
          }
        }
      </section>

      <div class="actions">
        @if (workspace.canAssign(row)) {
          <button type="button" class="secondary" (click)="assignToMe()" [disabled]="busy()" title="Take responsibility for this incident.">
            <mat-icon aria-hidden="true">person_add</mat-icon>Assign to me
          </button>
        }
        @if (row.incident.status === 'IN_PROGRESS') {
          <button type="button" class="secondary" (click)="openAction()" [disabled]="busy()" title="Write down something you did on site.">
            <mat-icon aria-hidden="true">edit_note</mat-icon>Record action
          </button>
        }
        @if (row.incident.status === 'IN_PROGRESS' && !row.incident.safetyVerified) {
          <button type="button" class="secondary" (click)="verifySafe()" [disabled]="busy()" title="Ask the server to confirm the zone is back to normal.">
            <mat-icon aria-hidden="true">health_and_safety</mat-icon>Verify safe
          </button>
        }
        @if (workspace.canResolve(row)) {
          <button type="button" (click)="openResolve()" [disabled]="busy()" title="Describe how the situation was solved.">
            <mat-icon aria-hidden="true">task_alt</mat-icon>Resolve incident
          </button>
        }
        @if (workspace.canClose(row)) {
          <button type="button" (click)="closeIncident()" [disabled]="busy()" title="Final step. The incident becomes read-only.">
            <mat-icon aria-hidden="true">lock</mat-icon>Close incident
          </button>
        }
        @if (row.incident.status === 'RESOLVED' || row.incident.status === 'CLOSED') {
          <button type="button" class="done-state" disabled>✓ <span>{{ row.statusLabel }}</span></button>
        }
      </div>

      @if (showAction()) {
        <section class="resolve-box" aria-labelledby="record-action-title">
          <h3 id="record-action-title">Record action</h3>
          <p class="form-help">Choose what was done. Each action is saved with your user and the time, and appears in the incident lifecycle.</p>
          <label>
            <span class="label-line">Action <resq-help-tip label="What is an action?">Actions are the things you did on site. They help the team see what has already been done before the incident is resolved.</resq-help-tip></span>
            <select [ngModel]="actionCode()" (ngModelChange)="actionCode.set($event)" aria-required="true">
              <option value="">Select an action</option>
              @for (option of actionOptions; track option.code) {
                <option [value]="option.code">{{ option.label }}</option>
              }
              <option [value]="otherActionCode">Other action…</option>
            </select>
          </label>
          @if (selectedActionOption(); as option) {
            <p class="action-hint"><mat-icon aria-hidden="true">{{ option.icon }}</mat-icon>{{ option.hint }}</p>
          }
          @if (actionCode() === otherActionCode) {
            <label>
              <span class="label-line">Custom action code <resq-help-tip label="Custom action code">Use letters, numbers and underscores, for example GAS_VALVE_REPLACED. Spaces are turned into underscores.</resq-help-tip></span>
              <input [ngModel]="customActionCode()" (ngModelChange)="customActionCode.set($event)" maxlength="80" placeholder="GAS_VALVE_REPLACED" autocomplete="off" />
            </label>
            @if (customActionCode().trim() && !resolvedActionCode()) {
              <p class="form-error" role="alert">Use letters, numbers and underscores, for example GAS_VALVE_REPLACED. Spaces are turned into underscores.</p>
            }
          }
          <label>Notes (optional)<textarea [(ngModel)]="actionNotes" rows="3" placeholder="What was done and what was observed?"></textarea></label>
          <div>
            <button type="button" class="secondary" (click)="showAction.set(false)">Cancel</button>
            <button type="button" (click)="recordAction()" [disabled]="!resolvedActionCode() || busy()">Save action</button>
          </div>
        </section>
      }

      @if (showResolve()) {
        <section class="resolve-box" aria-labelledby="resolve-title">
          <h3 id="resolve-title">Resolve incident</h3>
          @if (row.incident.level === 'CRITICAL' && !row.incident.safetyVerified) {
            <p class="form-error">Critical incidents cannot be resolved until "Verify safe" succeeds.</p>
          }
          <label>
            Resolution notes
            <textarea [(ngModel)]="resolutionNotes" rows="4" placeholder="Describe what was verified and how the incident was resolved."></textarea>
          </label>
          <div>
            <button type="button" class="secondary" (click)="showResolve.set(false)">Cancel</button>
            <button type="button" (click)="resolve()" [disabled]="!resolutionNotes.trim() || busy()">Confirm resolution</button>
          </div>
        </section>
      }

      @if (!row.incident.safetyVerified && row.incident.status !== 'CLOSED' && row.incident.status !== 'RESOLVED') {
        <p class="contract-note">Safety is not verified by the server yet. Critical incidents can only be resolved after "Verify safe" confirms a recent normal reading, an online device and the linked rule.</p>
      }

      <article class="critical-evidence">
        <header>
          <div>
            <h3>Original critical detection <resq-help-tip label="What is this?">The sensor reading that crossed the critical threshold and opened this incident.</resq-help-tip></h3>
            <p>Only a confirmed link between the incident and the detection is shown as evidence.</p>
          </div>
          <span>{{ row.detection ? 'Evidence confirmed' : 'Link unavailable' }}</span>
        </header>
        @if (row.evidence.length) {
          @for (evidence of row.evidence; track evidence.deviceId + evidence.metric) {
            <div class="critical-reading">
              <section><small>Measured variable</small><b>{{ variableLabel(evidence) }}</b><em translate="no">{{ evidence.variableType }}</em></section>
              <section><small>Measured value</small><b>{{ measuredValue(evidence) }}</b></section>
              <section><small>Critical threshold</small><b>{{ thresholdValue(evidence.criticalThreshold, evidence) }}</b></section>
              <section><small>Device</small><b><a [routerLink]="['/devices', evidence.deviceId]">{{ evidence.deviceName }}</a></b><em translate="no">{{ evidence.deviceCode }}</em></section>
              <section><small>Zone</small><b>{{ row.location.zoneName }}</b></section>
              <section><small>Detected at</small><b>{{ evidence.measuredAt.toLocaleString() }}</b></section>
              @if (evidence.ruleId) {<section><small>{{ evidence.ruleHistorical ? 'Historical rule (superseded)' : 'Rule' }}</small><b translate="no">{{ evidence.ruleId }}</b><em>{{ operatorLabel(evidence.operator) }}</em></section>}
            </div>
          }
        } @else {
          <p class="contract-note">This incident does not include a detection link, so no reading is shown as confirmed evidence.</p>
          @if (row.suggestedAlerts.length) {
            <div class="critical-reading">
              @for (candidate of row.suggestedAlerts; track candidate.alertId) {
                <section><small>Possible related alert (unverified)</small><b><a [routerLink]="['/alerts', candidate.alertId]" translate="no">{{ candidate.alertId }}</a></b><em>{{ candidate.severity }} · {{ candidate.generatedAt.toLocaleString() }}</em></section>
              }
            </div>
          }
        }
      </article>

      <article class="critical-evidence current-condition">
        <header>
          <div>
            <h3>Current condition <resq-help-tip label="How is this calculated?">ResQ compares the latest reading of the same sensor with the zone rules and checks that the ESP32 is still sending data.</resq-help-tip></h3>
            <p>Latest reading of the sensor and the state of its connection.</p>
          </div>
          <span [class.safe]="row.currentCondition === 'Normal'">{{ conditionBadge(row.currentCondition) }}</span>
        </header>
        @if (row.currentEvidence; as current) {
          <div class="critical-reading">
            <section><small>Current value</small><b>{{ measuredValue(current) }}</b></section>
            <section><small>Warning threshold</small><b>{{ thresholdValue(current.warningThreshold, current) }}</b></section>
            <section><small>Critical threshold</small><b>{{ thresholdValue(current.criticalThreshold, current) }}</b></section>
            <section><small>Current classification</small><b>{{ conditionLabel(row.currentCondition) }}</b></section>
            <section><small>Latest reading at</small><b>{{ current.measuredAt.toLocaleString() }}</b></section>
            <section><small>Device connection</small><b>{{ connectionLabel(row.currentConnection?.status) }}</b></section>
            <section><small>Last connection</small><b>{{ row.currentConnection?.lastHeartbeatAt?.toLocaleString() || 'Not available' }}</b></section>
          </div>
          <p class="contract-note">{{ row.currentCondition === 'Normal' ? 'A recent reading, an online device and the active rules support a Normal classification.' : 'The available data does not confirm that the zone is safe.' }}</p>
        } @else {
          <p class="contract-note">The current device reading is not available.</p>
        }
      </article>

      <article class="critical-evidence">
        <header>
          <div>
            <h3>Critical response actions <resq-help-tip label="What does authorizing do?">Authorizing records a human decision. It does not confirm that the buzzer, LED or other device actually ran.</resq-help-tip></h3>
            <p>Automatic responses that need a person to approve or reject them.</p>
          </div>
          <span>Human decision required</span>
        </header>
        @if (row.responseExecutions.length) {
          @for (execution of row.responseExecutions; track execution.responseExecutionId) {
            <div class="critical-reading">
              <section><small>Action</small><b>{{ actionLabel(execution.action.actionCode) }}</b><em translate="no">{{ execution.action.actionCode }}</em></section>
              <section><small>Target device</small><b><a [routerLink]="['/devices', execution.action.targetDeviceId]" translate="no">{{ execution.action.targetDeviceId }}</a></b></section>
              <section><small>Target capability</small><b translate="no">{{ execution.action.targetCapabilityCode }}</b></section>
              <section><small>Authorization mode</small><b>{{ execution.action.authorizationMode === 'HUMAN_REQUIRED' ? 'Human required' : 'Automatic' }}</b></section>
              <section><small>Status</small><b>{{ execution.status }}</b></section>
              <section><small>Requested at</small><b>{{ execution.requestedAt.toLocaleString() }}</b></section>
              @if (execution.alertId) {<section><small>Alert</small><b><a [routerLink]="['/alerts', execution.alertId]" translate="no">{{ execution.alertId }}</a></b></section>}
              @if (execution.authorization) {
                <section><small>{{ execution.authorization.decision === 'APPROVED' ? 'Authorized by' : 'Rejected by' }}</small><b>{{ workspace.actorLabel(execution.authorization.decidedByUserId) }}</b></section>
                <section><small>{{ execution.authorization.decision === 'APPROVED' ? 'Decision time' : 'Rejected at' }}</small><b>{{ execution.authorization.decidedAt.toLocaleString() }}</b></section>
              } @else {<section><small>Decision</small><b>Waiting for a volunteer</b></section>}
              @if (execution.executionRequestedAt) {<section><small>Execution requested</small><b>{{ execution.executionRequestedAt.toLocaleString() }}</b></section>}
              @if (execution.result) {<section><small>Result</small><b>{{ execution.result.message || execution.result.resultCode }}</b></section><section><small>Completed at</small><b>{{ execution.result.completedAt.toLocaleString() }}</b></section>}
              @if (workspace.canAuthorize(execution)) {
                <section class="decision"><small>Decision</small><b><button type="button" (click)="decide(execution.responseExecutionId, 'APPROVED')" [disabled]="busy()">Approve</button> <button type="button" class="secondary" (click)="decide(execution.responseExecutionId, 'REJECTED')" [disabled]="busy()">Reject</button></b></section>
              }
            </div>
          }
        } @else {
          <p class="contract-note">There are no automatic responses linked to this incident.</p>
          @if (row.suggestedAlerts.length) {<p class="contract-note">Open a possible related alert above to review and decide its actions there.</p>}
        }
      </article>

      <div class="grid">
        <article>
          <h3>Incident lifecycle</h3>
          <div class="timeline">
            @if (row.evidence.at(0); as detected) {<div class="done"><i>✓</i><section><b>Critical condition detected</b><small>{{ detected.measuredAt.toLocaleString() }}</small><p>The reading was classified as CRITICAL.</p></section></div>}
            <div class="done"><i>✓</i><section><b>Incident created</b><small>{{ row.incident.createdAt.toLocaleString() }}</small><p>ResQ opened this incident automatically after the critical threshold was reached.</p></section></div>
            <div [class.done]="row.incident.assignedTo"><i>{{ row.incident.assignedTo ? '✓' : '·' }}</i><section><b>Assignment</b><small>{{ row.incident.assignedAt?.toLocaleString() || (row.incident.assignedTo ? 'Recorded' : 'Pending') }}</small><p>{{ row.assigneeLabel }}</p></section></div>
            @for (execution of row.responseExecutions; track execution.responseExecutionId) {
              <div [class.done]="execution.authorization"><i>{{ execution.authorization ? '✓' : '·' }}</i><section><b>{{ actionLabel(execution.action.actionCode) }}</b><small>{{ execution.authorization?.decidedAt?.toLocaleString() || 'Authorization pending' }}</small><p>{{ execution.authorization ? (execution.authorization.decision === 'APPROVED' ? 'Approved by' : 'Rejected by') + ' ' + workspace.actorLabel(execution.authorization.decidedByUserId) : 'Volunteer decision required.' }}</p></section></div>
              @if (execution.result) {<div class="done"><i>✓</i><section><b>Action result</b><small>{{ execution.result.completedAt.toLocaleString() }}</small><p>{{ execution.result.message || execution.result.resultCode }}</p></section></div>}
            }
            @for (action of row.incident.humanActions; track action.id) {<div class="done"><i>✓</i><section><b>{{ actionLabel(action.actionCode) }}</b><small>{{ action.performedAt.toLocaleString() }}</small><p>{{ action.notes || 'Action recorded.' }}</p></section></div>}
            <div [class.done]="row.incident.safetyVerified"><i>{{ row.incident.safetyVerified ? '✓' : '·' }}</i><section><b>Safety verification</b><small>{{ row.incident.safeAt?.toLocaleString() || 'Not verified' }}</small><p>{{ row.incident.safetyVerified ? (verifiedAgainstReplacementRule(row) ? 'The server confirmed a recent normal reading, an online device and the active rule that replaced the original one. The original detection evidence is kept.' : 'The server confirmed a recent normal reading, an online device and the linked rule.') : 'The server has not confirmed a safe condition yet.' }}</p></section></div>
            <div [class.done]="row.incident.status === 'RESOLVED' || row.incident.status === 'CLOSED'"><i>{{ row.incident.resolvedAt ? '✓' : '·' }}</i><section><b>Resolution</b><small>{{ row.incident.resolvedAt?.toLocaleString() || 'Pending' }}</small><p>{{ row.incident.resolutionNotes || 'Resolution notes have not been registered yet.' }}</p></section></div>
            <div [class.done]="row.incident.status === 'CLOSED'"><i>{{ row.incident.status === 'CLOSED' ? '✓' : '·' }}</i><section><b>Closure</b><small>{{ row.incident.status === 'CLOSED' ? 'Closed' : 'Pending' }}</small><p>Closure is available only after resolution.</p></section></div>
          </div>
        </article>

        <aside>
          <h3>Incident context</h3>
          <dl>
            <dt>Type</dt><dd>{{ row.typeLabel }}</dd>
            <dt>Risk detection</dt><dd translate="no">{{ row.incident.riskDetectionId || '—' }}</dd>
            <dt>Risk level</dt><dd>{{ row.levelLabel }}</dd>
            <dt>Status</dt><dd>{{ row.statusLabel }}</dd>
            <dt>Assigned to</dt><dd>{{ row.assigneeLabel }}</dd>
            <dt>Assigned at</dt><dd>{{ row.incident.assignedAt?.toLocaleString() || '—' }}</dd>
            <dt>Current condition</dt><dd>{{ conditionLabel(row.currentCondition) }}</dd>
            <dt>Safe at</dt><dd>{{ row.incident.safeAt?.toLocaleString() || '—' }}</dd>
            <dt>Building</dt><dd>@if (row.location.buildingId) {<a [routerLink]="['/buildings', row.location.buildingId]">{{ row.location.buildingName }}</a>} @else { {{ row.location.buildingName }} }</dd>
            <dt>Floor</dt><dd>{{ row.location.floorLabel || '—' }}</dd>
            <dt>Zone</dt><dd><a [routerLink]="['/spaces', row.location.zoneId]">{{ row.location.zoneName }}</a></dd>
            <dt>Created</dt><dd>{{ row.incident.createdAt.toLocaleString() }}</dd>
            <dt>Resolved</dt><dd>{{ row.incident.resolvedAt?.toLocaleString() || '—' }}</dd>
            <dt>Resolved by</dt><dd>{{ row.incident.resolvedBy ? workspace.actorLabel(row.incident.resolvedBy) : '—' }}</dd>
          </dl>
          <p class="contract-note">Assignment, actions, safety verification, resolution and closure are saved with the signed-in user.</p>
        </aside>
      </div>
    } @else {
      <div class="not-found"><h2>Incident not found</h2><a routerLink="/incidents">Back to Incidents</a></div>
    }
  `,
  styleUrls: ['./incident-detail.page.scss', './incidents.readability.scss', './incident-guide.scss'],
})
export class IncidentDetailPage implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly snack = inject(MatSnackBar);
  readonly workspace = inject(IncidentWorkspaceFacade);
  readonly busy = signal(false);
  readonly showResolve = signal(false);
  readonly showAction = signal(false);
  readonly showGuide = signal(true);
  readonly actionOptions = INCIDENT_ACTION_OPTIONS;
  readonly otherActionCode = OTHER_ACTION_CODE;
  readonly actionCode = signal('');
  readonly customActionCode = signal('');
  readonly selectedActionOption = computed(() =>
    INCIDENT_ACTION_OPTIONS.find((option) => option.code === this.actionCode()),
  );
  readonly resolvedActionCode = computed(() => {
    const code = this.actionCode();
    if (!code) return undefined;
    return code === OTHER_ACTION_CODE ? normalizeCustomActionCode(this.customActionCode()) : code;
  });
  readonly guideSteps = computed<GuideStep[]>(() => {
    const row = this.workspace.detail();
    return row ? buildGuideSteps(row) : [];
  });
  readonly currentStep = computed(() => this.guideSteps().find((step) => step.state === 'current'));
  resolutionNotes = '';
  actionNotes = '';
  private incidentId = '';
  private refreshTimer?: ReturnType<typeof setInterval>;

  ngOnInit(): void {
    this.incidentId = this.route.snapshot.paramMap.get('incidentId') ?? '';
    this.reload();
    this.refreshTimer = setInterval(() => {
      if (!this.busy() && !this.showResolve() && !this.showAction()) this.reload();
    }, 15_000);
  }

  ngOnDestroy(): void {
    if (this.refreshTimer) clearInterval(this.refreshTimer);
  }

  openAction(): void {
    this.showResolve.set(false);
    this.showAction.set(true);
  }

  openResolve(): void {
    this.showAction.set(false);
    this.showResolve.set(true);
  }

  assignedToSomeoneElse(row: IncidentWorkspaceDetail): boolean {
    return !!row.incident.assignedTo && this.hasKnownUser() && !this.workspace.isAssignedToCurrentUser(row);
  }

  assignToMe(): void {
    this.busy.set(true);
    this.workspace.assignToCurrentUser().subscribe({
      next: () => {
        this.busy.set(false);
        this.reload();
        this.notify('Incident assigned to your user.', 'Close', { duration: 2200 });
      },
      error: (error: { message?: string }) => {
        this.busy.set(false);
        this.notify(error.message ?? 'Incident assignment failed.', 'Close', { duration: 3500 });
      },
    });
  }

  resolve(): void {
    const notes = this.resolutionNotes.trim();
    if (!notes) return;
    this.busy.set(true);
    this.workspace.resolve(notes).subscribe({
      next: () => {
        this.busy.set(false);
        this.showResolve.set(false);
        this.resolutionNotes = '';
        this.reload();
        this.notify('Incident resolved.', 'Close', { duration: 2200 });
      },
      error: (error: { message?: string }) => {
        this.busy.set(false);
        this.notify(error.message ?? 'Incident resolution failed.', 'Close', { duration: 3500 });
      },
    });
  }

  /** True when the latest safe verification used the rule that superseded the detection's rule. */
  verifiedAgainstReplacementRule(row: IncidentWorkspaceDetail): boolean {
    const latest = row.incident.safetyVerifications.at(-1);
    return !!latest?.safe && latest.linkedRuleSuperseded;
  }

  verifySafe(): void {
    this.busy.set(true);
    this.workspace.verifySafe().subscribe({
      next: (verification) => {
        this.busy.set(false);
        this.reload();
        this.notify(verificationMessage(verification), 'Close', { duration: 4000 });
      },
      error: (error: { message?: string }) => {
        this.busy.set(false);
        this.notify(error.message ?? 'Safety verification failed.', 'Close', { duration: 3500 });
      },
    });
  }

  recordAction(): void {
    const code = this.resolvedActionCode();
    if (!code) return;
    this.busy.set(true);
    this.workspace.recordHumanAction(code, this.actionNotes.trim() || undefined).subscribe({
      next: () => {
        this.busy.set(false);
        this.showAction.set(false);
        this.actionCode.set('');
        this.customActionCode.set('');
        this.actionNotes = '';
        this.reload();
        this.notify('Operational action recorded.', 'Close', { duration: 2200 });
      },
      error: (error: { message?: string }) => {
        this.busy.set(false);
        this.notify(error.message ?? 'Could not record the action.', 'Close', { duration: 3500 });
      },
    });
  }

  decide(executionId: string, decision: 'APPROVED' | 'REJECTED'): void {
    this.busy.set(true);
    this.workspace.decideAuthorization(executionId, decision).subscribe({
      next: () => {
        this.busy.set(false);
        this.reload();
        this.notify(
          decision === 'APPROVED'
            ? 'Authorization approved. Physical execution is not confirmed.'
            : 'Critical action rejected.',
          'Close',
          { duration: 2600 },
        );
      },
      error: (error: { message?: string }) => {
        this.busy.set(false);
        this.notify(error.message ?? 'Authorization failed.', 'Close', { duration: 3500 });
      },
    });
  }

  closeIncident(): void {
    if (!window.confirm(this.language.translateText('Close this resolved incident? This transition is final in the current workflow.'))) return;
    this.busy.set(true);
    this.workspace.close().subscribe({
      next: () => {
        this.busy.set(false);
        this.reload();
        this.notify('Incident closed.', 'Close', { duration: 2200 });
      },
      error: (error: { message?: string }) => {
        this.busy.set(false);
        this.notify(error.message ?? 'Incident closure failed.', 'Close', { duration: 3500 });
      },
    });
  }

  actionLabel(value: string): string {
    return incidentActionLabel(value);
  }

  variableLabel(evidence: IncidentWorkspaceEvidence): string {
    return monitoringVariableLabel(evidence.variableType || evidence.metric);
  }

  measuredValue(evidence: IncidentWorkspaceEvidence): string {
    const variable = evidence.variableType || evidence.metric;
    const value = monitoringValueLabel(variable, evidence.value);
    if (!Number.isFinite(evidence.value) || /[A-Za-z]/.test(value)) return value;
    return withUnit(value, variable, evidence.unit);
  }

  thresholdValue(threshold: number | undefined, evidence: IncidentWorkspaceEvidence): string {
    if (threshold === undefined || threshold === null || !Number.isFinite(threshold)) return 'Not configured';
    return withUnit(String(threshold), evidence.variableType || evidence.metric, evidence.unit);
  }

  operatorLabel(operator?: string): string {
    const labels: Record<string, string> = {
      GREATER_THAN: 'Greater than',
      GREATER_THAN_OR_EQUAL: 'Greater than or equal to',
      LESS_THAN: 'Less than',
      LESS_THAN_OR_EQUAL: 'Less than or equal to',
      EQUAL: 'Equal to',
    };
    return operator ? labels[operator] ?? operator : 'Operator not available';
  }

  connectionLabel(status?: string): string {
    const labels: Record<string, string> = {
      ONLINE: 'Online',
      OFFLINE: 'Offline',
      TIMEOUT: 'Not responding',
    };
    return status ? labels[status] ?? 'Unknown' : 'Unknown';
  }

  conditionLabel(condition: IncidentWorkspaceDetail['currentCondition']): string {
    const labels: Record<IncidentWorkspaceDetail['currentCondition'], string> = {
      Normal: 'Normal',
      Warning: 'Warning',
      Critical: 'Critical',
      Offline: 'Device offline',
      Timeout: 'Device not responding',
      Unknown: 'Not verified',
    };
    return labels[condition];
  }

  conditionBadge(condition: IncidentWorkspaceDetail['currentCondition']): string {
    if (condition === 'Normal') return 'Verified normal';
    if (condition === 'Warning' || condition === 'Critical') return 'Unsafe';
    return 'Not verified';
  }

  private readonly language = inject(LanguageService);
  private readonly users = inject(UserFacade);

  /** Snack bars render outside the translated page, so their text is translated here. */
  private notify(message: string, action: string, config: { duration: number }): void {
    this.snack.open(this.language.translateText(message), this.language.translateText(action), config);
  }

  private hasKnownUser(): boolean {
    return !!this.users.profile()?.userId;
  }

  private reload(): void {
    if (this.incidentId) this.workspace.loadDetail(this.incidentId).subscribe({ error: () => undefined });
  }
}

function verificationMessage(verification: IncidentSafetyVerificationRecord): string {
  if (!verification.linkedRuleSuperseded) {
    return verification.safe ? 'Server verified a safe condition.' : verification.reason;
  }
  if (verification.safe) {
    return 'Server verified a safe condition against the active rule that replaced the original one.';
  }
  return verification.evaluatedRuleIds.length
    ? 'The latest reading still meets the active rule that replaced the original one.'
    : 'The original rule is no longer active and no active rule replaces it for this zone.';
}

function withUnit(value: string, variableType: string, unit?: string): string {
  if (!unit) return value;
  const label = monitoringUnitLabel(variableType, unit);
  const display = label === unit ? FALLBACK_UNITS[unit.trim().toUpperCase()] ?? unit : label;
  if (!display) return value;
  return display === '%' || display === '°C' ? `${value} ${display}` : `${value} ${display}`;
}

const FALLBACK_UNITS: Record<string, string> = {
  C: '°C',
  CELSIUS: '°C',
  PERCENT: '%',
  DBM: 'dBm',
  BOOLEAN: '',
  PPM: 'ppm',
};

function buildGuideSteps(row: IncidentWorkspaceDetail): GuideStep[] {
  const status = row.incident.status;
  const resolved = status === 'RESOLVED' || status === 'CLOSED';
  const actions = row.incident.humanActions.filter((action) => action.actionCode.toUpperCase() !== 'INCIDENT_RELEASED');
  const done: Record<GuideStepKey, boolean> = {
    detected: true,
    assign: !!row.incident.assignedTo || resolved,
    act: actions.length > 0 || resolved || row.incident.safetyVerified,
    verify: row.incident.safetyVerified || resolved,
    resolve: resolved,
    close: status === 'CLOSED',
  };
  const definitions: Array<Omit<GuideStep, 'state'>> = [
    {
      key: 'detected',
      title: 'Detection',
      summary: 'Opened automatically',
      detail: 'A sensor crossed the critical threshold and ResQ opened this incident on its own.',
    },
    {
      key: 'assign',
      title: 'Take the incident',
      summary: 'Assign to me',
      detail: 'Press "Assign to me" so the team knows who is handling it. Only the assigned person can record actions.',
    },
    {
      key: 'act',
      title: 'Record what you did',
      summary: 'Recommended',
      detail: 'Each time you do something on site, such as inspecting or ventilating the zone, press "Record action" and pick it from the list.',
    },
    {
      key: 'verify',
      title: 'Confirm it is safe',
      summary: 'Verify safe',
      detail: 'When the zone looks normal, press "Verify safe". The server checks that the latest reading is below the threshold and that the ESP32 is online.',
    },
    {
      key: 'resolve',
      title: 'Resolve',
      summary: 'Write the outcome',
      detail: 'Press "Resolve incident" and write what was verified and how it was solved. Critical incidents need a successful safety check first.',
    },
    {
      key: 'close',
      title: 'Close',
      summary: 'Final step',
      detail: 'Press "Close incident" to finish. A closed incident becomes read-only and stays in the history.',
    },
  ];
  let currentAssigned = false;
  return definitions.map((definition) => {
    let state: GuideStepState = 'pending';
    if (done[definition.key]) state = 'done';
    else if (!currentAssigned) {
      state = 'current';
      currentAssigned = true;
    }
    return { ...definition, state };
  });
}
