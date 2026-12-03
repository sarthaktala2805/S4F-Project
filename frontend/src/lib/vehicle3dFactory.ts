import * as THREE from "three";
import type { VehicleCategory, VehicleSummary } from "@/types/vehicle";

export const CATEGORY_3D_DISPLAY_NAMES: Record<VehicleCategory, string> = {
  car: "Car",
  two_wheeler: "Two-Wheeler",
  three_wheeler: "Three-Wheeler",
  bus: "Bus",
  truck: "Truck",
  van: "Van",
  pickup: "Pickup",
  commercial: "Commercial",
};

export const CC0_PROCEDURAL_LICENSE_NOTICE =
  "CC0 Procedural 3D Geometry (VoltPath)";

export interface Vehicle3DModelNotice {
  isGenericFallback: boolean;
  category: VehicleCategory;
  categoryLabel: string;
  label: string;
  licenseNotice: string;
}

export type Vehicle3DNoticeInput = Pick<
  VehicleSummary,
  | "make"
  | "model"
  | "model_3d_category"
  | "model_3d_asset_url"
  | "is_generic_3d_fallback"
> | null;

function resolveCategory(category?: string | null): VehicleCategory {
  if (category && category in CATEGORY_3D_DISPLAY_NAMES) {
    return category as VehicleCategory;
  }
  return "car";
}

/**
 * Formats the UI disclosure label for the active 3D vehicle representation.
 * Emits the exact required generic fallback notice whenever an exact model is unavailable.
 */
export function get3DModelNotice(
  vehicle: Vehicle3DNoticeInput
): Vehicle3DModelNotice {
  if (!vehicle) {
    const categoryLabel = CATEGORY_3D_DISPLAY_NAMES.car;
    return {
      isGenericFallback: true,
      category: "car",
      categoryLabel,
      label: `3D Preview: Generic ${categoryLabel} Model — exact vehicle 3D model unavailable`,
      licenseNotice: CC0_PROCEDURAL_LICENSE_NOTICE,
    };
  }

  const category = resolveCategory(vehicle.model_3d_category);
  const categoryLabel = CATEGORY_3D_DISPLAY_NAMES[category];
  const hasAssetUrl =
    typeof vehicle.model_3d_asset_url === "string" &&
    vehicle.model_3d_asset_url.trim().length > 0;

  if (vehicle.is_generic_3d_fallback || !hasAssetUrl) {
    return {
      isGenericFallback: true,
      category,
      categoryLabel,
      label: `3D Preview: Generic ${categoryLabel} Model — exact vehicle 3D model unavailable`,
      licenseNotice: CC0_PROCEDURAL_LICENSE_NOTICE,
    };
  }

  return {
    isGenericFallback: false,
    category,
    categoryLabel,
    label: `3D Model: ${vehicle.make} ${vehicle.model} (${categoryLabel})`,
    licenseNotice: "Licensed CC0/CC-BY 3D Asset",
  };
}

interface PaletteMaterials {
  tire: THREE.MeshStandardMaterial;
  rim: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  evAccent: THREE.MeshStandardMaterial;
  headlight: THREE.MeshStandardMaterial;
  taillight: THREE.MeshStandardMaterial;
  chassisDark: THREE.MeshStandardMaterial;
}

function createSharedMaterials(): PaletteMaterials {
  return {
    tire: new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.85,
      metalness: 0.15,
    }),
    rim: new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.35,
      metalness: 0.75,
    }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.18,
      metalness: 0.65,
    }),
    evAccent: new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x0891b2,
      emissiveIntensity: 0.45,
      roughness: 0.3,
      metalness: 0.4,
    }),
    headlight: new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xe0f2fe,
      emissiveIntensity: 0.7,
      roughness: 0.2,
    }),
    taillight: new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 0.65,
      roughness: 0.25,
    }),
    chassisDark: new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.65,
      metalness: 0.35,
    }),
  };
}

function createBodyMaterial(hexColor: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: hexColor,
    roughness: 0.38,
    metalness: 0.45,
  });
}

function addBoxPart(
  group: THREE.Group,
  widthX: number,
  lengthY: number,
  heightZ: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  name = "body"
): THREE.Mesh {
  const geometry = new THREE.BoxGeometry(widthX, lengthY, heightZ);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.name = name;
  group.add(mesh);
  return mesh;
}

