import { Component, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  Billboard,
  Html,
  Line,
  OrbitControls,
  Stars,
  useCursor,
  useProgress,
  useTexture,
} from "@react-three/drei";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import "./index.css";

const OBJECTS = [
  {
    id: "iss",
    name: "ISS (ZARYA)",
    norad: "25544",
    kind: "satellite",
    type: "Payload",
    country: "International",
    launch: "1998-11-20",
    age: "27.0 years",
    decay: "Operational",
    radius: 2.75,
    speed: 0.28,
    phase: 0.5,
    color: "#44e6bd",
  },
  {
    id: "hubble",
    name: "HUBBLE SPACE TELESCOPE",
    norad: "20580",
    kind: "satellite",
    type: "Payload",
    country: "United States",
    launch: "1990-04-24",
    age: "36.5 years",
    decay: "Retirement window: 2030–2040",
    radius: 3.15,
    speed: 0.21,
    phase: 2.2,
    color: "#54b8ff",
  },
  {
    id: "debris",
    name: "COSMOS 1408 DEBRIS",
    norad: "49271",
    kind: "debris",
    type: "Debris",
    country: "Russia",
    launch: "1982-09-30",
    age: "44.1 years",
    decay: "Predicted decay: 2027–2032",
    radius: 3.55,
    speed: 0.17,
    phase: 4.1,
    color: "#8da5ad",
  },
  {
    id: "apophis",
    name: "99942 APOPHIS",
    neoId: "2099942",
    norad: "99942",
    kind: "asteroid",
    h: "19.7",
    diameter: "310–340 m",
    velocity: "7.42",
    distance: "31,600,000",
    probability: "No known impact threat",
    impactProbability: 0,
    yearsToEvent: null,
    spectralType: "Sq",
    albedo: null,
    risk: "LOW",
    radius: 4.35,
    speed: 0.08,
    phase: 1.5,
    color: "#ff9e52",
  },
  {
    id: "bennu",
    name: "101955 BENNU",
    neoId: "2101955",
    norad: "101955",
    kind: "asteroid",
    h: "20.9",
    diameter: "450–490 m",
    velocity: "6.14",
    distance: "76,000,000",
    probability: "Low; monitoring",
    impactProbability: 0.00057,
    yearsToEvent: 156,
    spectralType: "B",
    albedo: null,
    risk: "MODERATE",
    radius: 4.8,
    speed: 0.06,
    phase: 3.4,
    color: "#ff684e",
  },
];

