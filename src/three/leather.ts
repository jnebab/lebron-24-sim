/** A basketball: pebbled leather with dark seams, worked out point by point on the sphere, so it is sharp at any size. */
import { Mesh, MeshStandardMaterial, SphereGeometry } from 'three';

/** The curved seams are where x² = A² + B y² on a ball of radius 1; the other two are the circles x = 0 and y = 0. */
export const SEAM_A = 0.5;
export const SEAM_B = 0.72;

const HEAD = /* glsl */ `
varying vec3 vBall;
vec3 cell(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
// Distances to the nearest two points of a scattered grid, and the slope of their difference: pebbles with creases between them.
vec4 pebbles(vec3 x, out float id) {
  vec3 base = floor(x), a = vec3(0.0), b = vec3(0.0);
  float f1 = 9.0, f2 = 9.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) for (int k = -1; k <= 1; k++) {
    vec3 c = base + vec3(float(i), float(j), float(k));
    vec3 h = cell(c);
    vec3 d = x - (c + 0.14 + 0.72 * h);
    float l = dot(d, d);
    if (l < f1) { f2 = f1; b = a; f1 = l; a = d; id = h.x; } else if (l < f2) { f2 = l; b = d; }
  }
  f1 = sqrt(f1); f2 = sqrt(f2);
  return vec4(b / max(f2, 1e-4) - a / max(f1, 1e-4), f2 - f1);
}
float gRough, gCrease, gSeam, gId;
vec3 gBump;
void leather(vec3 p) {
  float s1 = p.x, s2 = p.y;
  float f3 = p.x * p.x - SEAM_B * p.y * p.y - SEAM_A * SEAM_A;
  vec3 g3 = vec3(2.0 * p.x, -2.0 * SEAM_B * p.y, 0.0);
  g3 -= dot(g3, p) * p;
  float s3 = f3 / max(length(g3), 1e-3);
  float d = min(min(abs(s1), abs(s2)), abs(s3));
  vec3 away = d == abs(s1) ? vec3(sign(s1), 0.0, 0.0) : d == abs(s2) ? vec3(0.0, sign(s2), 0.0) : normalize(g3) * sign(s3);
  float soft = max(length(fwidth(p)) * 0.6, 1e-4);
  gSeam = 1.0 - smoothstep(SEAM - soft, SEAM + soft, d);
  // The leather rolls over into the seam.
  float lip = smoothstep(SEAM * 0.55, SEAM * 1.1, d) * (1.0 - smoothstep(SEAM * 1.1, SEAM * 3.4, d));
  vec3 x = p * GRAIN;
  vec4 w = pebbles(x, gId);
  float seen = 1.0 - smoothstep(0.3, 0.95, length(fwidth(x)));
  float open = seen * (1.0 - gSeam) * smoothstep(SEAM, SEAM * 1.7, d);
  float slope = smoothstep(0.0, 0.05, w.w) * (1.0 - smoothstep(0.1, 0.62, w.w));
  gCrease = (1.0 - smoothstep(0.0, 0.26, w.w)) * open;
  gBump = -w.xyz * slope * 0.44 * open - away * lip * 0.55;
  gRough = mix(0.5, 0.86, gCrease);
}
`;

export function ballMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  m.defines = { ...m.defines, SEAM: '0.0215', GRAIN: '29.0', SEAM_A: SEAM_A.toFixed(3), SEAM_B: SEAM_B.toFixed(3) };
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBall;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBall = normalize(position);');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEAD}`)
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        vec3 bp = normalize(vBall);
        leather(bp);
        // Broad, faint wear, and every pebble a slightly different brown.
        float wear = 0.5 + 0.5 * sin(bp.x * 3.1 + 1.7 * sin(bp.y * 2.3 + bp.z * 2.9));
        vec3 hide = mix(vec3(0.46, 0.138, 0.03), vec3(0.56, 0.185, 0.044), wear) * (0.9 + 0.2 * gId);
        hide = mix(hide, vec3(0.17, 0.042, 0.011), gCrease * 0.6);
        diffuseColor.rgb = mix(hide, vec3(0.012, 0.0095, 0.008), gSeam);`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(gRough, 0.55, gSeam);')
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
        vec3 bump = gBump - dot(gBump, bp) * bp;
        normal = normalize(normal + (normalMatrix * bump));`,
      );
    s.fragmentShader = s.fragmentShader.replace('varying vec3 vBall;', 'varying vec3 vBall;\nuniform mat3 normalMatrix;');
  };
  return m;
}

export function ballMesh(radius: number, detail = 64): Mesh<SphereGeometry, MeshStandardMaterial> {
  return new Mesh(new SphereGeometry(radius, detail, Math.round(detail * 0.66)), ballMaterial());
}
