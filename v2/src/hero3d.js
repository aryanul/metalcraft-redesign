import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'

const clamp01 = (v) => Math.min(1, Math.max(0, v))
const ramp = (v, a, b) => clamp01((v - a) / (b - a))
const smooth = (t) => t * t * (3 - 2 * t)
const lerp = (a, b, t) => a + (b - a) * t

// same sheet as the Blender film: SS 304, flower-of-life petals cut through
const SW = 2.4, SH = 3.2, SD = 0.06, PR = 0.42
const CUT0 = 0.19, CUT1 = 0.6, GATE0 = 0.8

/* brushed hairline grain, drawn once */
function brushed() {
  const c = document.createElement('canvas'); c.width = c.height = 1024
  const g = c.getContext('2d'); g.fillStyle = '#808080'; g.fillRect(0, 0, 1024, 1024)
  for (let i = 0; i < 9000; i++) {
    const v = 90 + Math.random() * 80 | 0
    g.strokeStyle = `rgba(${v},${v},${v},${0.08 + Math.random() * 0.25})`; g.lineWidth = Math.random() * 1.6
    const y = Math.random() * 1024, x = Math.random() * 1024, l = 200 + Math.random() * 900
    g.beginPath(); g.moveTo(x - l / 2, y); g.lineTo(x + l / 2, y); g.stroke()
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(0.5, 0.5); t.anisotropy = 8
  return t
}
function glow(color) {
  const c = document.createElement('canvas'); c.width = c.height = 256
  const g = c.getContext('2d'), r = g.createRadialGradient(128, 128, 0, 128, 128, 128)
  r.addColorStop(0, color); r.addColorStop(0.35, color.replace(/[\d.]+\)$/, '0.35)')); r.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = r; g.fillRect(0, 0, 256, 256)
  return new THREE.CanvasTexture(c)
}

/* lens petal on the x axis, inset so neighbours never touch */
function lensPoints(r, inset = 0.84, seg = 14) {
  const h = r * Math.sqrt(3) / 2, pts = []
  for (let i = 0; i <= seg; i++) { const a = THREE.MathUtils.degToRad(120 - 60 * i / seg); pts.push(new THREE.Vector2(r * Math.cos(a) * inset, (r * Math.sin(a) - h) * inset)) }
  for (let i = 1; i < seg; i++) { const a = THREE.MathUtils.degToRad(-60 - 60 * i / seg); pts.push(new THREE.Vector2(r * Math.cos(a) * inset, (r * Math.sin(a) + h) * inset)) }
  return pts
}