// deterministic 0..1 value from an index, so the swarm's random stream is untouched
function hash01(i, salt = 0) {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

// simulated NASA-style physical fields for swarm asteroids:
// ~35% C-group spectral type, ~35% S-group, ~20% albedo only, ~10% nothing known
function swarmComposition(i) {
  const h = hash01(i, 3);
  const pick = (letters, k) => letters[Math.floor(hash01(i, k) * letters.length)];
  if (h < 0.35) return { spectralType: pick("CBGFPD", 5), albedo: null };
  if (h < 0.7) return { spectralType: pick("SQVALK", 6), albedo: null };
  if (h < 0.9) return { spectralType: null, albedo: Number((0.03 + hash01(i, 4) * 0.27).toFixed(3)) };
  return { spectralType: null, albedo: null };
}

const LOCAL_TEXTURES = `${import.meta.env.BASE_URL}textures/`;
const REMOTE_TEXTURES =
  "https://raw.githubusercontent.com/mrdoob/three.js/r160/examples/textures/planets/";

const textureUrls = (base) => ({
  day: `${base}earth_atmos_2048.jpg`,
  night: `${base}earth_lights_2048.png`,
  spec: `${base}earth_specular_2048.jpg`,
  clouds: `${base}earth_clouds_1024.png`,
  normal: `${base}earth_normal_2048.jpg`,
});

const SUN_DIR = new THREE.Vector3(5, 2, 4).normalize();
const HOME_CAMERA = new THREE.Vector3(0, 1.2, 8.5);

function inclinationOf(object) {
  return object.kind === "asteroid" ? 0.3 : 0.12;
}

function orbitPosition(object, days) {
  if (object.isSwarm) {
    return swarmOrbitPosition(object, days);
  }
  const angle = object.phase + days * object.speed * 0.035;
  const inclination = inclinationOf(object);
  return new THREE.Vector3(
    Math.cos(angle) * object.radius,
    Math.sin(angle * 1.7) * inclination,
    Math.sin(angle) * object.radius
  );
}

let glowTexture;
function getGlowTexture() {
  if (glowTexture) return glowTexture;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.22, "rgba(255,255,255,0.35)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  glowTexture = new THREE.CanvasTexture(canvas);
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  return glowTexture;
}

function Glow({ color, size, opacity = 0.8 }) {
  const map = useMemo(getGlowTexture, []);
  return (
    <sprite scale={[size, size, 1]}>
      <spriteMaterial
        map={map}
        color={color}
        transparent
        opacity={opacity}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        toneMapped={false}
      />
    </sprite>
  );
}

const earthVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const earthFragment = /* glsl */ `
  uniform sampler2D dayMap;
  uniform sampler2D nightMap;
  uniform sampler2D specMap;
  uniform sampler2D cloudMap;
  uniform sampler2D normalMap;
  uniform vec3 sunDir;
  uniform float cloudShift;
  uniform float bump;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vWorldPos;

  // tangent frame from screen-space derivatives (no tangent attribute needed)
  vec3 perturbNormal(vec3 N, vec3 p, vec2 uv, vec3 m, float s) {
    vec3 q0 = dFdx(p), q1 = dFdy(p);
    vec2 st0 = dFdx(uv), st1 = dFdy(uv);
    vec3 q1perp = cross(q1, N);
    vec3 q0perp = cross(N, q0);
    vec3 T = q1perp * st0.x + q0perp * st1.x;
    vec3 B = q1perp * st0.y + q0perp * st1.y;
    float det = max(dot(T, T), dot(B, B));
    float sc = (det == 0.0) ? 0.0 : inversesqrt(det);
    m.xy *= s;
    return normalize(T * (m.x * sc) + B * (m.y * sc) + N * m.z);
  }

  float cloudDensity(vec2 uv) {
    vec4 c = texture2D(cloudMap, uv);
    return c.r * c.a;
  }

  void main() {
    vec3 Ng = normalize(vNormal);
    vec3 V  = normalize(cameraPosition - vWorldPos);

    // terrain relief (mountains, ranges) from the normal map
    vec3 mapN = texture2D(normalMap, vUv).xyz * 2.0 - 1.0;
    vec3 N = perturbNormal(Ng, vWorldPos, vUv, mapN, bump);

    float ndlG = dot(Ng, sunDir);   // smooth sphere: terminator position
    float ndl  = dot(N, sunDir);    // relief-aware: shading detail
    float dayMix = smoothstep(-0.12, 0.22, ndlG);

    // colour grade: richer land, deeper oceans
    vec3 day = texture2D(dayMap, vUv).rgb;
    float ocean = texture2D(specMap, vUv).r;
    float luma = dot(day, vec3(0.299, 0.587, 0.114));
    day = mix(vec3(luma), day, 1.18);
    day = pow(day, vec3(1.06));
    day = mix(day, day * vec3(0.62, 0.82, 1.05), ocean * 0.55);

    // clouds aligned with the rotating cloud layer; used for shadows + city-light occlusion
    vec2 cuv = vec2(vUv.x + cloudShift, vUv.y);
    float cloud = cloudDensity(cuv);
    float cloudShadow = cloudDensity(cuv + vec2(0.0022, -0.0012)) * 0.55 * dayMix;

    // daylight
    vec3 lit = day * (0.035 + max(ndl, 0.0) * 1.2);
    lit *= 1.0 - cloudShadow;

    // sun glint (tight core + broad sheen) on open ocean only
    vec3 H = normalize(sunDir + V);
    float nh = max(dot(Ng, H), 0.0);
    float glint = (pow(nh, 90.0) * 1.1 + pow(nh, 18.0) * 0.12) * ocean * step(0.0, ndlG);
    glint *= (1.0 - cloud * 0.9);
    lit += vec3(1.0, 0.93, 0.8) * glint;

    // grazing-angle sky reflection on water
    float fres = pow(1.0 - max(dot(Ng, V), 0.0), 4.0);
    lit += vec3(0.20, 0.40, 0.80) * fres * ocean * 0.35 * dayMix;

    // warm sunrise / sunset band
    float twilight = exp(-pow(ndlG / 0.14, 2.0));
    lit += vec3(1.0, 0.42, 0.18) * twilight * 0.10;

    // city lights, dimmed under cloud
    vec3 night = texture2D(nightMap, vUv).rgb;
    vec3 lights = night * vec3(1.0, 0.74, 0.40) * 2.0 * (1.0 - cloud * 0.75);
    vec3 nightSide = lights + day * 0.010;

    vec3 col = mix(nightSide, lit, dayMix);

    // subtle limb brightening (the atmosphere shells add the rest)
    float rim = pow(1.0 - max(dot(Ng, V), 0.0), 3.0);
    col += vec3(0.18, 0.45, 1.0) * rim * 0.25 * smoothstep(-0.25, 0.35, ndlG);

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/* outer glow: back faces of a larger sphere */
const atmosphereVertex = /* glsl */ `
  varying vec3 vViewNormal;
  varying vec3 vWorldNormal;
  void main() {
    vViewNormal = normalize(normalMatrix * normal);
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const atmosphereFragment = /* glsl */ `
  uniform vec3 sunDir;
  varying vec3 vViewNormal;
  varying vec3 vWorldNormal;
  void main() {
    float d = dot(normalize(vViewNormal), vec3(0.0, 0.0, 1.0));
    float intensity = pow(clamp(-d * 2.2, 0.0, 1.0), 2.4);
    float sunAmt = dot(normalize(vWorldNormal), sunDir);
    float day = smoothstep(-0.35, 0.45, sunAmt);
    float twi = exp(-pow((sunAmt + 0.02) / 0.22, 2.0));
    vec3 col = mix(vec3(0.10, 0.25, 0.65), vec3(0.30, 0.62, 1.0), day);
    col += vec3(1.0, 0.45, 0.18) * twi * 0.35;
    gl_FragColor = vec4(col * intensity * (0.15 + 0.85 * day + twi * 0.3) * 1.6, intensity);
    #include <colorspace_fragment>
  }
`;

/* inner haze: thin front-facing shell hugging the surface (Rayleigh scattering at the limb) */
const atmosphereInnerVertex = /* glsl */ `
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  void main() {
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const atmosphereInnerFragment = /* glsl */ `
  uniform vec3 sunDir;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float f = pow(1.0 - max(dot(N, V), 0.0), 2.6);
    float sunAmt = dot(N, sunDir);
    float day = smoothstep(-0.2, 0.5, sunAmt);
    float twi = exp(-pow((sunAmt - 0.02) / 0.18, 2.0));
    vec3 col = vec3(0.28, 0.58, 1.0) * day + vec3(1.0, 0.45, 0.2) * twi * 0.6;
    float a = f * (day * 0.9 + twi * 0.5);
    gl_FragColor = vec4(col * a, a);
    #include <colorspace_fragment>
  }
`;

class SafeBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error) {
    console.error("[OrbitGuard] Earth failed to load, showing fallback:", error);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function EarthFallback() {
  return (
    <mesh>
      <sphereGeometry args={[2, 48, 48]} />
      <meshStandardMaterial color="#1b4965" roughness={0.6} />
    </mesh>
  );
}

function EarthLoader() {
  const [base, setBase] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetch(textureUrls(LOCAL_TEXTURES).day, { method: "HEAD" })
      .then((res) => {
        const isImage = res.ok && (res.headers.get("content-type") || "").startsWith("image");
        if (!isImage) throw new Error("local textures not found");
        if (!cancelled) setBase(LOCAL_TEXTURES);
      })
      .catch(() => {
        console.warn("[OrbitGuard] /textures not found, loading Earth textures from CDN");
        if (!cancelled) setBase(REMOTE_TEXTURES);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!base) return <EarthFallback />;
  return <Earth base={base} />;
}

function Earth({ base }) {
  const gl = useThree((state) => state.gl);
  const tex = useMemo(() => textureUrls(base), [base]);
  const [dayMap, nightMap, specMap, cloudMap] = useTexture([
    tex.day,
    tex.night,
    tex.spec,
    tex.clouds,
  ]);

  useMemo(() => {
    const aniso = gl.capabilities.getMaxAnisotropy();
    [dayMap, nightMap, cloudMap].forEach((t) => {
      t.colorSpace = THREE.SRGBColorSpace;
    });
    [dayMap, nightMap, specMap, cloudMap].forEach((t) => {
      t.anisotropy = aniso;
      t.needsUpdate = true;
    });
  }, [gl, dayMap, nightMap, specMap, cloudMap]);

  /* optional terrain relief: local file first, then CDN; Earth still renders if neither loads */
  const flatNormal = useMemo(() => {
    const t = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    t.needsUpdate = true;
    return t;
  }, []);
  const [normalMap, setNormalMap] = useState(null);
  useEffect(() => {
    let cancelled = false;
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin("anonymous");
    const candidates = [
      `${LOCAL_TEXTURES}earth_normal_2048.jpg`,
      `${REMOTE_TEXTURES}earth_normal_2048.jpg`,
    ];
    const tryLoad = (i) => {
      if (i >= candidates.length || cancelled) return;
      loader.load(
        candidates[i],
        (t) => {
          if (cancelled) return;
          t.anisotropy = gl.capabilities.getMaxAnisotropy();
          setNormalMap(t);
        },
        undefined,
        () => tryLoad(i + 1)
      );
    };
    tryLoad(0);
    return () => {
      cancelled = true;
    };
  }, [gl]);

  const earthUniforms = useMemo(
    () => ({
      dayMap: { value: dayMap },
      nightMap: { value: nightMap },
      specMap: { value: specMap },
      cloudMap: { value: cloudMap },
      normalMap: { value: flatNormal },
      sunDir: { value: SUN_DIR },
      cloudShift: { value: 0 },
      bump: { value: 0 },
    }),
    [dayMap, nightMap, specMap, cloudMap, flatNormal]
  );

  useEffect(() => {
    earthUniforms.normalMap.value = normalMap || flatNormal;
    earthUniforms.bump.value = normalMap ? 1.1 : 0;
  }, [normalMap, flatNormal, earthUniforms]);

  const atmosphereUniforms = useMemo(() => ({ sunDir: { value: SUN_DIR } }), []);

  /* second, thinner cloud deck with a different pattern for depth/parallax */
  const cloudMapHigh = useMemo(() => {
    const t = cloudMap.clone();
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.set(-1, 1);
    t.offset.set(0.37, 0);
    t.needsUpdate = true;
    return t;
  }, [cloudMap]);

  const earthRef = useRef();
  const cloudsRef = useRef();
  const cloudsHighRef = useRef();

  useFrame((_, delta) => {
    if (earthRef.current) earthRef.current.rotation.y += delta * 0.03;
    if (cloudsRef.current) cloudsRef.current.rotation.y += delta * 0.038;
    if (cloudsHighRef.current) cloudsHighRef.current.rotation.y += delta * 0.046;
    if (earthRef.current && cloudsRef.current) {
      earthUniforms.cloudShift.value =
        (earthRef.current.rotation.y - cloudsRef.current.rotation.y) / (Math.PI * 2);
    }
  });

  return (
    <group rotation={[0, 0, THREE.MathUtils.degToRad(23.4)]}>
      <mesh ref={earthRef}>
        <sphereGeometry args={[2, 128, 128]} />
        <shaderMaterial
          uniforms={earthUniforms}
          vertexShader={earthVertex}
          fragmentShader={earthFragment}
        />
      </mesh>

      {/* main cloud layer */}
      <mesh ref={cloudsRef} scale={1.012}>
        <sphereGeometry args={[2, 96, 96]} />
        <meshStandardMaterial
          map={cloudMap}
          transparent
          opacity={0.85}
          depthWrite={false}
          roughness={1}
        />
      </mesh>

      {/* high, thin cloud layer */}
      <mesh ref={cloudsHighRef} scale={1.02}>
        <sphereGeometry args={[2, 96, 96]} />
        <meshStandardMaterial
          map={cloudMapHigh}
          transparent
          opacity={0.3}
          depthWrite={false}
          roughness={1}
        />
      </mesh>

      {/* thin Rayleigh haze hugging the surface */}
      <mesh scale={1.035}>
        <sphereGeometry args={[2, 96, 96]} />
        <shaderMaterial
          uniforms={atmosphereUniforms}
          vertexShader={atmosphereInnerVertex}
          fragmentShader={atmosphereInnerFragment}
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>

      {/* outer atmospheric glow */}
      <mesh scale={1.14}>
        <sphereGeometry args={[2, 64, 64]} />
        <shaderMaterial
          uniforms={atmosphereUniforms}
          vertexShader={atmosphereVertex}
          fragmentShader={atmosphereFragment}
          side={THREE.BackSide}
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/*  ORBIT PATH                                                         */
/* ------------------------------------------------------------------ */

function OrbitPath({ object, selected }) {
  const points = useMemo(() => {
    const pts = [];
    const inclination = inclinationOf(object);
    for (let i = 0; i <= 200; i++) {
      const angle = (i / 200) * Math.PI * 2;
      pts.push(
        new THREE.Vector3(
          Math.cos(angle) * object.radius,
          Math.sin(angle * 1.7) * inclination,
          Math.sin(angle) * object.radius
        )
      );
    }
    return pts;
  }, [object]);

  return (
    <Line
      points={points}
      color={object.color}
      transparent
      opacity={selected ? 0.75 : object.kind === "asteroid" ? 0.22 : 0.17}
      lineWidth={selected ? 1.6 : 1}
      toneMapped={false}
    />
  );
}

let panelTexture;
function getPanelTexture() {
  if (panelTexture) return panelTexture;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#1a3d8f";
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = "rgba(170,205,255,0.55)";
  ctx.lineWidth = 2;
  for (let i = 0; i <= 128; i += 16) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 128); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(128, i); ctx.stroke();
  }
  ctx.strokeStyle = "#c9ced6";
  ctx.lineWidth = 6;
  ctx.strokeRect(0, 0, 128, 128);
  panelTexture = new THREE.CanvasTexture(c);
  panelTexture.colorSpace = THREE.SRGBColorSpace;
  return panelTexture;
}

const panelMaterialProps = (color, selected) => ({
  color: "#ffffff",
  map: getPanelTexture(),
  emissive: color,
  emissiveIntensity: selected ? 0.5 : 0.12,
  metalness: 0.75,
  roughness: 0.25,
});

function IssModel({ color, selected }) {
  const panelX = [-0.17, -0.1, 0.1, 0.17];
  return (
    <group>
      <mesh>
        <boxGeometry args={[0.4, 0.008, 0.008]} />
        <meshStandardMaterial color="#d8d8d8" metalness={0.8} roughness={0.35} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.016, 0.016, 0.15, 16]} />
        <meshStandardMaterial color="#e9e9e9" metalness={0.6} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0, 0.03]}>
        <cylinderGeometry args={[0.012, 0.012, 0.09, 12]} />
        <meshStandardMaterial color="#d2d2d2" metalness={0.6} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0, -0.075]}>
        <sphereGeometry args={[0.02, 12, 12]} />
        <meshStandardMaterial color="#f2f2f2" metalness={0.5} roughness={0.4} />
      </mesh>
      {[-0.045, 0.045].map((x) => (
        <mesh key={x} position={[x, 0, 0.06]}>
          <boxGeometry args={[0.03, 0.003, 0.05]} />
          <meshStandardMaterial color="#e8e8e8" metalness={0.3} roughness={0.5} />
        </mesh>
      ))}
      {panelX.map((x) =>
        [-1, 1].map((s) => (
          <mesh key={`${x}-${s}`} position={[x, 0, s * 0.085]}>
            <boxGeometry args={[0.055, 0.002, 0.14]} />
            <meshStandardMaterial {...panelMaterialProps(color, selected)} />
          </mesh>
        ))
      )}
    </group>
  );
}

function HubbleModel({ color, selected }) {
  return (
    <group>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.03, 0.03, 0.16, 20]} />
        <meshStandardMaterial color="#c7ced4" metalness={0.85} roughness={0.25} />
      </mesh>
      <mesh position={[0, 0, -0.07]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.036, 0.036, 0.07, 20]} />
        <meshStandardMaterial color="#d9a441" metalness={0.9} roughness={0.3} />
      </mesh>
      <mesh position={[0, 0, 0.085]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.034, 0.034, 0.012, 20]} />
        <meshStandardMaterial color="#20262b" metalness={0.5} roughness={0.6} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.035, 0.035, -0.02]} rotation={[0.5, 0, s * 0.6]}>
          <cylinderGeometry args={[0.002, 0.002, 0.07, 6]} />
          <meshStandardMaterial color="#f0f0f0" />
        </mesh>
      ))}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.1, 0, -0.04]}>
          <boxGeometry args={[0.13, 0.002, 0.06]} />
          <meshStandardMaterial {...panelMaterialProps(color, selected)} />
        </mesh>
      ))}
    </group>
  );
}

const DEBRIS_PIECES = [
  { p: [0, 0, 0], s: [0.05, 0.03, 0.02], r: [0.3, 0.5, 0.1] },
  { p: [0.06, 0.02, -0.03], s: [0.03, 0.02, 0.04], r: [1.1, 0.2, 0.8] },
  { p: [-0.05, -0.02, 0.04], s: [0.04, 0.012, 0.03], r: [0.2, 1.3, 0.4] },
  { p: [0.02, 0.05, 0.05], s: [0.02, 0.02, 0.02], r: [0.9, 0.9, 0.2] },
  { p: [-0.07, 0.03, -0.04], s: [0.025, 0.035, 0.015], r: [0.4, 0.1, 1.2] },
];

function DebrisModel({ selected }) {
  const ref = useRef();
  useFrame((_, delta) => {
    if (!ref.current) return;
    ref.current.rotation.x += delta * 0.9;
    ref.current.rotation.y += delta * 0.6;
  });
  return (
    <group ref={ref}>
      {DEBRIS_PIECES.map((piece, i) => (
        <mesh key={i} position={piece.p} rotation={piece.r}>
          {i % 2 ? (
            <dodecahedronGeometry args={[piece.s[0] * 0.7, 0]} />
          ) : (
            <boxGeometry args={piece.s} />
          )}
          <meshStandardMaterial
            color="#7d8a90"
            emissive="#ff5a3c"
            emissiveIntensity={selected ? 0.35 : 0.06}
            metalness={0.45}
            roughness={0.85}
            flatShading
          />
        </mesh>
      ))}
    </group>
  );
}

function SatelliteModel({ object, selected }) {
  if (object.id === "iss") return <IssModel color={object.color} selected={selected} />;
  if (object.id === "hubble") return <HubbleModel color={object.color} selected={selected} />;
  return <DebrisModel selected={selected} />;
}

function AsteroidModel({ object, selected }) {
  const ref = useRef();

  const geometry = useMemo(() => {
    const geo = new THREE.IcosahedronGeometry(0.085, 4);
    const pos = geo.attributes.position;
    const seed = Number(object.norad) % 97;
    const tint = new THREE.Color(object.color);
    const colors = new Float32Array(pos.count * 3);
    const v = new THREE.Vector3();
    const c = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const u = v.clone().normalize();
      const lump =
        Math.sin(u.x * 3.1 + seed) * Math.cos(u.y * 2.7 + seed * 0.7) * 0.18 +
        Math.sin(u.z * 4.3 + seed * 1.9) * 0.1;
      const crater = Math.sin(u.x * 9 + seed) * Math.sin(u.y * 8 - seed) * Math.sin(u.z * 10 + seed);
      const grit = Math.sin(u.x * 32 + seed) * Math.cos(u.y * 29) * Math.sin(u.z * 35) * 0.04;
      const r = 1 + lump + crater * 0.1 + grit;
      v.copy(u).multiplyScalar(0.085 * r);
      v.x *= 1.25;
      v.y *= 0.85;
      pos.setXYZ(i, v.x, v.y, v.z);

      const shade = 0.045 + (crater * 0.5 + 0.5) * 0.075 + grit * 0.6;
      c.setRGB(shade, shade * 0.92, shade * 0.84).lerp(tint, 0.1);
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }, [object]);

  useFrame((_, delta) => {
    if (!ref.current) return;
    ref.current.rotation.x += delta * 0.35;
    ref.current.rotation.y += delta * 0.22;
  });

  return (
    <group scale={selected ? 1.5 : 1.2}>
      <mesh ref={ref} geometry={geometry}>
        <meshStandardMaterial
          vertexColors
          flatShading
          roughness={0.95}
          metalness={0.05}
          emissive={object.color}
          emissiveIntensity={selected ? 0.22 : 0.04}
        />
      </mesh>
      <Glow color={object.color} size={0.5} opacity={selected ? 0.45 : 0.18} />
    </group>
  );
}

const LABEL_STYLE = {
  padding: "3px 8px",
  fontSize: "11px",
  letterSpacing: "0.08em",
  whiteSpace: "nowrap",
  color: "#d9f3ff",
  background: "rgba(4, 12, 22, 0.82)",
  border: "1px solid rgba(120, 220, 255, 0.35)",
  borderRadius: "4px",
  transform: "translateY(-26px)",
};

function OrbitingObject({ object, daysRef, selected, onSelect }) {
  const groupRef = useRef();
  const facingRef = useRef();
  const [hovered, setHovered] = useState(false);
  useCursor(hovered);

  const isAsteroid = object.kind === "asteroid";
  const satScale = selected ? 1.9 : 1.6;

  useFrame(() => {
    if (!groupRef.current) return;
    groupRef.current.position.copy(orbitPosition(object, daysRef.current));
    if (!isAsteroid && object.id !== "debris" && facingRef.current) {
      facingRef.current.lookAt(0, 0, 0);
    }
  });

  return (
    <group ref={groupRef} position={orbitPosition(object, daysRef.current)}>
      <mesh
        onClick={(event) => {
          event.stopPropagation();
          onSelect(object);
        }}
        onPointerOver={(event) => {
          event.stopPropagation();
          setHovered(true);
        }}
        onPointerOut={() => setHovered(false)}
      >
        <sphereGeometry args={[0.22, 12, 12]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      <group ref={facingRef}>
        {isAsteroid ? (
          <AsteroidModel object={object} selected={selected} />
        ) : (
          <group scale={satScale}>
            <SatelliteModel object={object} selected={selected} />
          </group>
        )}
      </group>

      {!isAsteroid && (
        <Glow color={object.color} size={selected ? 0.36 : 0.2} opacity={selected ? 0.4 : 0.2} />
      )}

      {selected && (
        <Billboard>
          <mesh>
            <ringGeometry args={[0.27, 0.285, 64]} />
            <meshBasicMaterial
              color={object.color}
              transparent
              opacity={0.9}
              side={THREE.DoubleSide}
              toneMapped={false}
            />
          </mesh>
        </Billboard>
      )}

      {(hovered || selected) && (
        <Html position={[0, 0.2, 0]} center zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
          <div style={LABEL_STYLE}>{object.name}</div>
        </Html>
      )}
    </group>
  );
}

/* ------------------------------------------------------------------ */
/*  SCENE                                                              */
/* ------------------------------------------------------------------ */

function SunGlow() {
  return (
    <group position={SUN_DIR.clone().multiplyScalar(45)}>
      <Glow color="#ffd9a0" size={26} opacity={0.55} />
      <Glow color="#ffffff" size={7} opacity={0.9} />
    </group>
  );
}

const SWARM_COUNTS = {
  satellites: 6500,
  debris: 2500,
  asteroids: 1000,
};
const TOTAL_SWARM =
  SWARM_COUNTS.satellites + SWARM_COUNTS.debris + SWARM_COUNTS.asteroids;

function swarmOrbitPosition(obj, days) {
  const angle = obj.phase + days * obj.speed * 0.035;
  return new THREE.Vector3(
    Math.cos(angle) * obj.radius,
    Math.sin(angle * 1.7 + obj.phase) * obj.inclination,
    Math.sin(angle) * obj.radius
  );
}

const DEFAULT_FILTERS = {
  types: { satellite: true, debris: true, asteroid: true },
  risks: { HIGH: true, MODERATE: true, LOW: true, NOMINAL: true },
  orbitZone: "ALL",
  maxDistanceKm: 75000000,
  sizeClass: "ALL",
  source: "ALL",
};

function enrichObjectForFilter(obj) {
  const isNeo = obj.kind === "asteroid";
  const rawDist = obj.distance
    ? Number(String(obj.distance).replace(/[^0-9.]/g, ""))
    : Math.round((obj.radius - 1.8) * 9500);

  const riskLevel = isNeo
    ? (obj.risk || "LOW").toUpperCase()
    : obj.kind === "debris"
    ? "MODERATE"
    : "NOMINAL";

  const orbitZone = isNeo
    ? "DEEP_NEO"
    : obj.radius < 2.85
    ? "LEO"
    : "MEO_GEO";

  const sizeClass =
    obj.scale >= 0.036 || obj.id === "iss" || obj.id === "apophis"
      ? "LARGE"
      : obj.scale >= 0.022 || obj.id === "hubble" || obj.id === "bennu"
      ? "MEDIUM"
      : "SMALL";

  return {
    ...obj,
    numericDistanceKm: Number.isFinite(rawDist) ? rawDist : 10000,
    riskLevel,
    orbitZone,
    sizeClass,
    sourceTag: obj.isSwarm ? "SWARM" : "NASA",
  };
}

function matchesFilter(rawObj, filters) {
  const obj = rawObj.riskLevel ? rawObj : enrichObjectForFilter(rawObj);

  if (!filters.types[obj.kind]) return false;
  if (!filters.risks[obj.riskLevel]) return false;
  if (filters.orbitZone !== "ALL" && obj.orbitZone !== filters.orbitZone) return false;
  if (obj.numericDistanceKm > filters.maxDistanceKm) return false;
  if (filters.sizeClass !== "ALL" && obj.sizeClass !== filters.sizeClass) return false;
  if (filters.source !== "ALL" && obj.sourceTag !== filters.source) return false;

  return true;
}

function paintGeometry(geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return geo;
}

const smoothNoise = (u, f, s) =>
  Math.sin(u.x * f * 2 + s) * Math.sin(u.y * f * 2.3 + s * 1.7) * Math.cos(u.z * f * 1.9 + s * 0.4);

function buildSatelliteGeometry() {
  const parts = [
    paintGeometry(new THREE.BoxGeometry(0.24, 0.2, 0.3), "#c9a24a"),
    paintGeometry(new THREE.BoxGeometry(0.16, 0.05, 0.2).translate(0, 0.12, 0), "#aeb6bd"),
    paintGeometry(new THREE.CylinderGeometry(0.014, 0.014, 1.24, 6).rotateZ(Math.PI / 2), "#9aa3ab"),
    paintGeometry(new THREE.ConeGeometry(0.07, 0.1, 12).rotateX(Math.PI / 2).translate(0, 0, 0.2), "#e6e8ea"),
    paintGeometry(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 5).translate(0, 0.2, 0), "#d0d4d8"),
  ];
  [-1, 1].forEach((s) => {
    [0.29, 0.51].forEach((x, i) => {
      parts.push(
        paintGeometry(
          new THREE.BoxGeometry(0.2, 0.012, 0.26).translate(s * x, 0, 0),
          i ? "#173a85" : "#1f4aa8"
        )
      );
    });
  });
  return mergeGeometries(parts, false);
}

function buildShardGeometry() {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const r = 0.72 + 0.32 * smoothNoise(v, 1.9, 2) + 0.14 * smoothNoise(v, 4.2, 5);
    pos.setXYZ(i, v.x * r, v.y * r, v.z * r);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildRockGeometry() {
  const geo = new THREE.IcosahedronGeometry(1, 3);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const r =
      1 +
      0.16 * smoothNoise(v, 1.4, 1) +
      0.09 * smoothNoise(v, 3.3, 2) +
      0.04 * smoothNoise(v, 8, 3);
    pos.setXYZ(i, v.x * r, v.y * r, v.z * r);
  }
  geo.computeVertexNormals();
  return geo;
}

const SWARM_RANGES = [
  { key: "satellite", start: 0, count: SWARM_COUNTS.satellites, vis: 3.4 },
  { key: "debris", start: SWARM_COUNTS.satellites, count: SWARM_COUNTS.debris, vis: 1.8 },
  {
    key: "asteroid",
    start: SWARM_COUNTS.satellites + SWARM_COUNTS.debris,
    count: SWARM_COUNTS.asteroids,
    vis: 1.2,
  },
];

function SwarmField({ daysRef, selected, onSelect, filters, onFilteredListChange, onSwarmReady }) {
  const meshRefs = useRef([null, null, null]);
  const ringRef = useRef();
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const [hoveredIdx, setHoveredIdx] = useState(null);
  useCursor(hoveredIdx !== null);

  const geometries = useMemo(
    () => ({
      satellite: buildSatelliteGeometry(),
      debris: buildShardGeometry(),
      asteroid: buildRockGeometry(),
    }),
    []
  );

  const swarmData = useMemo(() => {
    const list = [];
    const rnd = Math.random;
    for (let i = 0; i < TOTAL_SWARM; i++) {
      let kind = "satellite";
      let type = "Payload";
      let colorHex = "#44e6bd";
      let radius = 2.35 + rnd() * 1.45;
      let speed = (0.14 + rnd() * 0.25) * (rnd() > 0.15 ? 1 : -1);
      let scale = 0.013 + rnd() * 0.008;
      let stretch = [1, 1, 1];

      if (i >= SWARM_COUNTS.satellites && i < SWARM_COUNTS.satellites + SWARM_COUNTS.debris) {
        kind = "debris";
        type = "Debris";
        colorHex = "#8da5ad";
        radius = 2.25 + rnd() * 1.8;
        speed = (0.1 + rnd() * 0.22) * (rnd() > 0.5 ? 1 : -1);
        scale = 0.011 + rnd() * 0.007;
        stretch = [0.6 + rnd() * 1.2, 0.25 + rnd() * 0.5, 0.5 + rnd() * 0.8];
      } else if (i >= SWARM_COUNTS.satellites + SWARM_COUNTS.debris) {
        kind = "asteroid";
        type = "Near-Earth Object";
        colorHex = rnd() > 0.35 ? "#ff9e52" : "#ff684e";
        radius = 3.95 + rnd() * 2.05;
        speed = 0.04 + rnd() * 0.08;
        scale = 0.024 + rnd() * 0.02;
        stretch = [1 + rnd() * 0.5, 0.7 + rnd() * 0.3, 0.8 + rnd() * 0.3];
      }

      const noradNum = 60000 + i;
      const isNeo = kind === "asteroid";
      const risk = isNeo ? (rnd() > 0.85 ? "HIGH" : "LOW") : undefined;

      const threeColor = new THREE.Color();
      if (kind === "satellite") threeColor.setScalar(0.8 + rnd() * 0.2);
      else if (kind === "debris") threeColor.setHSL(0.55, 0.08, 0.28 + rnd() * 0.18);
      else if (risk === "HIGH") threeColor.setHSL(0.03, 0.55, 0.36 + rnd() * 0.08);
      else threeColor.setHSL(0.08, 0.22, 0.24 + rnd() * 0.14);

      list.push(
        enrichObjectForFilter({
          id: `swarm-${i}`,
          name: isNeo ? `NEO-${noradNum}` : kind === "debris" ? `DEB-${noradNum}` : `SAT-${noradNum}`,
          norad: String(noradNum),
          kind,
          type,
          country: isNeo ? "Near-Earth Space" : kind === "debris" ? "Cataloged Debris" : "Commercial / Gov",
          launch: isNeo ? "Natural Body" : "2018–2026",
          age: isNeo ? "4.5 Gyr" : `${(1 + rnd() * 8).toFixed(1)} years`,
          decay: isNeo ? "Orbital pass tracked" : "Nominal orbit",
          h: isNeo ? (18 + rnd() * 6).toFixed(1) : undefined,
          diameter: isNeo ? `${Math.round(40 + scale * 4500)}–${Math.round(90 + scale * 7000)} m` : undefined,
          velocity: isNeo ? (5 + rnd() * 14).toFixed(2) : undefined,
          distance: isNeo ? `${Math.round(8 + rnd() * 65)},000,000` : undefined,
          risk,
          impactProbability: isNeo
            ? risk === "HIGH"
              ? 0.05 + hash01(i, 1) * 0.25
              : Math.pow(10, -(9 + hash01(i, 1) * 3))
            : undefined,
          yearsToEvent: isNeo ? 5 + hash01(i, 2) * 10 : undefined,
          ...(isNeo ? swarmComposition(i) : {}),
          color: colorHex,
          threeColor,
          radius,
          speed,
          phase: rnd() * Math.PI * 2,
          inclination: isNeo ? (rnd() - 0.5) * 1.15 : (rnd() - 0.5) * 0.65,
          scale,
          stretch,
          rot: [rnd() * 6.283, rnd() * 6.283, rnd() * 6.283],
          spin: (rnd() - 0.5) * (kind === "debris" ? 2.4 : 0.5),
          isSwarm: true,
        })
      );
    }
    return list;
  }, []);

  useEffect(() => {
    onSwarmReady?.(swarmData);
  }, [swarmData, onSwarmReady]);

  useEffect(() => {
    SWARM_RANGES.forEach((r, idx) => {
      const mesh = meshRefs.current[idx];
      if (!mesh) return;
      for (let k = 0; k < r.count; k++) mesh.setColorAt(k, swarmData[r.start + k].threeColor);
      mesh.instanceColor.needsUpdate = true;
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 9);
    });
  }, [swarmData]);

  const visibilityMask = useMemo(() => {
    const mask = new Uint8Array(TOTAL_SWARM);
    const matchedSample = [];
    let sat = 0, deb = 0, neo = 0;

    for (let i = 0; i < TOTAL_SWARM; i++) {
      const ok = matchesFilter(swarmData[i], filters);
      mask[i] = ok ? 1 : 0;
      if (ok) {
        if (swarmData[i].kind === "satellite") sat++;
        else if (swarmData[i].kind === "debris") deb++;
        else neo++;
        if (matchedSample.length < 40) matchedSample.push(swarmData[i]);
      }
    }
    onFilteredListChange?.({
      counts: { satellite: sat, debris: deb, asteroid: neo },
      sample: matchedSample,
    });
    return mask;
  }, [swarmData, filters, onFilteredListChange]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const d = daysRef.current;

    SWARM_RANGES.forEach((r, idx) => {
      const mesh = meshRefs.current[idx];
      if (!mesh) return;

      for (let k = 0; k < r.count; k++) {
        const i = r.start + k;
        if (!visibilityMask[i]) {
          dummy.position.set(0, 0, 0);
          dummy.scale.setScalar(0);
          dummy.updateMatrix();
          mesh.setMatrixAt(k, dummy.matrix);
          continue;
        }
        const p = swarmData[i];
        const angle = p.phase + d * p.speed * 0.035;
        dummy.position.set(
          Math.cos(angle) * p.radius,
          Math.sin(angle * 1.7 + p.phase) * p.inclination,
          Math.sin(angle) * p.radius
        );

        const boost = selected?.id === p.id ? 1.85 : hoveredIdx === i ? 1.45 : 1;
        const s = p.scale * r.vis * boost;

        if (r.key === "satellite") {
          dummy.lookAt(0, 0, 0);
          dummy.scale.setScalar(s);
        } else {
          dummy.rotation.set(p.rot[0] + t * p.spin, p.rot[1] + t * p.spin * 0.7, p.rot[2]);
          dummy.scale.set(s * p.stretch[0], s * p.stretch[1], s * p.stretch[2]);
        }
        dummy.updateMatrix();
        mesh.setMatrixAt(k, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    });

    const ring = ringRef.current;
    if (ring) {
      const idx = selected?.isSwarm ? Number(String(selected.id).slice(6)) : -1;
      const p = idx >= 0 ? swarmData[idx] : null;
      if (p && visibilityMask[idx]) {
        const a = p.phase + d * p.speed * 0.035;
        ring.position.set(
          Math.cos(a) * p.radius,
          Math.sin(a * 1.7 + p.phase) * p.inclination,
          Math.sin(a) * p.radius
        );
        ring.visible = true;
      } else {
        ring.visible = false;
      }
    }
  });

  const activeObj =
    hoveredIdx !== null && visibilityMask[hoveredIdx] ? swarmData[hoveredIdx] : null;
  const activePos = activeObj ? swarmOrbitPosition(activeObj, daysRef.current) : null;

  const materials = {
    satellite: (
      <meshStandardMaterial vertexColors metalness={0.55} roughness={0.4} emissive="#0b1a2b" />
    ),
    debris: (
      <meshStandardMaterial flatShading metalness={0.5} roughness={0.8} emissive="#1a0d08" />
    ),
    asteroid: (
      <meshStandardMaterial flatShading metalness={0.05} roughness={0.95} emissive="#140b05" />
    ),
  };

  return (
    <>
      {SWARM_RANGES.map((r, idx) => (
        <instancedMesh
          key={r.key}
          ref={(m) => (meshRefs.current[idx] = m)}
          geometry={geometries[r.key]}
          args={[undefined, undefined, r.count]}
          frustumCulled={false}
          onClick={(e) => {
            e.stopPropagation();
            const i = r.start + e.instanceId;
            if (typeof e.instanceId === "number" && visibilityMask[i]) onSelect(swarmData[i]);
          }}
          onPointerOver={(e) => {
            e.stopPropagation();
            const i = r.start + e.instanceId;
            if (typeof e.instanceId === "number" && visibilityMask[i]) setHoveredIdx(i);
          }}
          onPointerOut={() => setHoveredIdx(null)}
        >
          {materials[r.key]}
        </instancedMesh>
      ))}

      <group ref={ringRef} visible={false}>
        <Billboard>
          <mesh>
            <ringGeometry args={[0.1, 0.108, 48]} />
            <meshBasicMaterial
              color={selected?.color || "#ffffff"}
              transparent
              opacity={0.9}
              side={THREE.DoubleSide}
              toneMapped={false}
              depthTest={false}
            />
          </mesh>
        </Billboard>
      </group>

      {activeObj && activePos && (
        <Html position={[activePos.x, activePos.y + 0.12, activePos.z]} center zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
          <div style={LABEL_STYLE}>
            {activeObj.name} · {activeObj.kind.toUpperCase()}
          </div>
        </Html>
      )}
    </>
  );
}

function Scene({ days, selected, onSelect, filters, onFilteredListChange, onSwarmReady }) {
  const controls = useRef();
  const { camera } = useThree();

  const targetDays = useRef(days);
  const daysRef = useRef(days);
  targetDays.current = days;

  const hadSelection = useRef(false);

  useEffect(() => {
    const ctrl = controls.current;
    if (!ctrl) return;
    if (selected) {
      const target = orbitPosition(selected, daysRef.current);
      const outward = target.clone().normalize().multiplyScalar(0.9);
      ctrl.target.copy(target);
      camera.position.copy(target.clone().add(outward).add(new THREE.Vector3(0, 0.35, 0)));
      ctrl.minDistance = 0.35;
      hadSelection.current = true;
    } else if (hadSelection.current) {
      ctrl.target.set(0, 0, 0);
      camera.position.copy(HOME_CAMERA);
      ctrl.minDistance = 2.8;
      hadSelection.current = false;
    }
    ctrl.update();
  }, [selected, camera]);

  useFrame((_, delta) => {
    const goal = targetDays.current;
    let cur = daysRef.current;
    if (Math.abs(goal - cur) > 15) cur = goal;
    else cur += (goal - cur) * (1 - Math.exp(-delta * 10));
    daysRef.current = cur;

    const ctrl = controls.current;
    if (selected && ctrl) {
      const next = orbitPosition(selected, cur);
      const shift = next.sub(ctrl.target);
      ctrl.target.add(shift);
      camera.position.add(shift);
      ctrl.update();
    }
  });

  const visibleObjects = useMemo(
    () => OBJECTS.filter((o) => matchesFilter(o, filters)),
    [filters]
  );

  return (
    <>
      <color attach="background" args={["#02060c"]} />

      <ambientLight intensity={0.3} />
      <directionalLight position={SUN_DIR.clone().multiplyScalar(20)} intensity={3.2} color="#fff4e0" />
      <directionalLight position={SUN_DIR.clone().multiplyScalar(-12)} intensity={0.35} color="#2a5cb0" />

      <Stars radius={90} depth={40} count={4000} factor={3.2} saturation={0.25} fade speed={0.3} />
      <SunGlow />
      <SwarmField
        daysRef={daysRef}
        selected={selected}
        onSelect={onSelect}
        filters={filters}
        onFilteredListChange={onFilteredListChange}
        onSwarmReady={onSwarmReady}
      />

      <SafeBoundary fallback={<EarthFallback />}>
        <Suspense fallback={<EarthFallback />}>
          <EarthLoader />
        </Suspense>
      </SafeBoundary>

      {visibleObjects.map((object) => (
        <group key={object.id}>
          <OrbitPath object={object} selected={selected?.id === object.id} />
          <OrbitingObject
            object={object}
            daysRef={daysRef}
            selected={selected?.id === object.id}
            onSelect={onSelect}
          />
        </group>
      ))}

      <OrbitControls
        ref={controls}
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        minDistance={2.8}
        maxDistance={14}
        rotateSpeed={0.55}
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  UI                                                                 */
/* ------------------------------------------------------------------ */

function getOfficialRecordLink(object, live) {
  if (!object) return null;

  if (object.officialUrl) {
    return {
      href: object.officialUrl,
      label: object.officialLabel || "Official record",
    };
  }

  if (object.kind === "asteroid") {
    if (live?.jpl) {
      return { href: live.jpl, label: "NASA JPL page" };
    }
    const queryId = encodeURIComponent(object.neoId || object.norad || object.name);
    return {
      href: `https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=${queryId}`,
      label: "NASA JPL SBDB",
    };
  }

  if (object.norad) {
    return {
      href: `https://www.n2yo.com/satellite/?s=${encodeURIComponent(object.norad)}`,
      label: `N2YO (${object.norad})`,
    };
  }

  return null;
}

