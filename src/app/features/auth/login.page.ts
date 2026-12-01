import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';

import {
  FormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';

import {
  Router,
} from '@angular/router';

import {
  AuthSessionFacade,
} from './auth-session.facade';
import { TranslatePageDirective } from '../../shared/directives/translate-page.directive';

@Component({
  selector:
    'resq-login-page',

  standalone:
    true,

  hostDirectives: [TranslatePageDirective],

  imports: [
    ReactiveFormsModule,
  ],

  changeDetection:
    ChangeDetectionStrategy.OnPush,

  template: `
    <main>

      <section class="visual">

        <div class="brand"><img src="/assets/brand/resq-logo.png" alt="ResQ" /></div>

        <div class="message">

          <span>
            Connected building intelligence
          </span>

          <h1>
            See risk sooner.<br>
            Respond with confidence.
          </h1>

          <p>
            Monitor every floor, space and sensor
            from one secure operations platform.
          </p>

          <ul class="features">
            <li><span class="material-icons" aria-hidden="true">thermostat</span><div><b>Live sensor telemetry</b><small>Temperature, humidity, gas, motion and Wi-Fi per space</small></div></li>
            <li><span class="material-icons" aria-hidden="true">notifications_active</span><div><b>Threshold-based alerts</b><small>Know what happened, where and what to check</small></div></li>
            <li><span class="material-icons" aria-hidden="true">assignment_late</span><div><b>Incident follow-up</b><small>Track every situation until it is resolved</small></div></li>
          </ul>

        </div>

        <div class="grid-art"></div>

      </section>

      <section class="login">

        <form
          [formGroup]="form"
          (ngSubmit)="submit()"
        >

          <div class="mobile-brand"><img src="/assets/brand/resq-icon.png" alt="ResQ" /></div>

          <h2>
            Welcome back
          </h2>

          <p>
            Sign in to continue to your
            monitoring workspace.
          </p>

          <label>
            Username

            <input
              type="text"
              formControlName="username"
              autocomplete="username"
            />
          </label>

          <label>
            Password

            <input
              type="password"
              formControlName="password"
              autocomplete="current-password"
            />
          </label>

          @if (formError()) {

            <div class="error" role="alert">
              {{ formError() }}
            </div>
          }

          @if (session.error(); as authError) {

            <div class="error" role="alert">
              {{ authError.message }}
            </div>
          }

          <button
            type="submit"
            [disabled]="
              form.invalid ||
              session.loading()
            "
          >
            {{
              session.loading()
                ? 'Signing in...'
                : 'Sign in'
            }}
          </button>

          <a class="prototype-link" href="/prototype"><span class="material-icons" aria-hidden="true">sensors</span>View the live IoT prototype (no sign-in)</a>

          <small class="copyright">
            © 2026 ResQ ·
            Secure building intelligence
          </small>

        </form>

      </section>

    </main>
  `,

  styleUrl:
    './login.page.scss',
})
export class LoginPage {

  private readonly fb =
    inject(
      FormBuilder,
    );

  private readonly router =
    inject(
      Router,
    );

  readonly session =
    inject(
      AuthSessionFacade,
    );

  readonly formError =
    signal(
      '',
    );

  readonly form =
    this.fb
      .nonNullable
      .group({

        username: [
          '',
          Validators.required,
        ],

        password: [
          '',

          Validators.required,
        ],
      });

  submit():
    void {

    this.formError.set(
      '',
    );

    this.session
      .clearError();

    if (
      this.form.invalid
    ) {

      this.form
        .markAllAsTouched();

      this.formError.set(
        'Enter your username and password.',
      );

      return;
    }

    const {
      username,
      password,
    } =
      this.form
        .getRawValue();

    this.session
      .signIn(
        username,
        password,
      )
      .subscribe({

        next:
          () => {

            void this.router
              .navigateByUrl(
                '/dashboard',
              );
          },

        error:
          () => {

            /*
             * Error presentation is provided by
             * AuthSessionFacade.error().
             */
          },
      });
  }
}