export function createHero(canvas, { portrait, reduced }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x000000)
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100)

  // black studio with softbox strips: gives the steel Apple-style gradient reflections
  const pmrem = new THREE.PMREMGenerator(renderer), studio = new THREE.Scene()
  const box = (w, hh, x, y, z, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, hh), new THREE.MeshBasicMaterial({ color: new THREE.Color(...c), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); studio.add(m) }
  box(14, 3, 0, 9, 2, [3, 3, 3])            // overhead strip
  box(2.2, 12, -9, 0, 3, [4, 4, 4.2])       // left vertical strip
  box(1.4, 12, 9, 1, -2, [3, 2.4, 1.7])     // warm right rim
  box(16, 1.8, 0, -1.6, 10, [2.4, 2.4, 2.5])  // front strip: a bright band that slides down the face
  box(6, 1, 4, -6, 5, [1.6, 1.6, 1.6])      // low kicker
  scene.environment = pmrem.fromScene(studio, 0.02).texture
  scene.environmentIntensity = 1

  const key = new THREE.DirectionalLight(0xffffff, 0.6); key.position.set(-3, 4, 6); scene.add(key)
  const rim = new THREE.DirectionalLight(0xffe2c4, 0.9); rim.position.set(4, 2, -3); scene.add(rim)

  /* materials */
  const grain = brushed()
  const steel = new THREE.MeshPhysicalMaterial({ color: 0xbfc2c6, metalness: 1, roughness: 0.28, roughnessMap: grain,
    bumpMap: grain, bumpScale: 1.4, anisotropy: 0.7, clearcoat: 0.25, clearcoatRoughness: 0.15 })
  const mirror = new THREE.MeshPhysicalMaterial({ color: 0xe4e6ea, metalness: 1, roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.05 })

  /* sheet with petals cut out, plus a slug filling each petal */
  const petals = [], h = PR * Math.sqrt(3) / 2
  for (let j = -6; j <= 6; j++) for (let i = -6; i <= 6; i++) {
    const px = (i + (j & 1) / 2) * PR, py = j * h
    for (const deg of [0, 60, 120]) {
      const a = THREE.MathUtils.degToRad(deg), mx = px + Math.cos(a) * PR / 2, my = py + Math.sin(a) * PR / 2
      if (Math.abs(mx) + PR / 2 < SW / 2 - 0.22 && Math.abs(my) + PR / 2 < SH / 2 - 0.26) petals.push({ x: mx, y: my, a })
    }
  }
  // cut top row first, snaking, like the CNC head would
  petals.sort((p, q) => Math.round((q.y - p.y) / (h / 2)) || (Math.round(p.y / (h / 2)) & 1 ? q.x - p.x : p.x - q.x))
  const lens = lensPoints(PR)
  const outline = new THREE.Shape([new THREE.Vector2(-SW / 2, -SH / 2), new THREE.Vector2(SW / 2, -SH / 2), new THREE.Vector2(SW / 2, SH / 2), new THREE.Vector2(-SW / 2, SH / 2)])
  for (const p of petals) {
    const c = Math.cos(p.a), s = Math.sin(p.a)
    p.pts = lens.map((v) => new THREE.Vector2(p.x + v.x * c - v.y * s, p.y + v.x * s + v.y * c))
    outline.holes.push(new THREE.Path(p.pts))
  }
  const ext = { depth: SD, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 3 }
  const plateGeo = new THREE.ExtrudeGeometry(outline, ext); plateGeo.translate(0, 0, -SD / 2)

  const rig = new THREE.Group(); scene.add(rig)       // overall pose
  const sheet = new THREE.Group(); rig.add(sheet)
  sheet.add(new THREE.Mesh(plateGeo, steel))
  const slugs = petals.map((p, i) => {
    const geo = new THREE.ExtrudeGeometry(new THREE.Shape(p.pts), ext); geo.translate(-p.x, -p.y, -SD / 2)
    const m = new THREE.Mesh(geo, steel.clone()); m.material.emissive = new THREE.Color(0xff5a14)
    m.position.set(p.x, p.y, 0); m.userData = { p, t: lerp(CUT0, CUT1, i / petals.length), spin: Math.random() - 0.5 }
    sheet.add(m); return m
  })
  const dt = (CUT1 - CUT0) / petals.length

  /* gate: posts and frame that assemble around the sheet */
  const gate = new THREE.Group(); rig.add(gate)
  const bar = (w, hh, d, x, y) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), mirror); m.position.set(x, y, 0); gate.add(m); return m }
  const F = 0.11, bars = [bar(SW + 2 * F, F, F * 1.4, 0, SH / 2 + F / 2), bar(SW + 2 * F, F, F * 1.4, 0, -SH / 2 - F / 2), bar(F, SH, F * 1.4, -SW / 2 - F / 2, 0), bar(F, SH, F * 1.4, SW / 2 + F / 2, 0)]
  const posts = [-1, 1].map((sx) => { const g = new THREE.Group(); gate.add(g)
    const x = sx * (SW / 2 + 0.55)
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.34, 4.2, 0.34), steel); post.position.set(x, -0.25, 0); g.add(post)
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.07, 0.46), mirror); cap.position.set(x, 1.88, 0); g.add(cap)
    return g })

  /* laser: beam, hot spot, light, sparks */
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 1, 6, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.4, 0.5), toneMapped: false }))
  beam.geometry.translate(0, 0.5, 0); scene.add(beam)
  const spot = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow('rgba(255,170,90,1)'), color: new THREE.Color(3, 2, 1.4), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }))
  spot.scale.setScalar(0.22); scene.add(spot)
  const tipLight = new THREE.PointLight(0xff8a3c, 0, 2.5, 1.6); scene.add(tipLight)
  const NS = 700, sPos = new Float32Array(NS * 3), sCol = new Float32Array(NS * 3), sVel = new Float32Array(NS * 3), sLife = new Float32Array(NS)
  const sparkGeo = new THREE.BufferGeometry()
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3)); sparkGeo.setAttribute('color', new THREE.BufferAttribute(sCol, 3))
  const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ size: 0.022, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, map: glow('rgba(255,255,255,1)'), transparent: true }))
  sparks.frustumCulled = false; scene.add(sparks)
  let sparkHead = 0

  /* warm halo behind the sheet, seen through the cut petals */
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow('rgba(255,196,140,1)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }))
  halo.scale.set(3.6, 4.4, 1); halo.position.z = -1.4; rig.add(halo)

  /* giant METAL CRAFT type behind the sheet; the steel floats in front of it */
  const tc = document.createElement('canvas'); tc.width = 2048; tc.height = 1400
  const titleTex = new THREE.CanvasTexture(tc); titleTex.colorSpace = THREE.SRGBColorSpace; titleTex.anisotropy = 8
  const title = new THREE.Mesh(new THREE.PlaneGeometry(1, tc.height / tc.width), new THREE.MeshBasicMaterial({ map: titleTex, transparent: true, depthWrite: false }))
  title.position.z = -2.2; scene.add(title)
  document.fonts.load('900 100px "Big Shoulders Display"').then(() => {
    const g = tc.getContext('2d'); g.textAlign = 'center'; g.textBaseline = 'middle'
    g.font = '900 700px "Big Shoulders Display"'
    g.fillStyle = '#e6e8eb'; g.fillText('METAL', 1024, 390)
    g.lineWidth = 6; g.strokeStyle = '#8f959c'; g.strokeText('CRAFT', 1024, 1010)
    titleTex.needsUpdate = true
  })

  /* poses over scroll progress: [p, x, y, rotX, rotY, rotZ] */
  // [p, side (moves right in landscape), y, rotX, rotY, rotZ, scale in portrait]
  const POSES = [[0, 0, -0.05, 0.12, -0.5, 0.1, 0.66], [0.12, 0, 0, 0.05, 0.1, 0.03, 0.66], [CUT0, 1, 0, 0, -0.08, 0, 1.02], [CUT1, 1, 0, 0, 0.06, 0, 1.02],
    [0.72, 1, 0, -0.04, 0.5, -0.02, 1.02], [GATE0, 1, -0.1, 0, 0.18, 0, 0.86], [1, 1, -0.15, 0, -0.32, 0, 0.86]]
  function pose(p) {
    let k = 0; while (k < POSES.length - 2 && p > POSES[k + 1][0]) k++
    const a = POSES[k], b = POSES[k + 1], t = smooth(ramp(p, a[0], b[0]))
    return a.map((v, i) => lerp(v, b[i], t))
  }

  /* post */
  const composer = new EffectComposer(renderer)
  composer.addPass(new RenderPass(scene, camera))
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.4, 3); composer.addPass(bloom)
  composer.addPass(new OutputPass())

  function resize() {
    const w = canvas.clientWidth, hh = canvas.clientHeight
    renderer.setSize(w, hh, false); composer.setSize(w, hh)
    camera.aspect = w / hh; camera.position.set(0, 0, w / hh < 0.8 ? 15 : 11.5); camera.updateProjectionMatrix()
    const vh = 2 * Math.tan(THREE.MathUtils.degToRad(15)) * (camera.position.z - title.position.z)
    title.scale.setScalar(Math.min(vh * camera.aspect * 0.94, vh * 0.86 * tc.width / tc.height))
  }
  addEventListener('resize', resize); resize()

  let target = 0, p = 0, visible = true, last = performance.now()
  new IntersectionObserver(([e]) => { visible = e.isIntersecting }).observe(canvas)
  const tip = new THREE.Vector3(), from = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0)

  function tick(now) {
    requestAnimationFrame(tick)
    const dtS = Math.min((now - last) / 1000, 0.05); last = now
    if (!visible) return
    p += (target - p) * (reduced ? 1 : 0.12)
    const time = now / 1000, sway = reduced ? 0 : 1

    const [side, y, rx, ry, rz, ps] = pose(p).slice(1), tall = portrait.matches
    rig.position.set(tall ? 0 : side * 1.35, y + (tall ? 1.45 : 0) + Math.sin(time * 0.8) * 0.03 * sway, 0)
    rig.scale.setScalar(tall ? ps : 1)
    rig.rotation.set(rx, ry + Math.sin(time * 0.5) * 0.025 * sway, rz)
    scene.environmentRotation.y = p * 0.7 + Math.sin(time * 0.3) * 0.08 * sway // light sweeps across the steel as you scroll

    // slugs: glow while cut, then drop out of the sheet
    let active = null
    for (const m of slugs) {
      const { t, spin } = m.userData, cut = ramp(p, t, t + dt), fall = ramp(p, t + dt, t + dt + 0.05)
      m.material.emissiveIntensity = cut > 0 ? 6 * (1 - fall) * Math.min(1, cut * 3) : 0
      m.position.z = fall * 0.5; m.position.y = m.userData.p.y - 3.2 * fall * fall
      m.rotation.x = spin * 5 * fall; m.rotation.y = spin * 3 * fall
      m.visible = fall < 1
      if (cut > 0 && cut < 1) active = [m, cut]
    }

    // laser follows the petal being cut
    const laserOn = !!active
    beam.visible = spot.visible = laserOn
    tipLight.intensity = laserOn ? (portrait.matches ? 2 : 4) + Math.random() * 2 : 0
    if (active) {
      const [m, u] = active, q = m.userData.p, along = (u * 2 - 1) * PR * 0.4
      tip.set(q.x + Math.cos(q.a) * along, q.y + Math.sin(q.a) * along, SD / 2 + 0.002)
      sheet.localToWorld(tip)
      from.set(tip.x - 1.2, tip.y + 6, tip.z + 4)
      beam.position.copy(tip); beam.scale.y = from.distanceTo(tip)
      beam.quaternion.setFromUnitVectors(up, from.clone().sub(tip).normalize())
      spot.position.copy(tip); tipLight.position.copy(tip).z += 0.15
      spot.scale.setScalar(0.12 + Math.random() * 0.05)
      for (let n = 0; n < 14; n++) {
        const i = sparkHead = (sparkHead + 1) % NS
        sPos.set([tip.x, tip.y, tip.z], i * 3)
        sVel.set([(Math.random() - 0.5) * 3, Math.random() * 2.2 - 0.4, Math.random() * 2.2], i * 3)
        sLife[i] = 0.4 + Math.random() * 0.6
      }
    }
    for (let i = 0; i < NS; i++) {
      if (sLife[i] <= 0) { sCol[i * 3] = sCol[i * 3 + 1] = sCol[i * 3 + 2] = 0; continue }
      sLife[i] -= dtS; sVel[i * 3 + 1] -= 9.8 * dtS
      for (let k = 0; k < 3; k++) sPos[i * 3 + k] += sVel[i * 3 + k] * dtS
      const l = Math.max(0, sLife[i]) * 2
      sCol[i * 3] = 4 * l; sCol[i * 3 + 1] = 1.8 * l * l; sCol[i * 3 + 2] = 0.6 * l * l * l
    }
    sparkGeo.attributes.position.needsUpdate = sparkGeo.attributes.color.needsUpdate = true

    const out = ramp(p, 0.05, 0.17)
    title.material.opacity = 1 - out; title.position.y = (portrait.matches ? 1.45 : 0) + out * 1.2; title.visible = out < 1

    // halo: soft in the hero, strongest once the petals are open
    halo.material.opacity = 0.06 + 0.4 * ramp(p, CUT0 + 0.08, 0.68)
    halo.position.x = Math.sin(time * 0.4) * 0.15 * sway

    // gate assembles
    const g = smooth(ramp(p, GATE0, 0.95))
    posts.forEach((post, i) => { post.position.y = (1 - g) * -6; post.position.x = (i ? 1 : -1) * (1 - g) * 1.5; post.visible = g > 0 })
    bars.forEach((b) => { b.scale.setScalar(Math.max(g, 0.001)); b.visible = g > 0 })

    bloom.strength = portrait.matches ? 0.3 : 0.5; bloom.radius = portrait.matches ? 0.15 : 0.4
    composer.render()
  }
  requestAnimationFrame(tick)
  return { progress: (v) => { target = v } }
}
