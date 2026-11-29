// =============================================================
//  PostFX: pase de postprocesado con aberración cromática y viñeta
//  de color. Se activa con el combo alto (y da un pico al subir de nivel).
// =============================================================

import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const ComboFxShader = {
  uniforms: {
    tDiffuse: { value: null },
    aberration: { value: 0 },          // desplazamiento de canales en los bordes
    vignette: { value: 0 },            // intensidad de la viñeta (0..1)
    radialBlur: { value: 0 },          // desenfoque radial (dash)
    tint: { value: new THREE.Color(1, 0.3, 0.1) },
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
    varying vec2 vUv;

    // Muestra la escena; con radialBlur > 0 promedia hacia el centro (desenfoque de velocidad)
    vec4 scene(vec2 uv) {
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
      // Viñeta oscura teñida del color del combo
      float edge = smoothstep(0.3, 0.85, r);
      c.rgb = mix(c.rgb, c.rgb * (1.0 - vignette) + tint * vignette * 0.25, edge);
      gl_FragColor = c;
    }`,
};

/** Crea el pase. Ajusta `pass.uniforms.aberration/vignette/tint` cada frame. */
export function createComboFxPass() {
  const pass = new ShaderPass(ComboFxShader);
  return pass;
}
