import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { useMemo, useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { live } from '../engine'
import { stickOf } from '../kit'
import { keyAt } from '../piano'
import { useStore } from '../store'
import { HAND_LINKS, type HandFrame } from '../tracking/hands'

const SEGMENTS = 26
const MAX_THREADS = 32
const VERTS = MAX_THREADS * SEGMENTS * 6

const RIBBON_VERT = /* glsl */ `
attribute vec2 aN;
attribute float aAlong;
attribute float aSide;
attribute float aTension;
attribute float aEnergy;
attribute float aSpark;
attribute float aLife;
attribute float aDir;
attribute float aFrozen;
uniform float uTime;
varying float vAlong;
varying float vSide;
varying float vTension;
varying float vEnergy;
varying float vSpark;
varying float vLife;
varying float vDir;
varying float vFrozen;
void main() {
  float vib = aEnergy * 0.011 + aTension * 0.0022;
  float wave = sin(aAlong * 17.0 + uTime * (6.0 + aTension * 22.0)) * vib;
  vec3 p = position + vec3(aN * wave, 0.0);
  vAlong = aAlong;
  vSide = aSide;
  vTension = aTension;
  vEnergy = aEnergy;
  vSpark = aSpark;
  vLife = aLife;
  vDir = aDir;
  vFrozen = aFrozen;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`

const RIBBON_FRAG = /* glsl */ `
precision highp float;
uniform float uPalette;
varying float vAlong;
varying float vSide;
varying float vTension;
varying float vEnergy;
varying float vSpark;
varying float vLife;
varying float vDir;
varying float vFrozen;
void main() {
  float d = abs(vSide);
  float core = exp(-d * d * 14.0);
  float halo = exp(-d * d * 2.1) * 0.42;
  float ends = exp(-pow(vAlong * 20.0, 2.0)) + exp(-pow((1.0 - vAlong) * 20.0, 2.0));
  vec3 ice = vec3(0.82, 0.9, 1.0);
  vec3 gold = vec3(1.0, 0.76, 0.38);
  vec3 ember = vec3(1.0, 0.34, 0.16);
  float tn = clamp(vTension, 0.0, 1.25);
  vec3 col = mix(ice, gold, smoothstep(0.0, 0.85, tn));
  col = mix(col, ember, smoothstep(0.78, 1.25, tn));
  if (uPalette > 0.5 && uPalette < 1.5) col = mix(vec3(0.7, 0.84, 1.0), vec3(1.0), tn);
  else if (uPalette >= 1.5) col = mix(gold, ember, clamp(tn, 0.0, 1.0));
  float delta = vAlong - vSpark;
  float head = exp(-pow(delta * 11.0, 2.0)) * vLife;
  float behind = vDir >= 0.0 ? step(vAlong, vSpark) : step(vSpark, vAlong);
  float trail = exp(-abs(delta) * 5.5) * vLife * behind;
  vec3 rgb = col * (core * 1.2 + halo + ends * 0.6) + vec3(1.0, 0.97, 0.9) * head * 4.4 + col * trail * 1.7;
  rgb *= mix(1.0, 0.25, vFrozen);
  gl_FragColor = vec4(rgb, 1.0);
}
`

const CAM_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const CAM_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uMap;
uniform float uMirror;
void main() {
  vec2 uv = vUv;
  if (uMirror > 0.5) uv.x = 1.0 - uv.x;
  vec3 c = texture2D(uMap, uv).rgb;
  float g = dot(c, vec3(0.299, 0.587, 0.114));
  gl_FragColor = vec4(mix(vec3(g), c, 0.16) * 0.17, 1.0);
}
`

function toWorld(x: number, y: number, z: number, aspect: number) {
  return {
    x: (x - 0.5) * 2 * aspect,
    y: (0.5 - y) * 2,
    z: -z * 0.45,
  }
}

function paletteIndex(id: string) {
  if (id === 'ice') return 1
  if (id === 'ember') return 2
  return 0
}

function Stage() {
  const ribbon = useMemo(() => makeRibbon(), [])
  const ribbonMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
        side: THREE.DoubleSide,
        toneMapped: false,
        uniforms: { uTime: { value: 0 }, uPalette: { value: 0 } },
        vertexShader: RIBBON_VERT,
        fragmentShader: RIBBON_FRAG,
      }),
    [],
  )
  const camMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        depthWrite: false,
        toneMapped: false,
        uniforms: {
          uMap: { value: new THREE.Texture() },
          uMirror: { value: 1 },
        },
        vertexShader: CAM_VERT,
        fragmentShader: CAM_FRAG,
      }),
    [],
  )
  const camRef = useRef<THREE.Mesh>(null)
  const videoTex = useRef<THREE.VideoTexture | null>(null)
  const skel = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(2 * HAND_LINKS.length * 2 * 3), 3))
    const mat = new THREE.LineBasicMaterial({ color: '#d7e6ff', transparent: true, opacity: 0.4, depthWrite: false })
    const lines = new THREE.LineSegments(geo, mat)
    lines.frustumCulled = false
    lines.visible = false
    return lines
  }, [])
  const dust = useMemo(() => makeDust(), [])
  const palms = useMemo(() => {
    const mat = new THREE.MeshBasicMaterial({
      color: '#f0c27a',
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
    return [0, 1].map(() => {
      const mesh = new THREE.Mesh(new THREE.CircleGeometry(1, 28), mat)
      mesh.visible = false
      mesh.frustumCulled = false
      return mesh
    })
  }, [])

  useFrame(({ camera, clock }) => {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight)
    live.aspect = aspect
    const cam = camera as THREE.OrthographicCamera
    cam.left = -aspect
    cam.right = aspect
    cam.top = 1
    cam.bottom = -1
    cam.near = 0.1
    cam.far = 40
    cam.position.set(0, 0, 10)
    cam.lookAt(0, 0, 0)
    cam.zoom = 1
    cam.rotation.z = 0
    cam.updateProjectionMatrix()

    const settings = useStore.getState()
    ribbonMat.uniforms.uTime.value = clock.elapsedTime
    ribbonMat.uniforms.uPalette.value = paletteIndex(settings.palette)
    writeRibbon(ribbon, aspect)

    const video = live.video
    const mesh = camRef.current
    if (mesh) {
      mesh.visible = settings.showWebcam && !!video && video.readyState >= 2
      mesh.scale.set(aspect, 1, 1)
      if (video && video.readyState >= 2 && !videoTex.current) {
        const tex = new THREE.VideoTexture(video)
        tex.colorSpace = THREE.SRGBColorSpace
        tex.minFilter = THREE.LinearFilter
        tex.magFilter = THREE.LinearFilter
        videoTex.current = tex
        camMat.uniforms.uMap.value = tex
      }
      camMat.uniforms.uMirror.value = settings.mirror ? 1 : 0
    }

    writeSkeleton(skel, aspect, settings.showSkeleton)
    writePalms(palms, aspect)
    const dustMat = dust.material as THREE.PointsMaterial
    dustMat.opacity = 0.07 + live.energy * 0.4
    driftDust(dust, aspect, clock.elapsedTime)
  })

  return (
    <>
      <mesh ref={camRef} material={camMat} position={[0, 0, -0.6]} frustumCulled={false}>
        <planeGeometry args={[2, 2]} />
      </mesh>
      <primitive object={dust} />
      <primitive object={palms[0]} />
      <primitive object={palms[1]} />
      <primitive object={skel} />
      <mesh geometry={ribbon} material={ribbonMat} frustumCulled={false} renderOrder={2} />
      <DrumKit />
      <PianoKeys />
      <EffectComposer multisampling={0} frameBufferType={THREE.HalfFloatType} enableNormalPass={false}>
        <Bloom luminanceThreshold={0.22} luminanceSmoothing={0.2} intensity={0.85} mipmapBlur radius={0.55} />
      </EffectComposer>
    </>
  )
}

function makeRibbon() {
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(VERTS * 3), 3))
  geo.setAttribute('aN', new THREE.BufferAttribute(new Float32Array(VERTS * 2), 2))
  for (const name of ['aAlong', 'aSide', 'aTension', 'aEnergy', 'aSpark', 'aLife', 'aDir', 'aFrozen']) {
    geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(VERTS), 1))
  }
  geo.setDrawRange(0, 0)
  return geo
}

function writeRibbon(geo: THREE.BufferGeometry, aspect: number) {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute
  const normal = geo.getAttribute('aN') as THREE.BufferAttribute
  const along = geo.getAttribute('aAlong') as THREE.BufferAttribute
  const side = geo.getAttribute('aSide') as THREE.BufferAttribute
  const tension = geo.getAttribute('aTension') as THREE.BufferAttribute
  const energy = geo.getAttribute('aEnergy') as THREE.BufferAttribute
  const spark = geo.getAttribute('aSpark') as THREE.BufferAttribute
  const life = geo.getAttribute('aLife') as THREE.BufferAttribute
  const dir = geo.getAttribute('aDir') as THREE.BufferAttribute
  const frozen = geo.getAttribute('aFrozen') as THREE.BufferAttribute
  const list = live.threads.slice(0, MAX_THREADS)
  let v = 0
  for (const t of list) {
    const A = toWorld(t.ax, t.ay, t.az, aspect)
    const B = toWorld(t.bx, t.by, t.bz, aspect)
    const dx = B.x - A.x
    const dy = B.y - A.y
    const len = Math.hypot(dx, dy) || 1
    const nx = -dy / len
    const ny = dx / len
    const tn = Math.max(0, Math.min(1, t.tension))
    const thick = (0.0028 + (1 - tn) * 0.008) * (0.4 + 0.6 * t.fade)
    const fr = t.frozenA && t.frozenB ? 1 : t.frozenA || t.frozenB ? 0.4 : 0
    for (let s = 0; s < SEGMENTS; s++) {
      const a0 = s / SEGMENTS
      const a1 = (s + 1) / SEGMENTS
      const corners: [number, number][] = [
        [a0, -1], [a0, 1], [a1, 1],
        [a0, -1], [a1, 1], [a1, -1],
      ]
      for (const [al, sd] of corners) {
        pos.setXYZ(v, A.x + dx * al + nx * sd * thick, A.y + dy * al + ny * sd * thick, A.z + (B.z - A.z) * al)
        normal.setXY(v, nx, ny)
        along.setX(v, al)
        side.setX(v, sd)
        tension.setX(v, t.tension)
        energy.setX(v, t.energy * t.fade)
        spark.setX(v, t.sparkU)
        life.setX(v, t.sparkLife * t.fade)
        dir.setX(v, t.sparkDir)
        frozen.setX(v, fr)
        v += 1
      }
    }
  }
  pos.needsUpdate = true
  normal.needsUpdate = true
  along.needsUpdate = true
  side.needsUpdate = true
  tension.needsUpdate = true
  energy.needsUpdate = true
  spark.needsUpdate = true
  life.needsUpdate = true
  dir.needsUpdate = true
  frozen.needsUpdate = true
  geo.setDrawRange(0, v)
}

function writeSkeleton(lines: THREE.LineSegments, aspect: number, show: boolean) {
  lines.visible = show
  if (!show) return
  const pos = lines.geometry.getAttribute('position') as THREE.BufferAttribute
  let v = 0
  for (const hand of live.hands) {
    if (!hand.present) continue
    for (const [i, j] of HAND_LINKS) {
      const a = worldLm(hand, i, aspect)
      const b = worldLm(hand, j, aspect)
      if (!a || !b) continue
      pos.setXYZ(v++, a.x, a.y, a.z)
      pos.setXYZ(v++, b.x, b.y, b.z)
    }
  }
  pos.needsUpdate = true
  lines.geometry.setDrawRange(0, v)
}

function writePalms(meshes: THREE.Mesh[], aspect: number) {
  const hands = live.hands.filter((h) => h.present)
  meshes.forEach((mesh, i) => {
    const hand = hands[i]
    if (!hand) {
      mesh.visible = false
      return
    }
    mesh.visible = true
    const p = toWorld(hand.palmX, hand.palmY, 0, aspect)
    mesh.position.set(p.x, p.y, 0.05)
    const s = 0.045 + (hand.open ? 0.018 : 0)
    mesh.scale.setScalar(s)
  })
}

function worldLm(hand: HandFrame, index: number, aspect: number) {
  const lm = hand.landmarks[index]
  if (!lm) return null
  return toWorld(lm.x, lm.y, lm.z, aspect)
}

function makeDust() {
  const n = 72
  const pos = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 4
    pos[i * 3 + 1] = Math.random() * 2 - 1
    pos[i * 3 + 2] = -0.15 - Math.random() * 0.25
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  const mat = new THREE.PointsMaterial({
    color: '#d7e6ff',
    size: 0.011,
    transparent: true,
    opacity: 0.12,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  })
  const points = new THREE.Points(geo, mat)
  points.frustumCulled = false
  return points
}

function driftDust(points: THREE.Points, aspect: number, time: number) {
  const pos = points.geometry.getAttribute('position') as THREE.BufferAttribute
  const arr = pos.array as Float32Array
  const span = aspect
  for (let i = 0; i < arr.length; i += 3) {
    arr[i + 1] += 0.0007 + (i % 7) * 0.00012
    arr[i] += Math.sin(time * 0.15 + i) * 0.0004
    if (arr[i + 1] > 1.08) arr[i + 1] = -1.08
    if (arr[i] > span) arr[i] = -span
    if (arr[i] < -span) arr[i] = span
  }
  pos.needsUpdate = true
}

function mat(color: string, opacity: number, additive: boolean) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    side: THREE.DoubleSide,
  })
}

function disc(radius: number, color: string, opacity: number, additive: boolean) {
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 56), mat(color, opacity, additive))
  mesh.renderOrder = 3
  return mesh
}

function ring(inner: number, outer: number, color: string, opacity: number) {
  const mesh = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 56), mat(color, opacity, true))
  mesh.renderOrder = 4
  return mesh
}

function makePiece(family: string) {
  const group = new THREE.Group()
  if (family === 'cymbal' || family === 'hat') {
    const brass = family === 'hat' ? '#d5e6f4' : '#e4c27a'
    const rim = family === 'hat' ? '#f7fbff' : '#ffe6a6'
    group.add(disc(0.96, brass, 0.62, false))
    group.add(ring(0.28, 0.34, rim, 0.7))
    group.add(ring(0.58, 0.66, rim, 0.55))
    group.add(ring(0.88, 1, rim, 0.9))
    group.add(disc(0.16, '#fff8ea', 0.9, true))
    if (family === 'hat') {
      const lower = disc(0.96, '#b9c9d8', 0.45, false)
      lower.position.y = -0.55
      group.add(lower)
    }
  } else {
    const head = family === 'kick' ? '#b7a48c' : family === 'snare' ? '#f3eee6' : '#e7d7be'
    const hoop = family === 'snare' ? '#fff4e4' : '#f0c27a'
    group.add(disc(0.9, head, 0.92, false))
    group.add(ring(0.9, 1, hoop, 0.95))
    group.add(ring(0.72, 0.78, hoop, 0.35))
    if (family === 'kick') group.add(ring(0.16, 0.28, '#f0c27a', 0.8))
    if (family === 'snare') group.add(ring(0.96, 1, '#ffffff', 0.55))
  }
  group.userData.family = family
  return group
}

function makeKit() {
  const root = new THREE.Group()
  root.frustumCulled = false
  for (const id of ['crash', 'ride', 'hat', 'tom1', 'tom2', 'snare', 'floor', 'kick']) {
    const family = id === 'crash' || id === 'ride' ? 'cymbal' : id === 'hat' ? 'hat' : id === 'snare' ? 'snare' : id === 'kick' ? 'kick' : 'tom'
    const piece = makePiece(family)
    piece.name = id
    root.add(piece)
  }
  const stands = new THREE.BufferGeometry()
  stands.setAttribute('position', new THREE.BufferAttribute(new Float32Array(8 * 2 * 3), 3))
  const lines = new THREE.LineSegments(
    stands,
    new THREE.LineBasicMaterial({ color: '#f0c27a', transparent: true, opacity: 0.35, depthTest: false }),
  )
  lines.frustumCulled = false
  lines.renderOrder = 2
  root.add(lines)
  const sticks: THREE.Mesh[] = []
  const stickMat = mat('#f6f1e7', 0.9, false)
  for (let i = 0; i < 2; i++) {
    const stick = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), stickMat)
    stick.visible = false
    stick.frustumCulled = false
    stick.renderOrder = 5
    root.add(stick)
    sticks.push(stick)
  }
  root.userData.sticks = sticks
  root.userData.stands = lines
  return root
}

function DrumKit() {
  const root = useMemo(() => makeKit(), [])
  useFrame(({ clock }) => {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight)
    const pieces = live.kit
    root.visible = pieces.length > 0
    const sticks = root.userData.sticks as THREE.Mesh[]
    const stands = root.userData.stands as THREE.LineSegments
    if (!pieces.length) {
      sticks.forEach((stick) => { stick.visible = false })
      return
    }
    const pos = stands.geometry.getAttribute('position') as THREE.BufferAttribute
    pieces.forEach((piece, index) => {
      const group = root.getObjectByName(piece.id)
      if (!group) return
      const p = toWorld(piece.x, piece.y, 0, aspect)
      const e = piece.energy
      group.position.set(p.x, p.y, 0.12)
      group.scale.set(piece.rx * 2 * aspect * (1 + e * 0.05), piece.ry * 2 * (1 + e * 0.08), 1)
      group.rotation.z = (piece.family === 'cymbal' || piece.family === 'hat')
        ? Math.sin(clock.elapsedTime * 21 + index) * e * 0.22
        : 0
      const foot = toWorld(piece.x, piece.y + piece.ry * 1.15, 0, aspect)
      const drop = piece.family === 'kick' ? 0.02 : 0.16
      pos.setXYZ(index * 2, p.x, p.y, 0.05)
      pos.setXYZ(index * 2 + 1, foot.x, foot.y - drop, 0.05)
    })
    pos.needsUpdate = true
    let n = 0
    for (const hand of live.hands) {
      const mesh = sticks[n++]
      if (!mesh) continue
      const held = hand.present ? stickOf(hand.landmarks) : null
      if (!held) {
        mesh.visible = false
        continue
      }
      const A = toWorld(held.butt.x, held.butt.y, 0, aspect)
      const B = toWorld(held.tip.x, held.tip.y, 0, aspect)
      const len = Math.hypot(B.x - A.x, B.y - A.y)
      mesh.visible = len > 0.02
      mesh.position.set((A.x + B.x) / 2, (A.y + B.y) / 2, 0.42)
      mesh.rotation.z = Math.atan2(B.y - A.y, B.x - A.x) - Math.PI / 2
      mesh.scale.set(0.012, len, 1)
    }
    for (; n < sticks.length; n++) sticks[n].visible = false
  })
  return <primitive object={root} />
}

const PIANO_TIPS = [8, 12, 16, 20]

type GlassKey = { fill: THREE.Mesh; edge: THREE.LineSegments }

function glassLook(black: boolean, tonic: boolean, scaleTone: boolean, energy: number, hover: boolean) {
  const hot = Math.min(1, Math.max(0, energy))
  let color = black ? '#8e98a6' : '#b7c0cc'
  let fill = 0
  let line = black ? 0.34 : 0.22
  if (scaleTone) {
    color = black ? '#d5e4f8' : '#e4eef8'
    line = black ? 0.62 : 0.46
  }
  if (tonic) {
    color = '#f0c27a'
    line = 0.82
  }
  if (hover && hot < 0.25) {
    fill = 0.07
    line = Math.max(line, 0.92)
  }
  if (hot > 0.04) {
    if (hot > 0.4) color = '#fff8ee'
    fill = 0.05 + hot * 0.38
    line = Math.max(line, 0.55 + hot * 0.45)
  }
  return { color, fill, line }
}

function makeGlassKey(order: number, fillGeo: THREE.PlaneGeometry, edgeGeo: THREE.EdgesGeometry): GlassKey {
  const fill = new THREE.Mesh(
    fillGeo,
    new THREE.MeshBasicMaterial({
      color: '#e4eef8',
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  const edge = new THREE.LineSegments(
    edgeGeo,
    new THREE.LineBasicMaterial({
      color: '#e4eef8',
      transparent: true,
      opacity: 0.4,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  fill.frustumCulled = false
  edge.frustumCulled = false
  fill.renderOrder = order
  edge.renderOrder = order + 1
  return { fill, edge }
}

function paintGlass(skin: GlassKey, key: { black: boolean; tonic: boolean; scaleTone: boolean; energy: number; x: number; y: number; w: number; h: number }, hover: boolean, aspect: number) {
  const look = glassLook(key.black, key.tonic, key.scaleTone, key.energy, hover)
  const p = toWorld(key.x + key.w / 2, key.y + key.h / 2, 0, aspect)
  const z = key.black ? 0.3 : 0.18
  const sx = Math.max(0.001, key.w * 2 * aspect * 0.96)
  const sy = Math.max(0.001, key.h * 2 * 0.98)
  for (const mesh of [skin.fill, skin.edge]) {
    mesh.visible = true
    mesh.position.set(p.x, p.y, z)
    mesh.scale.set(sx, sy, 1)
  }
  const fillMat = skin.fill.material as THREE.MeshBasicMaterial
  const lineMat = skin.edge.material as THREE.LineBasicMaterial
  fillMat.color.set(look.color)
  fillMat.opacity = look.fill
  lineMat.color.set(look.color)
  lineMat.opacity = look.line
}

function PianoKeys() {
  const board = useMemo(() => {
    const group = new THREE.Group()
    const fillGeo = new THREE.PlaneGeometry(1, 1)
    const edgeGeo = new THREE.EdgesGeometry(fillGeo)
    const whites: GlassKey[] = []
    const blacks: GlassKey[] = []
    for (let i = 0; i < 15; i++) {
      const skin = makeGlassKey(3, fillGeo, edgeGeo)
      group.add(skin.fill, skin.edge)
      whites.push(skin)
    }
    for (let i = 0; i < 10; i++) {
      const skin = makeGlassKey(5, fillGeo, edgeGeo)
      group.add(skin.fill, skin.edge)
      blacks.push(skin)
    }
    const rails = new THREE.BufferGeometry()
    rails.setAttribute('position', new THREE.BufferAttribute(new Float32Array(4 * 3), 3))
    const lip = new THREE.LineSegments(
      rails,
      new THREE.LineBasicMaterial({
        color: '#f0c27a',
        transparent: true,
        opacity: 0.28,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    lip.frustumCulled = false
    lip.renderOrder = 3
    group.add(lip)
    const tips: THREE.Mesh[] = []
    for (let i = 0; i < 8; i++) {
      const tip = new THREE.Mesh(
        new THREE.CircleGeometry(0.011, 14),
        new THREE.MeshBasicMaterial({
          color: '#fff8ee',
          transparent: true,
          opacity: 0.9,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
          blending: THREE.AdditiveBlending,
        }),
      )
      tip.visible = false
      tip.frustumCulled = false
      tip.renderOrder = 6
      group.add(tip)
      tips.push(tip)
    }
    group.userData = { whites, blacks, lip, tips }
    return group
  }, [])
  useFrame(() => {
    const keys = live.piano
    const aspect = window.innerWidth / Math.max(1, window.innerHeight)
    board.visible = keys.length > 0
    const tips = board.userData.tips as THREE.Mesh[]
    if (!keys.length) {
      tips.forEach((tip) => { tip.visible = false })
      return
    }
    const under = new Set<number>()
    let n = 0
    for (const hand of live.hands) {
      if (!hand.present) continue
      for (const tipIndex of PIANO_TIPS) {
        const lm = hand.landmarks[tipIndex]
        const mark = tips[n++]
        if (!mark) continue
        if (!lm || lm.c < 0.6) {
          mark.visible = false
          continue
        }
        const p = toWorld(lm.x, lm.y, 0, aspect)
        mark.visible = true
        mark.position.set(p.x, p.y, 0.42)
        const key = keyAt(lm.x, lm.y, keys)
        if (key) under.add(key.midi)
      }
    }
    for (; n < tips.length; n++) tips[n].visible = false
    const whites = board.userData.whites as GlassKey[]
    const blacks = board.userData.blacks as GlassKey[]
    let w = 0
    let b = 0
    let top: { x: number; y: number } | null = null
    let bottom: { x: number; y: number } | null = null
    let right = 0
    for (const key of keys) {
      const skin = key.black ? blacks[b++] : whites[w++]
      if (!skin) continue
      paintGlass(skin, key, under.has(key.midi), aspect)
      if (key.black) continue
      const left = toWorld(key.x, key.y, 0, aspect)
      const foot = toWorld(key.x, key.y + key.h, 0, aspect)
      const end = toWorld(key.x + key.w, key.y, 0, aspect)
      if (!top) top = left
      if (!bottom) bottom = foot
      right = end.x
    }
    const lip = board.userData.lip as THREE.LineSegments
    const pos = lip.geometry.getAttribute('position') as THREE.BufferAttribute
    if (top && bottom) {
      pos.setXYZ(0, top.x, top.y, 0.16)
      pos.setXYZ(1, right, top.y, 0.16)
      pos.setXYZ(2, bottom.x, bottom.y, 0.16)
      pos.setXYZ(3, right, bottom.y, 0.16)
      pos.needsUpdate = true
    }
  })
  return <primitive object={board} />
}

export function Scene() {
  return (
    <Canvas
      className="stage-canvas"
      orthographic
      dpr={[1, 1.5]}
      gl={{ antialias: false, alpha: false, powerPreference: 'high-performance' }}
      camera={{ position: [0, 0, 10], near: 0.1, far: 40, zoom: 1 }}
      onCreated={({ gl }) => {
        gl.setClearColor('#07080b')
        gl.toneMapping = THREE.NoToneMapping
      }}
    >
      <Stage />
    </Canvas>
  )
}
