import { Injectable } from '@angular/core';
import {
  FloorPlanElement,
  FloorPlanPoint,
  FloorPlanPosition,
  Space,
} from '../models/resq.models';
import { BuildingStoreService } from './building-store.service';

const STORAGE_PREFIX = 'resq.floor-plan.v1';
const MAX_SERIALIZED_BYTES = 4 * 1024 * 1024;

export interface StoredFloorPlan {
  version: 1;
  buildingId: string;
  floorLabel: string;
  updatedAt: string;
  image?: string;
  elements: FloorPlanElement[];
  spaces: Array<{
    spaceId: string;
    polygon: FloorPlanPoint[];
    type?: Space['type'];
    sensitivity?: Space['sensitivity'];
    thresholds?: Space['thresholds'];
  }>;
  devices: Array<{ deviceId: string; spaceId: string; position: FloorPlanPosition }>;
}

export interface FloorPlanSaveResult {
  ok: boolean;
  message: string;
}

export interface PendingFloorPlan {
  state: StoredFloorPlan;
  baseEtag: string | null | undefined;
}

type CachedFloorPlan = StoredFloorPlan & { pending?: true; baseEtag?: string | null };

@Injectable({ providedIn: 'root' })
export class FloorPlanLocalStorageService {
  save(
    buildingId: string,
    floorLabel: string,
    image: string | undefined,
    elements: FloorPlanElement[],
    spaces: Space[],
  ): FloorPlanSaveResult {
    const state = this.capture(buildingId, floorLabel, image, elements, spaces);

    return this.saveState(state);
  }

  capture(
    buildingId: string,
    floorLabel: string,
    image: string | undefined,
    elements: FloorPlanElement[],
    spaces: Space[],
  ): StoredFloorPlan {
    return {
      version: 1,
      buildingId,
      floorLabel,
      updatedAt: new Date().toISOString(),
      image,
      elements: structuredClone(elements),
      spaces: spaces.map((space) => ({
        spaceId: space.id,
        polygon: structuredClone(space.polygon),
        type: space.type,
        sensitivity: space.sensitivity,
        thresholds: structuredClone(space.thresholds),
      })),
      devices: spaces.flatMap((space) =>
        space.devices
          .filter((device) => Boolean(device.floorPlanPosition))
          .map((device) => ({
            deviceId: device.id,
            spaceId: space.id,
            position: { ...device.floorPlanPosition! },
          })),
      ),
    };
  }

  saveState(state: StoredFloorPlan, pending?: { baseEtag: string | null | undefined }): FloorPlanSaveResult {
    try {
      const serialized = JSON.stringify(pending ? { ...state, pending: true, baseEtag: pending.baseEtag } : state);
      if (new Blob([serialized]).size > MAX_SERIALIZED_BYTES) {
        return {
          ok: false,
          message: 'The local plan is too large. Use a smaller background image (about 2 MB or less).',
        };
      }
      localStorage.setItem(this.key(state.buildingId, state.floorLabel), serialized);
      return {
        ok: true,
        message: 'Plan cached in this browser.',
      };
    } catch {
      return {
        ok: false,
        message: 'The browser could not store this plan. Check storage permissions or use a smaller image.',
      };
    }
  }

  restoreToStore(
    store: BuildingStoreService,
    buildingId: string,
    floorId: string,
  ): boolean {
    const floor = store.getFloor(buildingId, floorId);
    if (!floor) return false;
    const state = this.load(buildingId, floor.name);
    if (!state) return false;

    return this.restoreStateToStore(store, buildingId, floorId, state);
  }

  restoreStateToStore(
    store: BuildingStoreService,
    buildingId: string,
    floorId: string,
    state: StoredFloorPlan,
  ): boolean {
    const floor = store.getFloor(buildingId, floorId);
    if (!floor || state.buildingId !== buildingId || state.floorLabel !== floor.name) return false;

    const spacesById = new Map(floor.spaces.map((space) => [space.id, space]));
    const layoutBySpace = new Map(state.spaces.map((space) => [space.spaceId, space]));
    const spaces = floor.spaces.map((space) => ({
      ...space,
      polygon: structuredClone(layoutBySpace.get(space.id)?.polygon ?? space.polygon),
      type: layoutBySpace.get(space.id)?.type ?? space.type,
      sensitivity: layoutBySpace.get(space.id)?.sensitivity ?? space.sensitivity,
      thresholds: structuredClone(layoutBySpace.get(space.id)?.thresholds ?? space.thresholds),
      configurationPersisted: Boolean(
        layoutBySpace.get(space.id)?.type && layoutBySpace.get(space.id)?.sensitivity),
    }));
    const elements = state.elements
      .filter((element) =>
        Boolean(element.id) &&
        Number.isFinite(element.x) && Number.isFinite(element.y) &&
        Number.isFinite(element.width) && Number.isFinite(element.height) &&
        element.width >= 0 && element.height >= 0)
      .map((element) => element.type === 'Space' && (!element.spaceId || !spacesById.has(element.spaceId))
        ? { ...element, spaceId: undefined, label: element.label || 'Unmonitored area' }
        : element);
    store.updateFloor(buildingId, {
      ...floor,
      spaces,
      planImageUrl: state.image,
      planElements: structuredClone(elements),
      planConfigured: Boolean(elements.length || state.image || spaces.some((space) => space.polygon.length >= 3)),
    });

    const positions = new Map(state.devices.map(item => [item.deviceId, item]));
    store.replaceDevices(store.devices().map(device => {
      if (!spacesById.has(device.spaceId)) return device;
      const placement = positions.get(device.id);
      return {
        ...device,
        // Placement belongs to the plan, regardless of administrative status.
        floorPlanPosition: placement?.spaceId === device.spaceId ? placement.position : undefined,
      };
    }), { preservePositions: false });
    return true;
  }

  load(buildingId: string, floorLabel: string): StoredFloorPlan | undefined {
    return this.readCache(buildingId, floorLabel)?.state;
  }

  loadPending(buildingId: string, floorLabel: string): PendingFloorPlan | undefined {
    const entry = this.readCache(buildingId, floorLabel);
    return entry?.pending ? { state: entry.state, baseEtag: entry.baseEtag } : undefined;
  }

  private readCache(buildingId: string, floorLabel: string) {
    try {
      const raw = localStorage.getItem(this.key(buildingId, floorLabel));
      if (!raw) return undefined;
      const parsed = JSON.parse(raw) as Partial<StoredFloorPlan>;
      if (
        parsed.version !== 1 ||
        parsed.buildingId !== buildingId ||
        parsed.floorLabel !== floorLabel ||
        !Array.isArray(parsed.elements) ||
        !Array.isArray(parsed.spaces) ||
        !Array.isArray(parsed.devices)
      ) return undefined;
      const { pending, baseEtag, ...state } = parsed as CachedFloorPlan;
      return { state, pending, baseEtag };
    } catch {
      return undefined;
    }
  }

  private key(buildingId: string, floorLabel: string): string {
    return `${STORAGE_PREFIX}:${encodeURIComponent(buildingId)}:${encodeURIComponent(floorLabel)}`;
  }
}
