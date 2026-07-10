import React, { useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Sparkles, Trail } from '@react-three/drei';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';

const REGIONS = {
  cervical: { count: 7, label: 'C1–C7' },
  thoracic: { count: 12, label: 'T1–T12' },
  lumbar: { count: 5, label: 'L1–L5' },
  sacrum: { count: 1, label: 'Sacrum' },
};
const REGION_ORDER = ['cervical', 'thoracic', 'lumbar', 'sacrum'];
const TOTAL = REGION_ORDER.reduce((s, r) => s + REGIONS[r].count, 0);

const BASE_COLOR = '#38bdf8';
const GLOW_COLOR = '#fb5a7e';

const TOP_Y = 4.2;
const BOTTOM_Y = -4.2;

// Anatomical sagittal curve (Lordosis & Kyphosis)
const CURVE_CONTROL = [
  { t: 0.0, z: 0.1 },
  { t: 0.12, z: -0.4 },  // Cervical lordosis apex
  { t: 0.24, z: 0.05 },  // Cervico-thoracic junction
  { t: 0.45, z: 0.6 },   // Thoracic kyphosis apex
  { t: 0.66, z: 0.05 },  // Thoraco-lumbar junction
  { t: 0.82, z: -0.5 },  // Lumbar lordosis apex
  { t: 1.0, z: 0.25 },   // Sacrum
];

function curveZAt(t) {
  for (let i = 0; i < CURVE_CONTROL.length - 1; i++) {
    const a = CURVE_CONTROL[i];
    const b = CURVE_CONTROL[i + 1];
    if (t >= a.t && t <= b.t) {
      const local = (t - a.t) / (b.t - a.t || 1);
      return THREE.MathUtils.lerp(a.z, b.z, local);
    }
  }
  return CURVE_CONTROL[CURVE_CONTROL.length - 1].z;
}

// 1. Pre-calculate the master spine curve globally
const CURVE_POINTS = [];
for (let i = 0; i <= 50; i++) {
  const t = i / 50;
  const y = THREE.MathUtils.lerp(TOP_Y, BOTTOM_Y, t);
  const z = curveZAt(t) * 1.8; 
  CURVE_POINTS.push(new THREE.Vector3(0, y, z));
}
const SPINE_CURVE = new THREE.CatmullRomCurve3(CURVE_POINTS);

// 2. Generate anatomically aligned data 
function buildVertebraeData() {
  const list = [];
  let idx = 0;
  REGION_ORDER.forEach((region) => {
    const { count } = REGIONS[region];
    for (let i = 0; i < count; i++) {
      const t = idx / (TOTAL - 1);
      const pos = SPINE_CURVE.getPoint(t);
      const tangent = SPINE_CURVE.getTangent(t).normalize();

      // Mathematically align the vertebra to tilt perfectly with the spine's curve
      const up = tangent.clone().multiplyScalar(-1); // Up points towards the head
      const forward = new THREE.Vector3(0, 0, 1);
      const right = new THREE.Vector3().crossVectors(up, forward).normalize();
      const actualForward = new THREE.Vector3().crossVectors(right, up).normalize();

      const m = new THREE.Matrix4().makeBasis(right, up, actualForward);
      const quaternion = new THREE.Quaternion().setFromRotationMatrix(m);

      list.push({ region, i, t, pos, quaternion, key: `${region}-${i}`, isLast: i === count - 1 });
      idx++;
    }
  });
  return list;
}

