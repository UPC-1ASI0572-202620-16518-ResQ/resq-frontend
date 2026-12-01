import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { firstValueFrom, of, throwError } from 'rxjs';
import { LoginPage } from './login.page';
import { AuthSessionFacade } from './auth-session.facade';
import { IamFacade } from './data-access/iam.facade';
import { IAM_GATEWAY } from './data-access/iam.gateway';
import { UserFacade } from '../users/data-access/user.facade';
import { USER_GATEWAY } from '../users/data-access/user.gateway';

describe('Login error recovery', () => {
  afterEach(() => { TestBed.resetTestingModule(); localStorage.clear(); });

  function setup(language = 'en') {
    localStorage.clear();
    localStorage.setItem('resq-language', language);
    const session = { userId: 1, username: 'fixture', token: 'fixture-token', role: 'volunteer' };
    const profile = { userId: '1', firstName: 'Test', lastName: 'User', contactInformation: { email: 'test@example.invalid' }, preferences: {} };
    const authenticate = vi.fn(() => of(session));
    const getMyProfile = vi.fn(() => of(profile));
    TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [provideRouter([]), IamFacade, UserFacade,
        { provide: IAM_GATEWAY, useValue: { authenticate } },
        { provide: USER_GATEWAY, useValue: { getMyProfile } }],
    });
    return { authenticate, getMyProfile, facade: TestBed.inject(AuthSessionFacade), profile };
  }

  it.each(['en', 'es'])('renders the rejected credentials error in %s after session cleanup', async language => {
    const { authenticate, getMyProfile } = setup(language);
    const error = { status: 401, code: 'UNAUTHORIZED', message: 'Invalid username or password', fieldErrors: [] };
    authenticate.mockImplementation(() => throwError(() => error));
    const fixture = TestBed.createComponent(LoginPage);
    fixture.componentInstance.form.setValue({ username: 'wrong', password: 'wrong' });
    fixture.componentInstance.submit();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent.trim())
      .toBe(language === 'es' ? 'Usuario o contraseña incorrectos' : error.message);
    expect(localStorage.getItem('resq.auth.session')).toBeNull();
    expect(getMyProfile).not.toHaveBeenCalled();
    expect(fixture.componentInstance.session.loading()).toBe(false);
  });

  it('can authenticate after a failed attempt and clears stale errors on sign-out', async () => {
    const { authenticate, facade, profile } = setup();
    authenticate.mockImplementationOnce(() => throwError(() => ({ status: 401, code: 'UNAUTHORIZED', message: 'Invalid username or password', fieldErrors: [] })));
    await expect(firstValueFrom(facade.signIn('wrong', 'wrong'))).rejects.toHaveProperty('status', 401);
    expect(facade.error()?.status).toBe(401);
    await expect(firstValueFrom(facade.signIn('fixture', 'fixture'))).resolves.toEqual(profile);
    expect(facade.authenticated()).toBe(true);
    expect(facade.error()).toBeUndefined();
    facade.signOut();
    expect(facade.authenticated()).toBe(false);
    expect(facade.profile()).toBeUndefined();
    expect(facade.error()).toBeUndefined();
  });

  it('clears a partial session but retains a profile-loading error', async () => {
    const { facade, getMyProfile } = setup();
    getMyProfile.mockImplementation(() => throwError(() => ({ status: 503, code: 'UNAVAILABLE', message: 'Profile unavailable', fieldErrors: [] })));
    await expect(firstValueFrom(facade.signIn('fixture', 'fixture'))).rejects.toHaveProperty('status', 503);
    expect(facade.authenticated()).toBe(false);
    expect(facade.profile()).toBeUndefined();
    expect(facade.error()?.message).toBe('Profile unavailable');
    facade.signOut();
    expect(facade.error()).toBeUndefined();
  });
});
