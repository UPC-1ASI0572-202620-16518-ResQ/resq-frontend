import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Output,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';

import {
  RouterLink,
  RouterLinkActive,
} from '@angular/router';
import { MatIconModule } from '@angular/material/icon';

import { AlertWorkspaceFacade } from '../../features/alerts/alert-workspace.facade';
import { LanguageService } from '../../core/services/language.service';
import { AuthSessionFacade } from '../../features/auth/auth-session.facade';
import { AuthorizationService } from '../../features/auth/authorization.service';
import { AnalyticsWorkspaceFacade } from '../../features/analytics/analytics-workspace.facade';

interface NavItem {
  key: string;
  label: string;
  icon: string;
  route: string;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

@Component({
  selector: 'resq-sidebar',

  standalone: true,

  imports: [
    RouterLink,
    RouterLinkActive,
    MatIconModule,
  ],

  changeDetection:
    ChangeDetectionStrategy.OnPush,

  template: `
    <a class="brand" routerLink="/dashboard" (click)="navigate.emit()" aria-label="ResQ dashboard">
      <img src="/assets/brand/resq-icon.png" alt="" width="36" height="36" />
      <span><b>ResQ</b><small>IoT Risk Console</small></span>
    </a>

    <nav aria-label="Primary navigation">
      @for (group of groups; track group.label) {
        <p class="group">{{ group.label }}</p>
        @for (item of group.items; track item.route) {
          <a
            [routerLink]="item.route"
            routerLinkActive="active"
            ariaCurrentWhenActive="page"
            (click)="navigate.emit()"
          >
            <mat-icon aria-hidden="true">{{ item.icon }}</mat-icon>
            <span class="nav-label">{{ language.t(item.key, item.label) }}</span>
            @if (item.route === '/alerts' && alertCount()) {
              <em [attr.aria-label]="alertCount() + ' active alerts'">{{ alertCount() }}</em>
            }
            @if (item.route === '/incidents' && openIncidents()) {
              <em class="soft">{{ openIncidents() }}</em>
            }
          </a>
        }
      }
    </nav>

    <section class="fleet" aria-label="Fleet status">
      <div class="fleet-head">
        <span class="pulse" [class.ok]="onlineDevices() > 0" aria-hidden="true"></span>
        <b>Fleet status</b>
      </div>
      <div class="fleet-bar" role="img" [attr.aria-label]="onlineDevices() + ' of ' + totalDevices() + ' devices online'">
        <i [style.width.%]="onlinePercent()"></i>
      </div>
      <small><b>{{ onlineDevices() }}</b> / {{ totalDevices() }} devices online</small>
    </section>

    <section class="mobile-account" aria-label="Account">
      <a routerLink="/settings" (click)="navigate.emit()" class="mobile-user">
        <span class="avatar">{{ initials() }}</span>
        <div><b>{{ userName() }}</b><small>{{ roleLabel() }}</small></div>
        <mat-icon>chevron_right</mat-icon>
      </a>
    </section>
  `,

  styleUrl:
    './sidebar.component.scss',
})
export class SidebarComponent implements OnInit {

  @Output()
  navigate =
    new EventEmitter<void>();

  readonly alerts = inject(AlertWorkspaceFacade);
  private readonly analytics = inject(AnalyticsWorkspaceFacade);
  private readonly session = inject(AuthSessionFacade);
  private readonly authorization = inject(AuthorizationService);
  readonly language = inject(LanguageService);
  readonly userName = computed(() => this.session.fullName() || this.session.username() || 'ResQ user');
  readonly initials = computed(() => this.userName().split(/\s+/).slice(0, 2).map(part => part.charAt(0)).join('').toUpperCase());
  readonly roleLabel = this.authorization.roleLabel;

  readonly logoFailed =
    signal(
      false,
    );

  readonly activeAlerts = computed(() =>
    this.alerts.rows().filter((alert) => alert.status === 'ACTIVE'),
  );
  readonly alertCount = computed(() => this.activeAlerts().length);
  readonly openIncidents = computed(() => this.analytics.incidents()
    .filter((row) => row.incident.status === 'ACTIVE' || row.incident.status === 'IN_PROGRESS').length);
  readonly totalDevices = computed(() => this.analytics.devices().length);
  readonly onlineDevices = computed(() => this.analytics.devices().filter((row) => row.connection?.status === 'ONLINE').length);
  readonly onlinePercent = computed(() => this.totalDevices() ? Math.round(this.onlineDevices() / this.totalDevices() * 100) : 0);

  ngOnInit(): void {
    if (!this.alerts.rows().length) this.alerts.loadAlerts().subscribe({ error: () => undefined });
  }

  readonly groups: NavGroup[] = [
    {
      label: 'Overview',
      items: [
        {
          key: 'dashboard',
          label: 'Dashboard',
          icon: 'space_dashboard',
          route: '/dashboard',
        },
        {
          key: 'analytics',
          label: 'Analytics',
          icon: 'insights',
          route: '/analytics',
        },
      ],
    },
    {
      label: 'Response',
      items: [
        {
          key: 'alerts',
          label: 'Alerts',
          icon: 'notifications_active',
          route: '/alerts',
        },
        {
          key: 'incidents',
          label: 'Incidents',
          icon: 'assignment_late',
          route: '/incidents',
        },
      ],
    },
    {
      label: 'Infrastructure',
      items: [
        {
          key: 'monitoring',
          label: 'Floor Monitoring',
          icon: 'layers',
          route: '/monitoring',
        },
        {
          key: 'buildings',
          label: 'Buildings',
          icon: 'apartment',
          route: '/buildings',
        },
        {
          key: 'spaces',
          label: 'Spaces',
          icon: 'grid_view',
          route: '/spaces',
        },
        {
          key: 'devices',
          label: 'Devices',
          icon: 'sensors',
          route: '/devices',
        },
      ],
    },
    {
      label: 'Account',
      items: [
        {
          key: 'settings',
          label: 'Settings',
          icon: 'tune',
          route: '/settings',
        },
      ],
    },
  ];
}
