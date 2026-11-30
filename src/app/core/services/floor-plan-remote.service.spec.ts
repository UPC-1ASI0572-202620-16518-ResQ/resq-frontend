import { HttpErrorResponse, HttpHeaders, HttpResponse } from '@angular/common/http';
import { firstValueFrom, of, throwError } from 'rxjs';
import { FloorPlanRemoteService } from './floor-plan-remote.service';
import { FloorPlanLocalStorageService, StoredFloorPlan } from './floor-plan-local-storage.service';

const layout: StoredFloorPlan = {
  version: 1, buildingId: 'building', floorLabel: 'Level 1', updatedAt: '2026-01-01T00:00:00Z',
  elements: [], spaces: [], devices: [{ deviceId: 'uuid', spaceId: 'zone', position: { x: 30, y: 40 } }],
};
const previous = { ...layout, updatedAt: '2025-12-31T00:00:00Z', devices: [] };
const api = { baseUrl: 'http://localhost', requestTimeoutMs: 1000 };

const response = (state: StoredFloorPlan, etag: string) =>
  new HttpResponse({ body: { layout: state }, headers: new HttpHeaders({ ETag: etag }) });

describe('FloorPlanRemoteService draft synchronization', () => {
  it('persists the draft metadata in the browser, separately from the REST layout', () => {
    const browser = new FloorPlanLocalStorageService();
    expect(browser.saveState(layout, { baseEtag: '"1"' }).ok).toBe(true);
    expect(new FloorPlanLocalStorageService().loadPending('building', 'Level 1'))
      .toEqual({ state: layout, baseEtag: '"1"' });
    browser.saveState(layout);
    expect(browser.loadPending('building', 'Level 1')).toBeUndefined();
  });

  it('retries a failed write with the original ETag and position', async () => {
    const get = vi.fn(() => of(response(previous, '"1"')));
    const put = vi.fn().mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })))
      .mockReturnValueOnce(of(response(layout, '"2"')));
    const service = new FloorPlanRemoteService({ get, put } as never, api);
    const draft = { state: layout, baseEtag: '"1"' };
    await expect(firstValueFrom(service.syncDraft(draft))).rejects.toMatchObject({ status: 500 });
    await expect(firstValueFrom(service.syncDraft(draft))).resolves.toEqual(layout);
    expect(put.mock.calls[1][1]).toEqual({ layout });
    expect(put.mock.calls[1][2].headers.get('If-Match')).toBe('"1"');
  });

  it('does not send a PUT when the server changed', async () => {
    const put = vi.fn();
    const get = vi.fn(() => of(response(previous, '"2"')));
    const service = new FloorPlanRemoteService({ get, put } as never, api);
    await expect(firstValueFrom(service.syncDraft({ state: layout, baseEtag: '"1"' })))
      .rejects.toMatchObject({ status: 409 });
    expect(put).not.toHaveBeenCalled();
  });

  it('acknowledges an earlier write without rewriting the same plan', async () => {
    const put = vi.fn();
    const get = vi.fn(() => of(response(layout, '"2"')));
    const service = new FloorPlanRemoteService({ get, put } as never, api);
    await expect(firstValueFrom(service.syncDraft({ state: layout, baseEtag: '"1"' }))).resolves.toEqual(layout);
    expect(put).not.toHaveBeenCalled();
  });

  it('rejects an unexpected layout instead of marking the floor as synchronized', async () => {
    const get = vi.fn(() => of(response({ ...layout, floorLabel: 'Another floor' }, '"2"')));
    const service = new FloorPlanRemoteService({ get } as never, api);
    await expect(firstValueFrom(service.load('building', 'Level 1')))
      .rejects.toMatchObject({ code: 'FLOOR_PLAN_UNCONFIRMED' });
    expect(service.versionFor('building', 'Level 1')).toBeUndefined();
  });

  it('keeps the original version when a write does not confirm the draft', async () => {
    const get = vi.fn(() => of(response(previous, '"1"')));
    const put = vi.fn(() => of(response(previous, '"2"')));
    const service = new FloorPlanRemoteService({ get, put } as never, api);
    await expect(firstValueFrom(service.syncDraft({ state: layout, baseEtag: '"1"' })))
      .rejects.toMatchObject({ code: 'FLOOR_PLAN_UNCONFIRMED' });
    expect(service.versionFor('building', 'Level 1')).toBe('"1"');
  });
});
