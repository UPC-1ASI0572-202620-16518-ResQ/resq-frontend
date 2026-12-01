import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Inject, Injectable } from '@angular/core';
import { Observable, catchError, map, of, switchMap, throwError } from 'rxjs';
import { ApiError } from '../api/api-error';
import { API_CONFIG, ApiConfig, buildApiUrl } from '../api/api.config';
import { mapHttpError } from '../api/http-error.mapper';
import { PendingFloorPlan, StoredFloorPlan } from './floor-plan-local-storage.service';

interface FloorPlanRemoteResource {
  layout: StoredFloorPlan;
}

@Injectable({ providedIn: 'root' })
export class FloorPlanRemoteService {
  private readonly etags = new Map<string, string | null>();
  constructor(
    private readonly http: HttpClient,
    @Inject(API_CONFIG) private readonly apiConfig: ApiConfig,
  ) {}

  load(buildingId: string, floorLabel: string): Observable<StoredFloorPlan | undefined> {
    const key = this.key(buildingId, floorLabel);
    return this.http.get<FloorPlanRemoteResource>(this.url(buildingId, floorLabel), { observe: 'response' }).pipe(
      map((response) => {
        const layout = this.confirmLayout(response.body, buildingId, floorLabel);
        const etag = response.headers.get('ETag');
        if (etag) this.etags.set(key, etag);
        else this.etags.delete(key);
        return layout;
      }),
      catchError((error) => {
        const mapped = mapHttpError(error);
        if (mapped.status === 404) {
          this.etags.set(key, null);
          return of(undefined);
        }
        return throwError(() => mapped);
      }),
    );
  }

  versionFor(buildingId: string, floorLabel: string): string | null | undefined {
    return this.etags.get(this.key(buildingId, floorLabel));
  }

  syncDraft({ state, baseEtag }: PendingFloorPlan): Observable<StoredFloorPlan> {
    return this.load(state.buildingId, state.floorLabel).pipe(switchMap(remote => {
      // The server may have finished an earlier PUT even if the browser never received its response.
      if (remote && JSON.stringify(remote) === JSON.stringify(state)) return of(remote);
      const version = this.versionFor(state.buildingId, state.floorLabel);
      if ((remote && (!version || baseEtag !== version)) || (!remote && typeof baseEtag === 'string')) {
        return throwError(() => ({
          status: 409, code: 'FLOOR_PLAN_VERSION_CONFLICT',
          message: 'The server plan changed while this draft was pending.', fieldErrors: [],
        }) satisfies ApiError);
      }
      return this.save(state);
    }));
  }

  save(state: StoredFloorPlan): Observable<StoredFloorPlan> {
    const key = this.key(state.buildingId, state.floorLabel);
    const etag = this.etags.get(key);
    const headers = etag ? new HttpHeaders({ 'If-Match': etag }) : undefined;
    return this.http.put<FloorPlanRemoteResource>(
      this.url(state.buildingId, state.floorLabel),
      { layout: state },
      { headers, observe: 'response' },
    ).pipe(
      map((response) => {
        const layout = this.confirmLayout(response.body, state.buildingId, state.floorLabel, state.updatedAt);
        const nextEtag = response.headers.get('ETag');
        if (nextEtag) this.etags.set(key, nextEtag);
        else this.etags.delete(key);
        return layout;
      }),
      catchError((error) => throwError(() => mapHttpError(error))),
    );
  }

  private confirmLayout(
    resource: FloorPlanRemoteResource | null, buildingId: string, floorLabel: string, draftTimestamp?: string,
  ): StoredFloorPlan {
    const layout = resource?.layout;
    if (!layout || layout.version !== 1 || layout.buildingId !== buildingId || layout.floorLabel !== floorLabel ||
        !Array.isArray(layout.elements) || !Array.isArray(layout.spaces) || !Array.isArray(layout.devices) ||
        (draftTimestamp !== undefined && layout.updatedAt !== draftTimestamp)) {
      throw {
        status: 502, code: 'FLOOR_PLAN_UNCONFIRMED',
        message: 'The server did not return the expected floor plan.', fieldErrors: [],
      } satisfies ApiError;
    }
    return layout;
  }

  private url(buildingId: string, floorLabel: string): string {
    return buildApiUrl(
      this.apiConfig,
      `/api/v1/buildings/${buildingId}/floors/${encodeURIComponent(floorLabel)}/plan`,
    );
  }

  private key(buildingId: string, floorLabel: string): string {
    return `${buildingId}:${floorLabel}`;
  }
}
