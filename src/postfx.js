// =============================================================
//  PostFX: grading cinematográfico, grano de película suave,
//  viñeta, aberración cromática en los bordes y efectos de combo.
// =============================================================

import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { CONFIG } from './config.js';

const pfx = CONFIG.render.postfx;

const ComboFxShader = {
  uniforms: {
    tDiffuse: { value: null },
    aberration: { value: pfx.baseAberration }, // desplazamiento de canales en los bordes
    vignette: { value: pfx.baseVignette },     // intensidad de la viñeta (0..1)
    radialBlur: { value: 0 },                  // desenfoque radial (dash)
    tint: { value: new THREE.Color(1, 0.3, 0.1) },
    uTime: { value: 0 },
    uGrain: { value: pfx.grain },
    uContrast: { value: pfx.contrast },
    uSaturation: { value: pfx.saturation },
    uSunPos: { value: new THREE.Vector2(0.5, 0.5) },
    uGodrays: { value: 0 },
    // Look del Modo Historia (uLook = 0 → etalonaje clásico)
    uLook: { value: 0 },
    uExposure: { value: 1 },
    uVibrance: { value: 0 },
    uWarmth: { value: 0 },
    uShadowWarm: { value: 0 },
    uHighWarm: { value: 0 },
    uLift: { value: 0 },
    uHeatHaze: { value: 0 },
    uHorizonY: { value: 0.5 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float aberration;
    uniform float vignette;
    uniform float radialBlur;
    uniform vec3 tint;
    uniform float uTime;
    uniform float uGrain;
    uniform float uContrast;
    uniform float uSaturation;
    uniform vec2 uSunPos;
    uniform float uGodrays;
    uniform float uLook;
    uniform float uExposure;
    uniform float uVibrance;
    uniform float uWarmth;
    uniform float uShadowWarm;
    uniform float uHighWarm;
    uniform float uLift;
    uniform float uHeatHaze;
    uniform float uHorizonY;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    // Muestra la escena; con radialBlur > 0 promedia hacia el centro (desenfoque de velocidad)
    vec4 scene(vec2 uv) {
      // Calima: el aire caliente ondula una franja fina sobre el horizonte
      if (uHeatHaze > 0.001) {
        float band = exp(-abs(uv.y - uHorizonY) * 38.0);
        uv.x += sin(uv.y * 420.0 + uTime * 5.0) * 0.0011 * band * uHeatHaze;
        uv.y += sin(uv.x * 260.0 + uTime * 3.7) * 0.0006 * band * uHeatHaze;
      }
      if (radialBlur < 0.0005) return texture2D(tDiffuse, uv);
      vec2 d = uv - 0.5;
      vec4 acc = vec4(0.0);
      for (int i = 0; i < 8; i++) {
        float s = 1.0 - radialBlur * (float(i) / 7.0);
        acc += texture2D(tDiffuse, 0.5 + d * s);
      }
      return acc / 8.0;
    }

    void main() {
      vec2 d = vUv - 0.5;
      float r = length(d);
      // Aberración: más fuerte hacia los bordes, nula en el centro (la mira queda limpia)
      vec2 off = d * aberration * r * 4.0;
      vec4 c = scene(vUv);
      if (aberration > 0.0001) {
        c.r = scene(vUv + off).r;
        c.b = scene(vUv - off).b;
      }

      // Godrays en espacio de pantalla hacia el sol (sin artefactos 3D)
      if (uGodrays > 0.01) {
        vec2 delta = (vUv - uSunPos) * 0.065;
        vec2 suv = vUv;
        float illum = 0.0;
        float decay = 1.0;
        for (int i = 0; i < 10; i++) {
          suv -= delta;
          vec3 s = texture2D(tDiffuse, clamp(suv, 0.0, 1.0)).rgb;
          float bright = smoothstep(0.68, 1.15, dot(s, vec3(0.333)));
          illum += bright * decay;
          decay *= 0.86;
        }
        float sunDist = smoothstep(1.2, 0.0, length(vUv - uSunPos));
        c.rgb += vec3(1.0, 0.72, 0.42) * (illum / 10.0) * sunDist * uGodrays * 0.38;
      }

      // Grading cinematográfico: contraste suave, saturación y split-tone cálido/frío
      if (uLook > 0.5) c.rgb *= uExposure;
      float luma = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(luma), c.rgb, uSaturation);
      if (uLook > 0.5) {
        // Vibrance: satura más lo apagado que lo ya saturado (pieles y cielos no se queman)
        float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
        float sat = (mx - mn) / max(mx, 1e-4);
        c.rgb = mix(vec3(luma), c.rgb, 1.0 + uVibrance * (1.0 - sat));
      }
      c.rgb = (c.rgb - 0.5) * uContrast + 0.5;
      vec3 shadows = vec3(0.95, 0.98, 1.04);
      vec3 highlights = vec3(1.04, 1.00, 0.95);
      if (uLook > 0.5) {
        // Sombras con rebote cálido del suelo y luces doradas de hora dorada
        shadows = vec3(1.0 + 0.10 * uShadowWarm, 1.0 + 0.03 * uShadowWarm, 1.0 - 0.06 * uShadowWarm);
        highlights = vec3(1.0 + 0.07 * uHighWarm, 1.0 + 0.025 * uHighWarm, 1.0 - 0.08 * uHighWarm);
        c.rgb *= vec3(1.0 + 0.06 * uWarmth, 1.0 + 0.01 * uWarmth, 1.0 - 0.07 * uWarmth);
      }
      c.rgb *= mix(shadows, highlights, smoothstep(0.15, 0.85, luma));
      if (uLook > 0.5) c.rgb += uLift * max(vec3(0.0), 1.0 - c.rgb); // sombras nunca negras del todo

      // Viñeta oscura (base cinematográfica + tinte de combo)
      float edge = smoothstep(0.32, 0.88, r);
      c.rgb = mix(c.rgb, c.rgb * (1.0 - vignette) + tint * max(0.0, vignette - 0.22) * 0.25, edge);

      // Grano de película sutil
      float g = (hash12(vUv * 1000.0 + fract(uTime * 17.3) * 100.0) - 0.5) * uGrain;
      c.rgb = max(vec3(0.0), c.rgb + g);

      gl_FragColor = c;
    }`,
};

/** Crea el pase. Ajusta `pass.uniforms.aberration/vignette/tint/uTime` cada frame. */
export function createComboFxPass() {
  const pass = new ShaderPass(ComboFxShader);
  return pass;
}