function addWheelPart(
  group: THREE.Group,
  radius: number,
  tireWidth: number,
  materials: PaletteMaterials,
  x: number,
  y: number,
  z = radius
): THREE.Mesh {
  const tireGeom = new THREE.CylinderGeometry(radius, radius, tireWidth, 16);
  const wheel = new THREE.Mesh(tireGeom, materials.tire);
  // CylinderGeometry axis defaults to +Y; rotate around Z so axle aligns along X (rolls forward +Y).
  wheel.rotation.z = Math.PI / 2;
  wheel.position.set(x, y, z);
  wheel.name = "wheel";
  wheel.userData.part = "wheel";

  const hubGeom = new THREE.CylinderGeometry(
    radius * 0.56,
    radius * 0.56,
    tireWidth + 0.02,
    12
  );
  const hub = new THREE.Mesh(hubGeom, materials.rim);
  hub.name = "wheel_hub";
  wheel.add(hub);

  group.add(wheel);
  return wheel;
}

function addAxlePair(
  group: THREE.Group,
  halfTrackX: number,
  y: number,
  radius: number,
  tireWidth: number,
  materials: PaletteMaterials
): void {
  addWheelPart(group, radius, tireWidth, materials, -halfTrackX, y, radius);
  addWheelPart(group, radius, tireWidth, materials, halfTrackX, y, radius);
}

function buildCarGroup(materials: PaletteMaterials): THREE.Group {
  const group = new THREE.Group();
  const bodyMat = createBodyMaterial(0xe2e8f0);

  // Lower body shell (4.35m L x 1.82m W)
  addBoxPart(group, 1.82, 4.35, 0.62, bodyMat, 0, 0, 0.54);
  // Aero cabin
  addBoxPart(group, 1.5, 2.1, 0.52, materials.glass, 0, -0.18, 1.08, "cabin");
  // Roof panel
  addBoxPart(group, 1.44, 1.72, 0.08, bodyMat, 0, -0.2, 1.36, "roof");
  // EV cyan side rocker & roof stripe
  addBoxPart(group, 1.86, 2.7, 0.08, materials.evAccent, 0, 0, 0.28, "ev_trim");
  // Front LED bar + rear tailbar
  addBoxPart(group, 1.5, 0.06, 0.1, materials.headlight, 0, 2.18, 0.6, "headlight");
  addBoxPart(group, 1.54, 0.06, 0.1, materials.taillight, 0, -2.18, 0.64, "taillight");

  addAxlePair(group, 0.84, 1.35, 0.34, 0.22, materials);
  addAxlePair(group, 0.84, -1.35, 0.34, 0.22, materials);

  return group;
}

function buildTwoWheelerGroup(materials: PaletteMaterials): THREE.Group {
  const group = new THREE.Group();
  const bodyMat = createBodyMaterial(0x14b8a6);

  // Compact EV scooter / motorcycle frame (1.92m L x 0.72m W)
  addBoxPart(group, 0.36, 1.42, 0.42, bodyMat, 0, -0.05, 0.55);
  // Saddle seat
  addBoxPart(group, 0.32, 0.68, 0.14, materials.chassisDark, 0, -0.25, 0.82, "seat");
  // Front stem & aero cowl
  addBoxPart(group, 0.34, 0.34, 0.54, bodyMat, 0, 0.48, 0.82, "fairing");
  // Windscreen visor
  addBoxPart(group, 0.3, 0.14, 0.28, materials.glass, 0, 0.56, 1.12, "windscreen");
  // Handlebar
  addBoxPart(group, 0.72, 0.08, 0.07, materials.rim, 0, 0.48, 1.06, "handlebar");
  // Cyan battery deck accent + front headlight + rear taillight
  addBoxPart(group, 0.4, 0.65, 0.1, materials.evAccent, 0, 0.02, 0.38, "ev_trim");
  addBoxPart(group, 0.22, 0.06, 0.12, materials.headlight, 0, 0.66, 0.84, "headlight");
  addBoxPart(group, 0.18, 0.06, 0.08, materials.taillight, 0, -0.78, 0.72, "taillight");

  // Two inline wheels along centerline X = 0
  addWheelPart(group, 0.28, 0.12, materials, 0, 0.68, 0.28);
  addWheelPart(group, 0.28, 0.14, materials, 0, -0.68, 0.28);

  return group;
}