function Vertebra({ v, activeRegionRef }) {
  const meshRef = useRef();
  
  // Single material instance per vertebra to ensure cohesive glowing
  const mat = useMemo(() => new THREE.MeshPhysicalMaterial({
    color: BASE_COLOR,
    emissive: BASE_COLOR,
    emissiveIntensity: 0.28,
    roughness: 0.15,
    metalness: 0.05,
    transmission: 0.55,
    thickness: 0.6,
    ior: 1.3,
    transparent: true,
    opacity: 0.92
  }), []);

  const glow = useMemo(() => new THREE.Color(GLOW_COLOR), []);
  const base = useMemo(() => new THREE.Color(BASE_COLOR), []);
  const tmp = useMemo(() => new THREE.Color(), []);
  const scaleState = useRef(1);

  useFrame(({ clock }) => {
    const isActive = activeRegionRef.current === v.region;
    const targetIntensity = isActive ? 2.2 : 0.28;
    
    mat.emissiveIntensity = THREE.MathUtils.lerp(mat.emissiveIntensity, targetIntensity, 0.08);
    tmp.copy(base).lerp(glow, isActive ? 1 : 0);
    mat.emissive.lerp(tmp, 0.08);
    mat.color.lerp(tmp, 0.08);
    
    if (meshRef.current) {
      const pulse = 1 + Math.sin(clock.elapsedTime * 1.4 + v.t * 10) * 0.02;
      const activeScale = isActive ? 1.15 : 1;
      scaleState.current = THREE.MathUtils.lerp(scaleState.current, pulse * activeScale, 0.1);
      meshRef.current.scale.setScalar(scaleState.current);
    }
  });

  // Sacrum: Custom fused shield shape
  if (v.region === 'sacrum') {
    return (
      <group ref={meshRef} position={v.pos} quaternion={v.quaternion}>
        <mesh position={[0, -0.4, -0.1]} rotation={[Math.PI, 0, 0]} scale={[1, 1, 0.5]}>
          <coneGeometry args={[0.6, 1.2, 32]} />
          <primitive object={mat} attach="material" />
        </mesh>
      </group>
    );
  }

  // Dynamic anatomical scaling based on the region
  let bScale = [1, 1, 1]; // Body (Centrum)
  let tScale = [1, 1, 1]; // Transverse Processes
  let sScale = [1, 1, 1]; // Spinous Process
  let sRotX = Math.PI / 2; // Default points straight back

  if (v.region === 'cervical') {
    bScale = [0.6, 0.7, 0.5]; 
    tScale = [0.8, 0.6, 0.6];
    sScale = [0.5, 0.5, 0.5];
    sRotX = Math.PI / 2 + Math.PI / 16; 
  } else if (v.region === 'thoracic') {
    bScale = [0.85, 0.9, 0.8]; 
    tScale = [1.2, 0.8, 0.8]; 
    sScale = [0.6, 1.2, 0.6]; // Long process pointing sharply down
    sRotX = Math.PI / 2 + Math.PI / 3.5;
  } else if (v.region === 'lumbar') {
    bScale = [1.2, 1.1, 1.0]; // Massive weight-bearing bodies
    tScale = [1.0, 1.0, 1.0];
    sScale = [0.8, 0.8, 1.0]; // Short, thick, pointing straight back
    sRotX = Math.PI / 2;
  }

  return (
    <group ref={meshRef} position={v.pos} quaternion={v.quaternion}>
      
      {/* Centrum (Anterior Body) */}
      <mesh position={[0, 0, -0.15]} scale={bScale}>
        <cylinderGeometry args={[0.22, 0.22, 0.25, 32]} />
        <primitive object={mat} attach="material" />
      </mesh>
      
      {/* Left & Right Pedicles/Laminae (The arch protecting the spinal cord) */}
      <mesh position={[-0.1, 0, 0.05]} rotation={[0, -Math.PI / 4, 0]}>
        <boxGeometry args={[0.06, 0.15, 0.25]} />
        <primitive object={mat} attach="material" />
      </mesh>
      <mesh position={[0.1, 0, 0.05]} rotation={[0, Math.PI / 4, 0]}>
        <boxGeometry args={[0.06, 0.15, 0.25]} />
        <primitive object={mat} attach="material" />
      </mesh>

      {/* Transverse Processes (Lateral) */}
      <mesh position={[-0.25, 0, 0.05]} rotation={[0, 0, Math.PI / 2]} scale={tScale}>
        <cylinderGeometry args={[0.04, 0.02, 0.25, 8]} />
        <primitive object={mat} attach="material" />
      </mesh>
      <mesh position={[0.25, 0, 0.05]} rotation={[0, 0, -Math.PI / 2]} scale={tScale}>
        <cylinderGeometry args={[0.04, 0.02, 0.25, 8]} />
        <primitive object={mat} attach="material" />
      </mesh>

      {/* Spinous Process (Posterior) */}
      <mesh position={[0, -sScale[1]*0.08, 0.2]} rotation={[sRotX, 0, 0]} scale={sScale}>
        <cylinderGeometry args={[0.05, 0.02, 0.3, 8]} />
        <primitive object={mat} attach="material" />
      </mesh>
      
    </group>
  );
}

function SensorNode({ position, quaternion, activeRegionRef, region }) {
  const ref = useRef();
  const ringRef = useRef();
  
  useFrame(({ clock }) => {
    const isActive = activeRegionRef.current === region;
    const s = 1 + Math.sin(clock.elapsedTime * 3) * 0.08;
    if (ref.current) ref.current.scale.setScalar(s * (isActive ? 1.6 : 1));
    if (ringRef.current) {
      ringRef.current.rotation.z += 0.01;
      ringRef.current.material.opacity = THREE.MathUtils.lerp(
        ringRef.current.material.opacity, isActive ? 0.9 : 0.25, 0.08
      );
    }
  });
  
  return (
    <group position={position} quaternion={quaternion}>
      <group position={[0.45, 0, 0]}> {/* Offset to the side of the spine */}
        <mesh ref={ref}>
          <sphereGeometry args={[0.13, 16, 16]} />
          <meshBasicMaterial color="#fde047" toneMapped={false} />
        </mesh>
        <mesh ref={ringRef} rotation={[Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.22, 0.27, 32]} />
          <meshBasicMaterial color="#fde047" transparent opacity={0.25} side={THREE.DoubleSide} />
        </mesh>
      </group>
    </group>
  );
}

