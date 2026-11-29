import { useEffect, useRef } from "react";
import * as THREE from "three";

const CANVAS_SIZE = 120;
const ROTATION_PERIOD_S = 20;

const VERTEX_SHADER = `
varying vec3 vWorldPos;
varying vec3 vNormal;

void main() {
  vNormal = normalize(normalMatrix * normal);
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldPos = world.xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision highp float;

uniform float uTime;
uniform vec3 uLightDir;
uniform float uAnimate;

varying vec3 vWorldPos;
varying vec3 vNormal;

vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);

  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);

  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;

  i = mod289(i);
  vec4 p =
    permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y +
                    vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));

  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;

  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);

  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);

  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));

  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);

  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;

  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

vec3 pearlColor(vec3 p, float t) {
  vec3 white = vec3(1.0);
  vec3 lavande = vec3(0.9137, 0.8471, 1.0);
  vec3 peche = vec3(1.0, 0.8902, 0.7804);
  vec3 bleu = vec3(0.8627, 0.8941, 1.0);

  vec3 q = p / 3.0;
  float n1 = snoise(q * 0.85 + vec3(t * 0.05, t * 0.04, -t * 0.035));
  float n2 = snoise(q * 1.1 + vec3(-t * 0.03, t * 0.045, t * 0.028));
  float wash = n1 * 0.55 + n2 * 0.45;

  vec3 tint = white;
  tint = mix(tint, lavande, smoothstep(0.28, 0.72, wash) * 0.32);
  tint = mix(tint, peche, smoothstep(0.22, 0.68, n2) * 0.26);
  tint = mix(tint, bleu, smoothstep(0.18, 0.58, -wash) * 0.2);

  return mix(white, tint, 0.36);
}

void main() {
  vec3 n = normalize(vNormal);
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  vec3 lightDir = normalize(uLightDir);

  float t = uTime * uAnimate * 0.5;
  vec3 base = pearlColor(normalize(vWorldPos), t);

  float diffuse = max(dot(n, lightDir), 0.0);
  float softDiffuse = 0.75 + diffuse * 0.25;

  vec3 halfDir = normalize(lightDir + viewDir);
  float spec = pow(max(dot(n, halfDir), 0.0), 18.0) * 0.38;

  float fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 2.0);
  vec3 rim = vec3(1.0) * fresnel * 0.12;

  vec3 color = base * softDiffuse + vec3(spec) + rim;
  color = mix(color, white, fresnel * 0.06);

  gl_FragColor = vec4(color, 1.0);
}
`;

export function BotSphere() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    const pixelRatio = Math.min(window.devicePixelRatio || 1, 3);
    const renderSize = Math.round(CANVAS_SIZE * pixelRatio);

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(CANVAS_SIZE, CANVAS_SIZE, false);
    canvas.width = renderSize;
    canvas.height = renderSize;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    camera.position.set(0, 0, 3.15);

    const geometry = new THREE.SphereGeometry(1, 128, 128);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uLightDir: { value: new THREE.Vector3(-0.55, 0.85, 0.65).normalize() },
        uAnimate: { value: reducedMotion ? 0 : 1 },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
    });
    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);

    let rafId = 0;
    let visible = document.visibilityState === "visible";
    const clock = new THREE.Clock();
    const rotationSpeed = (Math.PI * 2) / ROTATION_PERIOD_S;

    const render = () => {
      rafId = 0;
      if (!visible) return;

      const elapsed = clock.getElapsedTime();
      material.uniforms.uTime.value = elapsed;

      if (!reducedMotion) {
        mesh.rotation.y = elapsed * rotationSpeed;
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(render);
    };

    const requestRenderLoop = () => {
      if (rafId !== 0 || !visible) return;
      rafId = requestAnimationFrame(render);
    };

    const onVisibility = () => {
      visible = document.visibilityState === "visible";
      if (visible) {
        clock.getDelta();
        requestRenderLoop();
      } else if (rafId !== 0) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    document.addEventListener("visibilitychange", onVisibility);

    if (reducedMotion) {
      renderer.render(scene, camera);
    } else {
      requestRenderLoop();
    }

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (rafId !== 0) cancelAnimationFrame(rafId);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="bot-header__sphere-canvas"
      width={CANVAS_SIZE}
      height={CANVAS_SIZE}
      aria-hidden
    />
  );
}