function buildThreeWheelerGroup(materials: PaletteMaterials): THREE.Group {
  const group = new THREE.Group();
  const bodyMat = createBodyMaterial(0xfacc15);
  const canopyMat = createBodyMaterial(0x0f766e);

  // Lower rickshaw tub chassis (2.72m L x 1.36m W)
  addBoxPart(group, 1.28, 2.35, 0.45, bodyMat, 0, -0.1, 0.48);
  // Front sloped cowl & windshield
  addBoxPart(group, 0.88, 0.58, 0.62, bodyMat, 0, 0.92, 0.66, "cowl");
  addBoxPart(group, 0.82, 0.12, 0.48, materials.glass, 0, 0.78, 1.18, "windscreen");
  // Passenger & driver benches
  addBoxPart(group, 1.12, 0.45, 0.22, materials.chassisDark, 0, -0.68, 0.72, "seat");
  addBoxPart(group, 0.52, 0.36, 0.2, materials.chassisDark, 0, 0.22, 0.7, "driver_seat");
  // Signature canopy frame pillars + raised roof canopy
  addBoxPart(group, 0.08, 0.08, 0.86, materials.chassisDark, -0.58, -1.06, 1.14, "pillar");
  addBoxPart(group, 0.08, 0.08, 0.86, materials.chassisDark, 0.58, -1.06, 1.14, "pillar");
  addBoxPart(group, 0.08, 0.08, 0.74, materials.chassisDark, -0.44, 0.66, 1.24, "pillar");
  addBoxPart(group, 0.08, 0.08, 0.74, materials.chassisDark, 0.44, 0.66, 1.24, "pillar");
  addBoxPart(group, 1.24, 1.88, 0.14, canopyMat, 0, -0.2, 1.62, "canopy");
  // EV cyan trim + lamps
  addBoxPart(group, 1.32, 1.3, 0.08, materials.evAccent, 0, -0.22, 0.34, "ev_trim");
  addBoxPart(group, 0.28, 0.06, 0.14, materials.headlight, 0, 1.22, 0.68, "headlight");
  addBoxPart(group, 1.06, 0.06, 0.1, materials.taillight, 0, -1.28, 0.54, "taillight");

  // Explicitly 3 wheels: 1 front steered + 2 rear
  addWheelPart(group, 0.24, 0.14, materials, 0, 1.04, 0.24);
  addAxlePair(group, 0.58, -0.92, 0.24, 0.15, materials);

  return group;
}

function buildBusGroup(materials: PaletteMaterials): THREE.Group {
  const group = new THREE.Group();
  const bodyMat = createBodyMaterial(0x0284c7);

  // Elongated electric transit bus body (10.7m L x 2.52m W)
  addBoxPart(group, 2.5, 10.65, 2.38, bodyMat, 0, 0, 1.66);
  // Panoramic front windshield & side passenger window ribbon
  addBoxPart(group, 2.34, 0.14, 1.22, materials.glass, 0, 5.29, 1.98, "windshield");
  addBoxPart(group, 2.54, 9.1, 0.88, materials.glass, 0, -0.15, 2.02, "windows");
  // Roof EV battery pack & HVAC pod
  addBoxPart(group, 1.78, 5.3, 0.36, materials.chassisDark, 0, 0.3, 3.02, "roof_pod");
  addBoxPart(group, 1.84, 5.34, 0.08, materials.evAccent, 0, 0.3, 2.86, "ev_trim");
  // Side EV livery stripe & lamps
  addBoxPart(group, 2.55, 9.8, 0.12, materials.evAccent, 0, 0, 0.92, "ev_trim");
  addBoxPart(group, 2.1, 0.08, 0.16, materials.headlight, 0, 5.35, 0.82, "headlight");
  addBoxPart(group, 2.15, 0.08, 0.18, materials.taillight, 0, -5.35, 0.88, "taillight");

  addAxlePair(group, 1.15, 3.25, 0.52, 0.32, materials);
  addAxlePair(group, 1.15, -3.15, 0.52, 0.32, materials);

  return group;
}

function buildTruckGroup(materials: PaletteMaterials): THREE.Group {
  const group = new THREE.Group();
  const cabMat = createBodyMaterial(0x38bdf8);
  const cargoMat = createBodyMaterial(0xf1f5f9);

  // Heavy chassis frame rails (8.65m L)
  addBoxPart(group, 2.08, 8.5, 0.42, materials.chassisDark, 0, 0, 0.62, "chassis");
  // Forward tractor cab
  addBoxPart(group, 2.4, 2.35, 2.55, cabMat, 0, 2.95, 1.9, "cab");
  addBoxPart(group, 2.24, 0.16, 0.96, materials.glass, 0, 4.08, 2.35, "windshield");
  // Tall rear freight cargo trailer box
  addBoxPart(group, 2.48, 5.85, 2.82, cargoMat, 0, -1.35, 2.22, "cargo_box");
  // EV cyan branding bar along cargo + cab visor + lamps
  addBoxPart(group, 2.52, 5.4, 0.16, materials.evAccent, 0, -1.35, 1.25, "ev_trim");
  addBoxPart(group, 2.1, 0.08, 0.16, materials.headlight, 0, 4.16, 0.96, "headlight");
  addBoxPart(group, 2.12, 0.08, 0.16, materials.taillight, 0, -4.3, 0.86, "taillight");

  // 6 wheels: front steer axle + rear tandem axles
  addAxlePair(group, 1.12, 3.05, 0.5, 0.32, materials);
  addAxlePair(group, 1.12, -1.85, 0.5, 0.34, materials);
  addAxlePair(group, 1.12, -3.1, 0.5, 0.34, materials);

  return group;
}