function EnergyPulse({ offset, speed, color }) {
  const ref = useRef();
  useFrame(({ clock }) => {
    const t = (clock.elapsedTime * speed + offset) % 1;
    const p = SPINE_CURVE.getPointAt(Math.min(0.999, t));
    if (ref.current) ref.current.position.copy(p);
  });
  
  return (
    <Trail width={2.2} length={5} color={color} attenuation={(t) => t * t}>
      <mesh ref={ref}>
        <sphereGeometry args={[0.05, 8, 8]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
    </Trail>
  );
}

function SpinalColumn({ activeRegionRef }) {
  const vertebrae = useMemo(() => buildVertebraeData(), []);
  const tubeGeo = useMemo(() => new THREE.TubeGeometry(SPINE_CURVE, 160, 0.045, 8, false), []);

  const neckSensor = vertebrae.find((v) => v.region === 'cervical' && v.isLast);
  const backSensor = vertebrae.find((v) => v.region === 'thoracic' && v.isLast);

  return (
    <group>
      {/* Central Spinal Cord */}
      <mesh geometry={tubeGeo}>
        <meshPhysicalMaterial
          color="#7dd3fc"
          roughness={0.2}
          transmission={0.9}
          thickness={0.5}
          transparent
          opacity={0.4}
        />
      </mesh>
      
      {vertebrae.map((v) => (
        <Vertebra key={v.key} v={v} activeRegionRef={activeRegionRef} />
      ))}
      
      {neckSensor && (
        <SensorNode position={neckSensor.pos} quaternion={neckSensor.quaternion} activeRegionRef={activeRegionRef} region="cervical" />
      )}
      {backSensor && (
        <SensorNode position={backSensor.pos} quaternion={backSensor.quaternion} activeRegionRef={activeRegionRef} region="thoracic" />
      )}
      
      <EnergyPulse offset={0} speed={0.09} color="#67e8f9" />
      <EnergyPulse offset={0.5} speed={0.07} color="#fb7185" />
    </group>
  );
}

function SpineRig({ progressRef, activeRegionRef }) {
  const groupRef = useRef();
  const rotY = useRef(0);

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const progress = progressRef.current || 0;
    const targetY = THREE.MathUtils.lerp(-TOP_Y, -BOTTOM_Y, progress);
    groupRef.current.position.y = THREE.MathUtils.lerp(groupRef.current.position.y, targetY, 0.06);

    rotY.current += delta * 0.1;
    const scrollTilt = THREE.MathUtils.lerp(-0.3, 0.3, progress);
    groupRef.current.rotation.y = Math.sin(rotY.current) * 0.15 + scrollTilt;
  });

  return (
    <group ref={groupRef}>
      <SpinalColumn activeRegionRef={activeRegionRef} />
    </group>
  );
}

export default function SpineScene({ progressRef, activeRegionRef }) {
  return (
    <Canvas
      camera={{ position: [0, 0, 7.5], fov: 42 }}
      dpr={[1, 1.75]}
      gl={{ antialias: true, alpha: true }}
      style={{ background: 'transparent' }}
    >
      <fog attach="fog" args={['#020617', 7, 15]} />
      <ambientLight intensity={0.3} />
      <directionalLight position={[3, 4, 5]} intensity={0.6} color="#e0f2fe" />
      <pointLight position={[-4, -1, 3]} intensity={0.35} color="#38bdf8" />
      <pointLight position={[3, -3, 2]} intensity={0.3} color="#fb7185" />
      
      <Sparkles count={70} scale={[9, 10, 6]} size={1.4} speed={0.2} opacity={0.3} color="#7dd3fc" />
      
      {/* Fixed diagonal tilt for a floating UI aesthetic */}
      <group rotation={[0.12, 0, 0.22]}>
        <SpineRig progressRef={progressRef} activeRegionRef={activeRegionRef} />
      </group>
      
      <EffectComposer>
        <Bloom luminanceThreshold={0.3} luminanceSmoothing={0.8} intensity={1} mipmapBlur />
        <Vignette eskil={false} offset={0.15} darkness={0.6} />
      </EffectComposer>
    </Canvas>
  );
}