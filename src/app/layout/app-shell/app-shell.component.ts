import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  OnInit,
  inject,
  signal,
} from '@angular/core';

import {
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { MatIconModule } from '@angular/material/icon';

import {
  AuthSessionFacade,
} from '../../features/auth/auth-session.facade';

import {
  SidebarComponent,
} from '../sidebar/sidebar.component';

import {
  TopbarComponent,
} from '../topbar/topbar.component';
import { TranslatePageDirective } from '../../shared/directives/translate-page.directive';
import { AnalyticsWorkspaceFacade } from '../../features/analytics/analytics-workspace.facade';
import { BuildingStoreService } from '../../core/services/building-store.service';
import { mapCatalogBuildingToPresentation } from '../../features/buildings/building-legacy.mapper';
import { FloorPlanLocalStorageService } from '../../core/services/floor-plan-local-storage.service';

@Component({
  selector:
    'resq-app-shell',

  standalone:
    true,

  hostDirectives: [TranslatePageDirective],

  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatIconModule,
    SidebarComponent,
    TopbarComponent,
  ],

  changeDetection:
    ChangeDetectionStrategy.OnPush,

  template: `
    <a class="skip" href="#resq-main">Skip to content</a>

    <aside
      [class.open]="menuOpen()"
      aria-label="Navigation"
    >
      <resq-sidebar
        (navigate)="
          menuOpen.set(false)
        "
      />
    </aside>

    @if (menuOpen()) {

      <button
        class="backdrop"
        aria-label="Close navigation"
        (click)="
          menuOpen.set(false)
        "
      >
      </button>
    }

    <section class="workspace">

      <resq-topbar
        (menuClick)="
          menuOpen.update(
            value => !value
          )
        "
      />

      <main id="resq-main" tabindex="-1">
        <router-outlet />
      </main>

    </section>

    <nav class="tabbar" aria-label="Quick navigation">
      @for (item of tabs; track item.route) {
        <a [routerLink]="item.route" routerLinkActive="active" ariaCurrentWhenActive="page">
          <mat-icon aria-hidden="true">{{ item.icon }}</mat-icon>
          <span>{{ item.label }}</span>
        </a>
      }
      <button type="button" (click)="menuOpen.set(true)" aria-label="Open navigation">
        <mat-icon aria-hidden="true">menu</mat-icon>
        <span>More</span>
      </button>
    </nav>
  `,

  styles: [
    `
      :host {
        display: flex;
        min-height: 100dvh;
        background: var(--rq-bg);
      }

      .skip {
        position: fixed;
        left: 12px;
        top: -60px;
        z-index: 100;
        padding: 10px 14px;
        border-radius: 10px;
        background: var(--rq-nav);
        color: #fff;
        font-weight: 700;
        text-decoration: none;
      }

      .skip:focus {
        top: 12px;
      }

      aside {
        position: fixed;
        inset: 0 auto 0 0;
        width: 248px;
        background:
          radial-gradient(120% 60% at 0% 0%, rgb(99 102 241 / 22%), transparent 60%),
          linear-gradient(180deg, var(--rq-nav), var(--rq-nav-2));
        border-right: 1px solid #ffffff0f;
        z-index: 50;
      }

      .workspace {
        margin-left: 248px;
        min-width: 0;
        width: calc(100% - 248px);
      }

      main {
        min-height:
          calc(100dvh - 64px);
        padding:
          22px 24px 36px;
        max-width: 1600px;
        margin: 0 auto;
        outline: none;
      }

      .backdrop {
        display: none;
      }

      .tabbar {
        display: none;
      }

      @media(max-width: 800px) {

        aside {
          width: min(290px, 86vw);
          transform:
            translateX(-100%);
          transition: transform .22s ease;
        }

        aside.open {
          transform: none;
          box-shadow: 0 0 60px rgb(0 0 0 / 35%);
        }

        .backdrop {
          display: block;
          position: fixed;
          inset: 0;
          border: 0;
          background: rgb(11 16 36 / 55%);
          backdrop-filter: blur(2px);
          z-index: 45;
        }

        .workspace {
          margin-left: 0;
          width: 100%;
        }

        main {
          padding: 14px 12px calc(84px + env(safe-area-inset-bottom));
        }

        .tabbar {
          position: fixed;
          inset: auto 0 0 0;
          z-index: 40;
          display: grid;
          grid-template-columns: repeat(5, 1fr);
          padding: 6px 6px calc(6px + env(safe-area-inset-bottom));
          background: rgb(255 255 255 / 94%);
          backdrop-filter: blur(12px);
          border-top: 1px solid var(--rq-border);
        }

        .tabbar a,
        .tabbar button {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 2px;
          padding: 6px 2px;
          border: 0;
          border-radius: 10px;
          background: transparent;
          color: var(--rq-muted);
          font-size: 10.5px;
          font-weight: 700;
          text-decoration: none;
        }

        .tabbar mat-icon {
          font-size: 22px;
          width: 22px;
          height: 22px;
        }

        .tabbar a.active {
          color: var(--rq-primary);
          background: var(--rq-primary-soft);
        }
      }
    `,
  ],
})
export class AppShellComponent
  implements OnInit {

  private readonly session =
    inject(
      AuthSessionFacade,
    );

  private readonly analytics = inject(AnalyticsWorkspaceFacade);
  private readonly buildingProjection = inject(BuildingStoreService);
  private readonly localPlans = inject(FloorPlanLocalStorageService);

  readonly tabs = [
    {
      label: 'Home',
      icon: 'space_dashboard',
      route: '/dashboard',
    },
    {
      label: 'Alerts',
      icon: 'notifications_active',
      route: '/alerts',
    },
    {
      label: 'Devices',
      icon: 'sensors',
      route: '/devices',
    },
    {
      label: 'Analytics',
      icon: 'insights',
      route: '/analytics',
    },
  ];

  readonly menuOpen =
    signal(
      false,
    );

  ngOnInit():
    void {

    /* Restore the authenticated user's presentation profile. */
    this.session
      .ensureProfileLoaded()
      .subscribe({

        error:
          () => {

            /*
             * Route protection will be connected
             * once the backend session/token
             * contract is finalized.
             *
             * We intentionally do not invent a
             * token-persistence strategy here.
             */
          },
      });

    this.analytics.load().subscribe({
      next: () => {
        this.buildingProjection.replaceBuildings(
          this.analytics.buildings().map((building) =>
            mapCatalogBuildingToPresentation(building, this.analytics.alerts()),
          ),
        );
        for (const building of this.buildingProjection.buildings()) {
          for (const floor of building.floors) {
            this.localPlans.restoreToStore(this.buildingProjection, building.id, floor.id);
          }
        }
      },
      error: () => undefined,
    });
  }

  @HostListener(
    'window:resize',
  )
  resize():
    void {

    if (
      innerWidth > 800
    ) {

      this.menuOpen.set(
        false,
      );
    }
  }
}
