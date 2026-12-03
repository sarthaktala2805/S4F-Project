import {
  MercatorCoordinate,
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type Map as MapLibreMap,
} from "maplibre-gl";
import * as THREE from "three";
import { INDIA_DEFAULT_CENTER } from "@/lib/mapStyle";
import {
  buildProceduralVehicleGroup,
  disposeThreeObject,
  loadVehicle3DModel,
} from "@/lib/vehicle3dFactory";
import type { VehicleCategory } from "@/types/vehicle";

export const VOLTPATH_3D_VEHICLE_LAYER_ID = "voltpath-3d-vehicle";

export interface CreateThreeVehicleLayerOptions {
  id?: string;
  initialLngLat?: [number, number];
  initialBearingDeg?: number;
  category?: VehicleCategory;
  assetUrl?: string | null;
  visible?: boolean;
}

export interface ThreeVehicleLayerState {
  lon: number;
  lat: number;
  bearingDeg: number;
  category: VehicleCategory;
  assetUrl: string | null;
  visible: boolean;
}

export interface ThreeVehicleLayerController extends CustomLayerInterface {
  setVehiclePose: (lon: number, lat: number, bearingDeg: number) => void;
  setVehicleCategory: (
    category: VehicleCategory,
    assetUrl?: string | null
  ) => void;
  setVisible: (visible: boolean) => void;
  setAnimating: (animating: boolean) => void;
  getState: () => ThreeVehicleLayerState;
  onRemove: (map?: MapLibreMap, gl?: WebGL2RenderingContext) => void;
}

function computeAdaptiveVehicleScale(
  meterScale: number,
  zoom: number
): number {
  const safeZoom = Number.isFinite(zoom) ? zoom : 14;
  // 512px world tile convention used in MapLibre GL JS camera math.
  const pixelsPerMeter = 512 * Math.pow(2, safeZoom) * meterScale;
  const targetMinMetersForVisibility = 30 / Math.max(pixelsPerMeter, 1e-6);
  const rawMultiplier =
    safeZoom >= 17 ? 2.6 : Math.max(2.6, targetMinMetersForVisibility / 4.5);
  const clampedMultiplier = Math.min(Math.max(rawMultiplier, 2.0), 20000);
  return meterScale * clampedMultiplier;
}

/**
 * Creates a MapLibre GL JS v6 `CustomLayerInterface` controller rendering a Three.js 3D vehicle
 * aligned to route bearing using `MercatorCoordinate` projection and clean WebGL disposal.
 */