function Telemetry({ object, neo, onClose }) {
  if (!object) return null;

  const asteroid = object.kind === "asteroid";
  const live = asteroid && neo?.status === "live" ? neo.data : null;

  let note = "Demo data, not a live feed";
  if (asteroid) {
    if (live) note = "Live data: NASA NeoWs";
    else if (neo?.status === "loading") note = "Fetching live data from NASA…";
    else if (neo?.status === "error") note = "NASA feed unavailable, showing demo values";
  }

  const rock = asteroid
    ? {
        h: live?.h ?? object.h,
        diameter: live?.diameter ?? object.diameter,
        velocity: live?.velocity ?? object.velocity,
        distance: live?.distance ?? object.distance,
      }
    : null;

  const assessment = asteroid
    ? assessNeo({
        diameterM: parseDiameterMedian(rock.diameter),
        velocityKmS: Number(String(rock.velocity).replace(/,/g, "")),
        probability: object.impactProbability ?? 0,
        yearsToEvent: object.yearsToEvent,
        spectralType: object.spectralType,
        albedo: object.albedo,
      })
    : null;

  return (
    <aside className="telemetry panel" style={{ "--accent": object.color }}>
      <div className="panel-heading">
        <div>
          <div className="eyebrow">Object telemetry</div>
          <h2>{object.name}</h2>
        </div>
        <button className="icon-button" onClick={onClose} aria-label="Close telemetry">
          ×
        </button>
      </div>

      <div className="object-kind">
        <span className="status-dot accent" />
        {asteroid ? "Near-Earth object" : object.type}
      </div>

      <div className="telemetry-grid">
        {asteroid ? (
          <>
            <Metric label="Absolute magnitude (H)" value={rock.h} />
            <Metric label="Estimated diameter" value={rock.diameter} />
            <Metric label="Velocity at approach" value={`${rock.velocity} km/s`} />
            <Metric label="Miss distance" value={`${rock.distance} km`} />
            {assessment ? (
              <>
                <div className={`metric wide composition comp-${assessment.composition.key}`}>
                  <span>Composition</span>
                  <div className="risk-row">
                    <b className="comp-badge">{assessment.composition.badge}</b>
                    <strong>{assessment.composition.density.toLocaleString("en-US")} kg/m³</strong>
                  </div>
                  <small className="metric-sub">{assessment.composition.note}</small>
                </div>

                <div className="section-label">Hazard assessment</div>
                <Metric
                  label="Entry velocity"
                  value={`${assessment.entryVelocity.toFixed(2)} km/s`}
                  sub={`√(${Number(rock.velocity).toFixed(2)}² + 11.186²): approach speed plus Earth's gravity`}
                />
                <Metric label="Entry angle" value={`${assessment.entryAngleDeg}°`} sub="Calculated assumption (Shoemaker, most probable impact angle)" />
                <Metric
                  label="Kinetic energy (½ m v²)"
                  value={`${formatMegatons(assessment.energyMt)} MT`}
                  sub={`Uses entry velocity and median diameter · ≈ ${formatCompact(assessment.energyMt / 0.015)} Hiroshima-size bombs · 1 MT = 1 million tonnes of TNT`}
                  wide
                />
                <div className={`metric wide regime ${assessment.regime === "AIRBURST" ? "airburst" : "ground"}`}>
                  <span>Atmospheric breakup</span>
                  <strong>
                    {assessment.regime === "AIRBURST"
                      ? `Airburst at ${assessment.breakupAltitudeKm.toFixed(1)} km`
                      : "Surface impact"}
                  </strong>
                  <small className="metric-sub">
                    {assessment.regime === "AIRBURST"
                      ? `Air pressure reaches the body's strength (${assessment.composition.strength / 1e6} MPa) at this altitude.`
                      : "The body reaches the ground without breaking up first."}
                  </small>
                </div>
                <div className={`metric wide casualty ${assessment.exceeds ? "flag" : ""}`}>
                  <span>Expected casualties</span>
                  <div className="risk-row">
                    <strong>{formatCasualties(assessment.expectedCasualties)}</strong>
                    {assessment.exceeds && <b className="flag-chip">Above 1×10⁻⁴ limit</b>}
                  </div>
                  <small className="metric-sub">
                    If an impact occurs: about {formatCompact(assessment.casualtiesIfImpact)} people within{" "}
                    {assessment.blastRadiusKm.toFixed(0)} km. Expected = impact probability × that.
                  </small>
                </div>
                <TorinoMeter value={assessment.torino} />
                <PalermoMeter value={assessment.palermo} />
                <RiskMeter
                  level={assessment.level}
                  text={live?.pha ? `${assessment.level} · PHA` : assessment.level}
                  label="Hazard class"
                />
              </>
            ) : (
              <Metric label="Hazard assessment" value="Not enough data" wide />
            )}
          </>
        ) : (
          <>
            <Metric label="Object type" value={object.type} />
            <Metric label="Country / operator" value={object.country} />
            <Metric label="Launch date" value={object.launch} />
            <Metric label="Calculated age" value={object.age} />
            <Metric label="Retirement / decay" value={object.decay} wide />
            <Metric label="NORAD ID" value={object.norad} />
          </>
        )}
      </div>
      <div className="demo-note">
        {note}
        {(() => {
          const record = getOfficialRecordLink(object, live);
          if (!record) return null;
          return (
            <>
              {" · "}
              <a href={record.href} target="_blank" rel="noreferrer">
                {record.label}
              </a>
            </>
          );
        })()}
        {live && <div>PHA = size and orbit class, not an impact forecast.</div>}
        {asteroid && (
          <div>
            Energy assumes a sphere at the median diameter, the class density and the entry velocity. Casualties
            are a rough estimate: 16 people/km² (global mean) and 50% casualties inside the ~5 psi blast radius.
            {object.isSwarm ? " Impact probability is simulated." : " Impact probability is a reference value."}
          </div>
        )}
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------------ */
/*  HAZARD MATHS (mirrors the SQL functions in hazard_monitoring_schema.sql) */
/* ------------------------------------------------------------------ */

const DEFAULT_DENSITY = 2600; // kg/m3

// median diameter: midpoint of the "min–max m" estimate
function parseDiameterMedian(text) {
  const nums = String(text ?? "").replace(/,/g, "").match(/[\d.]+/g);
  if (!nums) return NaN;
  return (Number(nums[0]) + Number(nums[nums.length - 1])) / 2;
}

// KE = 1/2 m v^2, m = rho * 4/3 * pi * (d/2)^3, joules / 4.184e15 = megatons TNT
function kineticEnergyMt(diameterM, velocityKmS, density = DEFAULT_DENSITY) {
  const mass = density * (4 / 3) * Math.PI * Math.pow(diameterM / 2, 3);
  const v = velocityKmS * 1000;
  return (0.5 * mass * v * v) / 4.184e15;
}

// Palermo = log10( P / (fB * T) ), fB = 0.03 * E^-0.8 per year
function palermoScale(p, energyMt, years) {
  if (!(p > 0) || !(energyMt > 0) || !(years > 0)) return null;
  const background = 0.03 * Math.pow(energyMt, -0.8);
  return Math.log10(p / (background * years));
}

// Simplified Torino lookup (local 1-1,000 MT, regional 1,000-100,000 MT, global >= 100,000 MT)
function torinoScale(p, energyMt, years) {
  if (!(p > 0) || energyMt < 1 || years > 100) return 0;
  const band = energyMt >= 100000 ? 2 : energyMt >= 1000 ? 1 : 0; // local / regional / global
  if (p >= 0.99) return [8, 9, 10][band];
  if (p >= 0.01) return [3, 4, 6][band];
  if (p >= 0.0001) return [1, 2, 3][band];
  if (p >= 1e-8) return band >= 1 ? 1 : 0;
  return 0;
}

function riskLevelFrom(torino, palermo) {
  const ps = palermo ?? -99;
  if (torino >= 4 || ps > 0) return "HIGH";
  if (torino >= 2) return "ELEVATED";
  if (torino === 1 || ps >= -2) return "MODERATE";
  return "LOW";
}

// ---- composition (C-type vs S-type), same rules as the SQL trigger ----
const C_LETTERS = "CBGFPD";
const S_LETTERS = "SQVALK";
const COMPOSITION = {
  "C-TYPE": { key: "c", badge: "C-Type (Carbonaceous)", density: 1400, strength: 1e6 },
  "S-TYPE": { key: "s", badge: "S-Type (Silicate)", density: 2700, strength: 1e7 },
  UNKNOWN: { key: "u", badge: "Unclassified", density: 2600, strength: 1e7 },
};

function classifyComposition({ spectralType, albedo }) {
  const first = String(spectralType ?? "").trim().toUpperCase().charAt(0);
  let group = "UNKNOWN";
  let basis = "NONE";
  if (first && C_LETTERS.includes(first)) { group = "C-TYPE"; basis = "SPECTRAL_TYPE"; }
  else if (first && S_LETTERS.includes(first)) { group = "S-TYPE"; basis = "SPECTRAL_TYPE"; }
  else if (albedo !== null && albedo !== undefined && Number.isFinite(Number(albedo))) {
    group = Number(albedo) < 0.1 ? "C-TYPE" : "S-TYPE";
    basis = "ALBEDO";
  }
  const props = COMPOSITION[group];
  const strengthText = `rock strength ${props.strength / 1e6} MPa`;
  const note =
    basis === "SPECTRAL_TYPE"
      ? `From spectral type ${String(spectralType).trim()} · ${strengthText}`
      : basis === "ALBEDO"
      ? `Inferred from albedo ${Number(albedo).toFixed(2)} (no spectral type) · ${strengthText}`
      : `No spectral type or albedo, so default values are used · ${strengthText}`;
  return { group, basis, ...props, note };
}

// ---- entry and impact physics ----
const EARTH_ESCAPE_KM_S = 11.186;
const SEA_LEVEL_DENSITY = 1.225; // kg/m3
const SCALE_HEIGHT_KM = 7.64;
const POP_DENSITY_PER_KM2 = 16; // global mean (about 8 billion people over 510 million km2)
const CASUALTY_FRACTION = 0.5; // share of people inside the damage radius counted as casualties
const DAMAGE_RADIUS_KM_PER_CBRT_MT = 4.7; // roughly the 5 psi airblast radius for 1 MT
const CASUALTY_LIMIT = 1e-4;

const entryVelocityKmS = (vRel) => Math.sqrt(vRel * vRel + EARTH_ESCAPE_KM_S * EARTH_ESCAPE_KM_S);

function assessNeo({
  diameterM,
  velocityKmS,
  probability,
  yearsToEvent,
  spectralType,
  albedo,
  entryAngleDeg = 45,
}) {
  if (!Number.isFinite(diameterM) || !Number.isFinite(velocityKmS)) return null;
  const years = yearsToEvent ?? 10;
  const p = probability > 0 ? probability : 0;
  const composition = classifyComposition({ spectralType, albedo });

  const entryVelocity = entryVelocityKmS(velocityKmS);
  const energyMt = kineticEnergyMt(diameterM, entryVelocity, composition.density);
  const torino = torinoScale(p, energyMt, years);
  const palermo = palermoScale(p, energyMt, years);

  // airburst: altitude where air density equals strength / v^2
  const rhoBurst = composition.strength / Math.pow(entryVelocity * 1000, 2);
  const rawAltitudeKm = -SCALE_HEIGHT_KM * Math.log(rhoBurst / SEA_LEVEL_DENSITY);
  const regime = rawAltitudeKm > 0 ? "AIRBURST" : "GROUND_IMPACT";

  const blastRadiusKm = DAMAGE_RADIUS_KM_PER_CBRT_MT * Math.cbrt(energyMt);
  const casualtiesIfImpact = POP_DENSITY_PER_KM2 * Math.PI * blastRadiusKm * blastRadiusKm * CASUALTY_FRACTION;
  const expectedCasualties = p * casualtiesIfImpact;

  return {
    composition,
    entryVelocity,
    entryAngleDeg,
    energyMt,
    torino,
    palermo,
    level: riskLevelFrom(torino, palermo),
    regime,
    breakupAltitudeKm: Math.max(rawAltitudeKm, 0),
    blastRadiusKm,
    casualtiesIfImpact,
    expectedCasualties,
    exceeds: expectedCasualties > CASUALTY_LIMIT,
  };
}

function formatCasualties(n) {
  if (!(n > 0)) return "0";
  if (n >= 1000) return Math.round(n).toLocaleString("en-US");
  if (n >= 1) return n.toFixed(1);
  const [m, e] = n.toExponential(1).split("e");
  const sup = String(Math.abs(Number(e))).replace(/\d/g, (d) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[d]);
  return `${m} × 10⁻${sup}`;
}

function formatMegatons(mt) {
  if (mt >= 1000) return Math.round(mt).toLocaleString("en-US");
  if (mt >= 10) return mt.toFixed(1);
  if (mt >= 1) return mt.toFixed(2);
  if (mt >= 0.001) return mt.toFixed(3);
  return mt.toExponential(1);
}

function formatCompact(n) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} million`;
  if (n >= 1000) return Math.round(n).toLocaleString("en-US");
  return n >= 10 ? String(Math.round(n)) : n.toFixed(1);
}

const torinoBand = (n) => (n === 0 ? "w" : n === 1 ? "g" : n <= 4 ? "y" : n <= 7 ? "o" : "r");
const TORINO_TEXT = {
  w: "No hazard",
  g: "Normal: merits careful monitoring",
  y: "Meriting attention from astronomers",
  o: "Threatening close encounter",
  r: "Certain collision",
};

function TorinoMeter({ value }) {
  const band = torinoBand(value);
  return (
    <div className={`metric wide torino-meter t-${band}`}>
      <span>Torino scale</span>
      <div className="risk-row">
        <div className="torino-bars" role="meter" aria-valuemin={0} aria-valuemax={10} aria-valuenow={value} aria-label="Torino scale">
          {Array.from({ length: 11 }, (_, i) => (
            <i key={i} className={`${i <= value ? "on" : ""} t-${torinoBand(i)}`} />
          ))}
        </div>
        <strong>{value} / 10</strong>
      </div>
      <small className="metric-sub">{TORINO_TEXT[band]}</small>
    </div>
  );
}

const PALERMO_MIN = -8;
const PALERMO_MAX = 2;

function PalermoMeter({ value }) {
  const has = value !== null && Number.isFinite(value);
  const pos = has ? Math.min(1, Math.max(0, (value - PALERMO_MIN) / (PALERMO_MAX - PALERMO_MIN))) : 0;
  const zone = !has ? "none" : value > 0 ? "high" : value >= -2 ? "watch" : "low";
  const text = !has
    ? "No impact solution"
    : value > 0
    ? "Above background risk: concern"
    : value >= -2
    ? "Merits careful monitoring"
    : "No likely consequence";
  return (
    <div className={`metric wide palermo-meter z-${zone}`}>
      <span>Palermo scale</span>
      <div className="risk-row">
        <div className="palermo-track" role="meter" aria-valuemin={PALERMO_MIN} aria-valuemax={PALERMO_MAX} aria-valuenow={has ? value : PALERMO_MIN} aria-label="Palermo scale">
          {has && <i className="palermo-marker" style={{ left: `${pos * 100}%` }} />}
        </div>
        <strong>{has ? (value > 0 ? "+" : "") + value.toFixed(2) : "n/a"}</strong>
      </div>
      <small className="metric-sub">{text}</small>
    </div>
  );
}

const RISK_LEVELS = ["LOW", "MODERATE", "ELEVATED", "HIGH"];

function RiskMeter({ level, label = "Hazard risk", text }) {
  const score = Math.max(1, RISK_LEVELS.indexOf(level) + 1);
  return (
    <div className="metric wide risk-meter" data-level={score}>
      <span>{label}</span>
      <div className="risk-row">
        <div className="risk-bars" role="meter" aria-valuemin={1} aria-valuemax={4} aria-valuenow={score} aria-label={label}>
          {RISK_LEVELS.map((name, i) => (
            <i key={name} className={i < score ? "on" : ""} />
          ))}
        </div>
        <strong>{text ?? level}</strong>
      </div>
    </div>
  );
}

function LoadingOverlay() {
  const { active, progress } = useProgress();
  if (!active) return null;
  return (
    <div className="loading" role="status">
      <div className="loading-ring" />
      <strong>Loading Earth model</strong>
      <div className="meter"><i style={{ width: `${progress}%` }} /></div>
      <small>{Math.round(progress)}%</small>
    </div>
  );
}

function Metric({ label, value, highlight, wide, sub }) {
  return (
    <div className={`metric ${wide ? "wide" : ""}`}>
      <span>{label}</span>
      <strong className={highlight ? "risk-value" : ""}>{value}</strong>
      {sub && <small className="metric-sub">{sub}</small>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  LIVE DATA: NASA NeoWs (asteroid lookup by SPK-ID)                  */
/* ------------------------------------------------------------------ */

const NASA_KEY = import.meta.env.VITE_NASA_API_KEY || "DEMO_KEY";

function parseNeo(json) {
  const now = Date.now();
  const approaches = (json.close_approach_data || []).filter((a) => a.orbiting_body === "Earth");
  const upcoming = approaches
    .filter((a) => Number(a.epoch_date_close_approach) >= now)
    .sort((a, b) => Number(a.epoch_date_close_approach) - Number(b.epoch_date_close_approach))[0];
  const pick = upcoming || approaches[approaches.length - 1];
  const d = json.estimated_diameter?.meters;
  return {
    h: Number(json.absolute_magnitude_h).toFixed(1),
    diameter: d ? `${Math.round(d.estimated_diameter_min)}–${Math.round(d.estimated_diameter_max)} m` : null,
    pha: Boolean(json.is_potentially_hazardous_asteroid),
    velocity: pick ? Number(pick.relative_velocity.kilometers_per_second).toFixed(2) : null,
    distance: pick ? Math.round(Number(pick.miss_distance.kilometers)).toLocaleString("en-US") : null,
    jpl: json.nasa_jpl_url ?? null,
  };
}

export default function App() {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(null);
  const [days, setDays] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [neoMap, setNeoMap] = useState({});
  const [neoStatus, setNeoStatus] = useState("Live: NASA NeoWs");
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [allSwarm, setAllSwarm] = useState([]);
  const [swarmStats, setSwarmStats] = useState({
    counts: { satellite: 6500, debris: 2500, asteroid: 1000 },
    sample: [],
  });

  useEffect(() => {
    let active = true;
    const apiKey = import.meta.env.VITE_NASA_API_KEY || "DEMO_KEY";
    const neoIds = OBJECTS.filter((o) => o.neoId).map((o) => o.neoId);

    Promise.all(
      neoIds.map((id) =>
        fetch(`https://api.nasa.gov/neo/rest/v1/neo/${id}?api_key=${apiKey}`)
          .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
          .then((data) => [id, parseNeo(data)])
      )
    )
      .then((entries) => {
        if (!active) return;
        setNeoMap(Object.fromEntries(entries));
        setNeoStatus("Live: NASA NeoWs");
      })
      .catch(() => {
        if (!active) return;
        setNeoStatus("Cached reference data");
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!playing) return;
    let frameId;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      setDays((d) => (d + dt * 0.45 * speed) % 30);
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [playing, speed]);

  const heroMatches = useMemo(
    () => OBJECTS.filter((o) => matchesFilter(o, filters)),
    [filters]
  );

  const totalVisible =
    heroMatches.length +
    swarmStats.counts.satellite +
    swarmStats.counts.debris +
    swarmStats.counts.asteroid;

  const visibleResults = useMemo(
    () => [...heroMatches, ...swarmStats.sample].slice(0, 30),
    [heroMatches, swarmStats.sample]
  );

  const matches = useMemo(() => {
    const value = query.trim().toLowerCase();
    if (!value) return [];

    const heroHits = heroMatches.filter(
      (o) =>
        String(o.norad || "").toLowerCase().includes(value) ||
        String(o.name || "").toLowerCase().includes(value) ||
        String(o.id || "").toLowerCase().includes(value)
    );

    const swarmHits = allSwarm.filter(
      (o) =>
        String(o.norad || "").toLowerCase().includes(value) ||
        String(o.name || "").toLowerCase().includes(value)
    );

    return [...heroHits, ...swarmHits].slice(0, 12);
  }, [query, heroMatches, allSwarm]);

  const handleSearch = (e) => {
    e.preventDefault();
    if (matches[0]) {
      setSelected(matches[0]);
      setQuery("");
    }
  };

  return (
    <div className="app">
      <Canvas className="space-canvas" camera={{ position: [0, 2.6, 8.2], fov: 42 }} dpr={[1, 2]}>
        <Scene
          days={days}
          selected={selected}
          onSelect={setSelected}
          filters={filters}
          onFilteredListChange={setSwarmStats}
          onSwarmReady={setAllSwarm}
        />
      </Canvas>

      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" />
          <div>
            <div className="brand-title">ORBITGUARD-3D</div>
            <div className="brand-sub">Planetary &amp; orbital monitoring</div>
          </div>
        </div>

        <form className="search" onSubmit={handleSearch}>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search object name or NORAD ID"
            aria-label="Search object name or NORAD ID"
          />
          <button type="submit">ENTER</button>
          {matches.length > 0 && (
            <div className="search-results">
              {matches.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelected(item);
                    setQuery("");
                  }}
                >
                  <span>{item.name}</span>
                  <small>NORAD {item.norad}</small>
                </button>
              ))}
            </div>
          )}
        </form>

        <div className="status">
          <span className="dot" />
          <div>
            <div>System nominal</div>
            <small>{neoStatus}</small>
          </div>
        </div>
      </header>

      <aside className="filter-drawer panel">
        <div className="filter-header">
          <div>
            <div className="eyebrow">Orbital Filters</div>
            <strong>{totalVisible.toLocaleString()} matching objects</strong>
          </div>
          <button
            type="button"
            className="reset-btn"
            onClick={() => setFilters(DEFAULT_FILTERS)}
          >
            Clear all
          </button>
        </div>

        <div className="filter-group">
          <div className="filter-title">Object Type</div>
          {[
            [
              "satellite",
              "Satellites / Payloads",
              swarmStats.counts.satellite +
                heroMatches.filter((o) => o.kind === "satellite").length,
            ],
            [
              "debris",
              "Orbital Debris",
              swarmStats.counts.debris +
                heroMatches.filter((o) => o.kind === "debris").length,
            ],
            [
              "asteroid",
              "Near-Earth Meteors / NEOs",
              swarmStats.counts.asteroid +
                heroMatches.filter((o) => o.kind === "asteroid").length,
            ],
          ].map(([key, label, count]) => (
            <label key={key} className="filter-check">
              <input
                type="checkbox"
                checked={filters.types[key]}
                onChange={() =>
                  setFilters((f) => ({
                    ...f,
                    types: { ...f.types, [key]: !f.types[key] },
                  }))
                }
              />
              <span>{label}</span>
              <small>{count.toLocaleString()}</small>
            </label>
          ))}
        </div>

        <div className="filter-group">
          <div className="filter-title">Risk &amp; Hazard Level</div>
          <div className="chip-row">
            {["HIGH", "MODERATE", "LOW", "NOMINAL"].map((level) => {
              const active = filters.risks[level];
              return (
                <button
                  key={level}
                  type="button"
                  className={`filter-chip ${active ? "active" : ""}`}
                  onClick={() =>
                    setFilters((f) => ({
                      ...f,
                      risks: { ...f.risks, [level]: !f.risks[level] },
                    }))
                  }
                >
                  {level}
                </button>
              );
            })}
          </div>
        </div>

        <div className="filter-group">
          <div className="filter-title">Orbital Zone</div>
          <div className="chip-row">
            {[
              ["ALL", "All"],
              ["LEO", "LEO"],
              ["MEO_GEO", "MEO / GEO"],
              ["DEEP_NEO", "Deep NEO"],
            ].map(([val, label]) => (
              <button
                key={val}
                type="button"
                className={`filter-chip ${filters.orbitZone === val ? "active" : ""}`}
                onClick={() => setFilters((f) => ({ ...f, orbitZone: val }))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="filter-group">
          <div className="filter-title">
            Max Distance: <b>{(filters.maxDistanceKm / 1000000).toFixed(1)}M km</b>
          </div>
          <input
            type="range"
            min={500}
            max={75000000}
            step={50000}
            value={filters.maxDistanceKm}
            onChange={(e) =>
              setFilters((f) => ({ ...f, maxDistanceKm: Number(e.target.value) }))
            }
          />
        </div>

        <div className="filter-group">
          <div className="filter-title">Size / Mass Class</div>
          <div className="chip-row">
            {[
              ["ALL", "Any"],
              ["SMALL", "Small"],
              ["MEDIUM", "Medium"],
              ["LARGE", "Large"],
            ].map(([val, label]) => (
              <button
                key={val}
                type="button"
                className={`filter-chip ${filters.sizeClass === val ? "active" : ""}`}
                onClick={() => setFilters((f) => ({ ...f, sizeClass: val }))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="filter-results">
          <div className="filter-title">Filtered Results (Click to Focus)</div>
          <div className="results-scroll">
            {visibleResults.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`result-card ${selected?.id === item.id ? "selected" : ""}`}
                onClick={() => setSelected(item)}
              >
                <div>
                  <div className="result-name">{item.name}</div>
                  <div className="result-meta">
                    {item.kind.toUpperCase()} · NORAD {item.norad}
                  </div>
                </div>
                <span className={`risk-badge ${item.riskLevel?.toLowerCase()}`}>
                  {item.riskLevel || "LOW"}
                </span>
              </button>
            ))}
          </div>
        </div>
      </aside>

      <Telemetry
        object={selected}
        neo={selected?.neoId ? neoMap[selected.neoId] : null}
        onClose={() => setSelected(null)}
      />

      <footer className="timeline panel">
        <button
          type="button"
          className="icon-btn"
          onClick={() => setPlaying((p) => !p)}
          aria-label={playing ? "Pause simulation" : "Play simulation"}
        >
          {playing ? "❚❚" : "▶"}
        </button>
        <button
          type="button"
          className="speed-btn"
          onClick={() => setSpeed((s) => (s === 1 ? 3 : s === 3 ? 8 : 1))}
        >
          » {speed}×
        </button>
        <div className="slider-wrap">
          <div className="slider-labels">
            <span>Simulation timeline</span>
            <span>
              Day {days.toFixed(1)} <small>/ 30</small>
            </span>
          </div>
          <input
            type="range"
            min="0"
            max="30"
            step="0.1"
            value={days}
            onChange={(e) => {
              setPlaying(false);
              setDays(Number(e.target.value));
            }}
          />
          <div className="ticks">
            <span>Now</span>
            <span>+10 days</span>
            <span>+20 days</span>
            <span>+30 days</span>
          </div>
        </div>
        <div className="sim-note">Orbital simulation</div>
      </footer>
    </div>
  );
}