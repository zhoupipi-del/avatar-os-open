export type CircadianPhase = "daylight" | "sunset" | "late-night";

export interface AmbientLightingPreset {
  phase: CircadianPhase;
  keyLightColor: string;
  keyLightIntensity: number;
  fillLightColor: string;
  fillLightIntensity: number;
}

export function getCircadianLighting(hour: number, prefersDark = false): AmbientLightingPreset {
  if (hour >= 22 || hour < 6) {
    return {
      phase: "late-night",
      keyLightColor: "#ffd6a5",
      keyLightIntensity: prefersDark ? 0.85 : 1.0,
      fillLightColor: "#4a5568",
      fillLightIntensity: 0.35,
    };
  }
  if (hour >= 17 && hour < 22) {
    return {
      phase: "sunset",
      keyLightColor: "#ffbfa0",
      keyLightIntensity: 1.15,
      fillLightColor: "#8b9dc3",
      fillLightIntensity: 0.45,
    };
  }
  return {
    phase: "daylight",
    keyLightColor: "#ffffff",
    keyLightIntensity: 1.3,
    fillLightColor: "#dbeafe",
    fillLightIntensity: 0.55,
  };
}