function buildVanGroup(materials: PaletteMaterials): THREE.Group {
  const group = new THREE.Group();
  const bodyMat = createBodyMaterial(0xcbd5e1);

  // Unitary high-roof van shell (5.25m L x 1.98m W)
  addBoxPart(group, 1.98, 5.2, 1.72, bodyMat, 0, 0, 1.22);
  // Sloped nose hood & front windshield
  addBoxPart(group, 1.9, 0.65, 0.72, bodyMat, 0, 2.45, 0.88, "hood");
  addBoxPart(group, 1.84, 0.2, 0.72, materials.glass, 0, 2.2, 1.56, "windshield");
  // Roof rack / aero trim
  addBoxPart(group, 1.52, 3.6, 0.12, materials.chassisDark, 0, -0.35, 2.14, "roof_rack");
  // Cyan EV side ribbon & lamps
  addBoxPart(group, 2.02, 4.1, 0.1, materials.evAccent, 0, -0.1, 0.64, "ev_trim");
  addBoxPart(group, 1.66, 0.08, 0.14, materials.headlight, 0, 2.78, 0.82, "headlight");
  addBoxPart(group, 1.7, 0.08, 0.16, materials.taillight, 0, -2.62, 0.88, "taillight");

  addAxlePair(group, 0.92, 1.68, 0.38, 0.24, materials);
  addAxlePair(group, 0.92, -1.58, 0.38, 0.24, materials);

  return group;
}

function buildPickupGroup(materials: PaletteMaterials): THREE.Group {
  const group = new THREE.Group();
  const bodyMat = createBodyMaterial(0x475569);

  // Lower chassis / bed floor (5.3m L x 1.96m W)
  addBoxPart(group, 1.94, 5.25, 0.56, bodyMat, 0, 0, 0.66);
  // Double-cab passenger compartment
  addBoxPart(group, 1.86, 2.25, 0.82, bodyMat, 0, 0.72, 1.32, "cab");
  addBoxPart(group, 1.74, 1.85, 0.56, materials.glass, 0, 0.7, 1.36, "windows");
  // Open cargo bed walls (left, right, tailgate) leaving open bed interior
  addBoxPart(group, 0.14, 2.15, 0.52, bodyMat, -0.9, -1.55, 1.18, "bed_wall_left");
  addBoxPart(group, 0.14, 2.15, 0.52, bodyMat, 0.9, -1.55, 1.18, "bed_wall_right");
  addBoxPart(group, 1.68, 0.14, 0.52, bodyMat, 0, -2.56, 1.18, "tailgate");
  // EV cyan beltline accent + front LED lightbar
  addBoxPart(group, 1.98, 4.7, 0.08, materials.evAccent, 0, 0, 0.48, "ev_trim");
  addBoxPart(group, 1.68, 0.08, 0.12, materials.headlight, 0, 2.65, 0.8, "headlight");
  addBoxPart(group, 1.66, 0.08, 0.14, materials.taillight, 0, -2.65, 0.88, "taillight");

  addAxlePair(group, 0.92, 1.68, 0.42, 0.26, materials);
  addAxlePair(group, 0.92, -1.62, 0.42, 0.26, materials);

  return group;
}

function buildCommercialGroup(materials: PaletteMaterials): THREE.Group {
  const group = new THREE.Group();
  const cabMat = createBodyMaterial(0x10b981);
  const cargoMat = createBodyMaterial(0xf8fafc);

  // Compact cab-over urban last-mile mini-truck (4.1m L x 1.68m W)
  addBoxPart(group, 1.52, 4.02, 0.34, materials.chassisDark, 0, 0, 0.46, "chassis");
  // Flat-nose forward cab
  addBoxPart(group, 1.64, 1.32, 1.52, cabMat, 0, 1.32, 1.34, "cab");
  addBoxPart(group, 1.52, 0.12, 0.66, materials.glass, 0, 1.96, 1.58, "windshield");
  // Rear compact utility box
  addBoxPart(group, 1.68, 2.48, 1.58, cargoMat, 0, -0.74, 1.38, "utility_box");
  // EV cyan livery stripe + lamps
  addBoxPart(group, 1.72, 2.3, 0.12, materials.evAccent, 0, -0.74, 0.84, "ev_trim");
  addBoxPart(group, 1.4, 0.08, 0.12, materials.headlight, 0, 2.02, 0.74, "headlight");
  addBoxPart(group, 1.42, 0.08, 0.12, materials.taillight, 0, -2.02, 0.66, "taillight");

  addAxlePair(group, 0.76, 1.28, 0.31, 0.2, materials);
  addAxlePair(group, 0.76, -1.12, 0.31, 0.2, materials);

  return group;
}