export function createThreeVehicleLayer(
  options: CreateThreeVehicleLayerOptions = {}
): ThreeVehicleLayerController {
  const layerId = options.id?.trim() || VOLTPATH_3D_VEHICLE_LAYER_ID;

  let lon =
    options.initialLngLat && Number.isFinite(options.initialLngLat[0])
      ? options.initialLngLat[0]
      : INDIA_DEFAULT_CENTER[0];
  let lat =
    options.initialLngLat && Number.isFinite(options.initialLngLat[1])
      ? options.initialLngLat[1]
      : INDIA_DEFAULT_CENTER[1];
  let bearingDeg = Number.isFinite(options.initialBearingDeg)
    ? (options.initialBearingDeg as number)
    : 0;
  let category: VehicleCategory = options.category ?? "car";
  let assetUrl: string | null = options.assetUrl?.trim() || null;
  let visible = options.visible ?? true;
  let isAnimating = false;
  let isDisposed = false;
  let activeLoadToken = 0;

  let mapRef: MapLibreMap | null = null;
  let scene: THREE.Scene | null = null;
  let camera: THREE.Camera | null = null;
  let renderer: THREE.WebGLRenderer | null = null;
  let vehicleGroup: THREE.Group | null = null;

  const replaceActiveMesh = (nextGroup: THREE.Group): void => {
    if (!scene || isDisposed) {
      disposeThreeObject(nextGroup);
      return;
    }

    if (vehicleGroup) {
      scene.remove(vehicleGroup);
      disposeThreeObject(vehicleGroup);
    }

    vehicleGroup = nextGroup;
    vehicleGroup.visible = visible;
    scene.add(vehicleGroup);
    mapRef?.triggerRepaint();
  };

  const loadAndSwapVehicleMesh = (
    nextCategory: VehicleCategory,
    nextAssetUrl: string | null
  ): void => {
    activeLoadToken += 1;
    const token = activeLoadToken;

    // Synchronously install the CC0 procedural mesh so there is never an empty frame.
    const proceduralGroup = buildProceduralVehicleGroup(nextCategory);
    replaceActiveMesh(proceduralGroup);

    if (!nextAssetUrl) {
      return;
    }

    void loadVehicle3DModel(nextCategory, nextAssetUrl).then((loadedGroup) => {
      if (isDisposed || token !== activeLoadToken || !scene) {
        disposeThreeObject(loadedGroup);
        return;
      }

      if (loadedGroup.userData.isGlbAsset) {
        replaceActiveMesh(loadedGroup);
      } else {
        // Keep existing synchronous procedural mesh and discard redundant fallback clone.
        disposeThreeObject(loadedGroup);
      }
    });
  };

  const controller: ThreeVehicleLayerController = {
    id: layerId,
    type: "custom",
    renderingMode: "3d",

    onAdd(map: MapLibreMap, gl: WebGL2RenderingContext): void {
      isDisposed = false;
      mapRef = map;

      scene = new THREE.Scene();
      camera = new THREE.Camera();
      camera.matrixAutoUpdate = false;

      const ambientLight = new THREE.AmbientLight(0xffffff, 1.15);
      const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 0.75);
      const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
      keyLight.position.set(40, -50, 90);
      const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.65);
      rimLight.position.set(-35, 55, 60);

      scene.add(ambientLight, hemiLight, keyLight, rimLight);

      renderer = new THREE.WebGLRenderer({
        canvas: map.getCanvas(),
        context: gl,
        antialias: true,
      });
      renderer.autoClear = false;

      loadAndSwapVehicleMesh(category, assetUrl);
    },

    render(_gl: WebGL2RenderingContext, renderInput: CustomRenderMethodInput): void {
      if (
        isDisposed ||
        !renderer ||
        !scene ||
        !camera ||
        !vehicleGroup ||
        !visible
      ) {
        return;
      }

      const rawMatrix =
        renderInput.defaultProjectionData?.mainMatrix ??
        renderInput.modelViewProjectionMatrix;
      if (!rawMatrix) {
        return;
      }

      const mercator = MercatorCoordinate.fromLngLat([lon, lat], 0);
      const meterScale = mercator.meterInMercatorCoordinateUnits();
      const zoom = mapRef ? mapRef.getZoom() : 14;
      const scale = computeAdaptiveVehicleScale(meterScale, zoom);

      const mapMatrix = new THREE.Matrix4().fromArray(Array.from(rawMatrix));
      // Negative Y scale converts local ENU (+Y = North) into Mercator (+Y = South) while preserving front-face winding.
      const modelTransform = new THREE.Matrix4()
        .makeTranslation(mercator.x, mercator.y, mercator.z)
        .scale(new THREE.Vector3(scale, -scale, scale));

      camera.projectionMatrix.copy(mapMatrix).multiply(modelTransform);

      // Clockwise compass bearing from North (+Y) corresponds to negative rotation around +Z in ENU.
      vehicleGroup.rotation.z = -(bearingDeg * Math.PI) / 180;

      renderer.resetState();
      renderer.render(scene, camera);

      if (isAnimating && mapRef) {
        mapRef.triggerRepaint();
      }
    },

    onRemove(_map?: MapLibreMap, _gl?: WebGL2RenderingContext): void {
      isDisposed = true;
      isAnimating = false;
      activeLoadToken += 1;

      if (vehicleGroup) {
        scene?.remove(vehicleGroup);
        disposeThreeObject(vehicleGroup);
        vehicleGroup = null;
      }

      if (scene) {
        disposeThreeObject(scene);
        scene = null;
      }

      camera = null;
      // Never call renderer.dispose() on MapLibre's shared WebGL context.
      renderer = null;
      mapRef = null;
    },

    setVehiclePose(
      nextLon: number,
      nextLat: number,
      nextBearingDeg: number
    ): void {
      if (Number.isFinite(nextLon)) {
        lon = nextLon;
      }
      if (Number.isFinite(nextLat)) {
        lat = nextLat;
      }
      if (Number.isFinite(nextBearingDeg)) {
        bearingDeg = nextBearingDeg;
      }
      mapRef?.triggerRepaint();
    },

    setVehicleCategory(
      nextCategory: VehicleCategory,
      nextAssetUrl?: string | null
    ): void {
      const normalizedUrl = nextAssetUrl?.trim() || null;
      if (category === nextCategory && assetUrl === normalizedUrl && vehicleGroup) {
        return;
      }
      category = nextCategory;
      assetUrl = normalizedUrl;

      if (scene && !isDisposed) {
        loadAndSwapVehicleMesh(category, assetUrl);
      }
    },

    setVisible(nextVisible: boolean): void {
      visible = nextVisible;
      if (vehicleGroup) {
        vehicleGroup.visible = nextVisible;
      }
      mapRef?.triggerRepaint();
    },

    setAnimating(nextAnimating: boolean): void {
      isAnimating = nextAnimating;
      if (nextAnimating) {
        mapRef?.triggerRepaint();
      }
    },

    getState(): ThreeVehicleLayerState {
      return {
        lon,
        lat,
        bearingDeg,
        category,
        assetUrl,
        visible,
      };
    },
  };

  return controller;
}