/**
 * Builds a low-poly CC0 procedural Three.js `THREE.Group` for any of the 8 EV categories.
 * Every model is oriented with nose facing `+Y` (North at bearing `0°`) and `+Z` up.
 */
export function buildProceduralVehicleGroup(
  category: VehicleCategory
): THREE.Group {
  const resolvedCategory = resolveCategory(category);
  const materials = createSharedMaterials();

  let group: THREE.Group;
  switch (resolvedCategory) {
    case "car":
      group = buildCarGroup(materials);
      break;
    case "two_wheeler":
      group = buildTwoWheelerGroup(materials);
      break;
    case "three_wheeler":
      group = buildThreeWheelerGroup(materials);
      break;
    case "bus":
      group = buildBusGroup(materials);
      break;
    case "truck":
      group = buildTruckGroup(materials);
      break;
    case "van":
      group = buildVanGroup(materials);
      break;
    case "pickup":
      group = buildPickupGroup(materials);
      break;
    case "commercial":
      group = buildCommercialGroup(materials);
      break;
  }

  group.name = `voltpath-vehicle-${resolvedCategory}`;
  group.userData.model3dCategory = resolvedCategory;
  group.userData.isGlbAsset = false;
  group.userData.license = "CC0-1.0";
  return group;
}

/**
 * Loads an optional `.glb`/`.gltf` model when `assetUrl` is configured,
 * falling back cleanly to the CC0 procedural category geometry on missing URL or load failure.
 */
export async function loadVehicle3DModel(
  category: VehicleCategory,
  assetUrl?: string | null
): Promise<THREE.Group> {
  const resolvedCategory = resolveCategory(category);
  const cleanUrl = typeof assetUrl === "string" ? assetUrl.trim() : "";

  if (!cleanUrl) {
    return buildProceduralVehicleGroup(resolvedCategory);
  }

  try {
    const { GLTFLoader } = await import(
      "three/examples/jsm/loaders/GLTFLoader.js"
    );
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(cleanUrl);

    if (!gltf?.scene) {
      return buildProceduralVehicleGroup(resolvedCategory);
    }

    const wrapper = new THREE.Group();
    const gltfRoot = gltf.scene;
    // Standard glTF assets are Y-up; rotate +90deg around X to match MapLibre Mercator Z-up.
    gltfRoot.rotation.x = Math.PI / 2;
    gltfRoot.updateMatrixWorld(true);

    const bounds = new THREE.Box3().setFromObject(gltfRoot);
    if (Number.isFinite(bounds.min.z)) {
      gltfRoot.position.z -= bounds.min.z;
    }

    wrapper.add(gltfRoot);
    wrapper.name = `voltpath-vehicle-glb-${resolvedCategory}`;
    wrapper.userData.model3dCategory = resolvedCategory;
    wrapper.userData.isGlbAsset = true;
    wrapper.userData.assetUrl = cleanUrl;
    return wrapper;
  } catch {
    return buildProceduralVehicleGroup(resolvedCategory);
  }
}

const TEXTURE_PROPERTY_KEYS = [
  "map",
  "normalMap",
  "roughnessMap",
  "metalnessMap",
  "emissiveMap",
  "aoMap",
  "alphaMap",
] as const;

function disposeMaterial(material: THREE.Material): void {
  const record = material as unknown as Record<string, unknown>;
  for (const key of TEXTURE_PROPERTY_KEYS) {
    const tex = record[key];
    if (tex && typeof (tex as THREE.Texture).dispose === "function") {
      (tex as THREE.Texture).dispose();
    }
  }
  material.dispose();
}

/**
 * Recursively disposes geometries, materials, and textures on a Three.js object tree.
 */
export function disposeThreeObject(
  root: THREE.Object3D | null | undefined
): void {
  if (!root) {
    return;
  }

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && typeof mesh.geometry.dispose === "function") {
      mesh.geometry.dispose();
    }

    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        for (const mat of mesh.material) {
          disposeMaterial(mat);
        }
      } else {
        disposeMaterial(mesh.material);
      }
    }
  });

  root.clear();
}
