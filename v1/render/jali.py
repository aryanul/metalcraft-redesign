"""Photo-real film of the jali sheet for the scroll story.

Usage:
  blender -b -P render/jali.py -- --out render/out/film --list 0,60,130,230,300 --res 960 --samples 48   # test frames
  blender -b -P render/jali.py -- --out render/out/film                                                  # full film 0..319
  blender -b -P render/jali.py -- --out render/out/fin --still --finish gold --list 200                   # finish still
Frames are simulated in order every run (sparks / falling pieces need history); only the listed ones render.
"""
import bpy, math, random, sys, os, argparse
from mathutils import Vector, Matrix, Euler

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument('--out', required=True)
ap.add_argument('--list', default='')
ap.add_argument('--res', type=int, default=1920)
ap.add_argument('--samples', type=int, default=128)
ap.add_argument('--finish', default='hairline')
ap.add_argument('--still', action='store_true')
a = ap.parse_args(argv)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LAST = 319
render_frames = [int(x) for x in a.list.split(',')] if a.list else list(range(LAST + 1))
random.seed(7)

# ---------------- scene ----------------
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
cp = bpy.context.preferences.addons['cycles'].preferences
cp.compute_device_type = 'METAL'; cp.get_devices()
for d in cp.devices: d.use = True
sc.cycles.device = 'GPU'
sc.cycles.samples = a.samples
sc.cycles.use_denoising = True
sc.cycles.use_adaptive_sampling = True; sc.cycles.adaptive_threshold = 0.02
sc.render.use_persistent_data = True
sc.cycles.max_bounces = 8; sc.cycles.glossy_bounces = 6; sc.cycles.transmission_bounces = 2
sc.render.resolution_x, sc.render.resolution_y = a.res, a.res * 9 // 16
sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.quality = 92
sc.view_settings.view_transform = 'AgX'
try: sc.view_settings.look = 'AgX - Medium High Contrast'
except TypeError: pass
sc.render.fps = 30
sc.view_settings.exposure = 0.3

# world: black to camera, dim studio HDRI only in reflections
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
wn, wl = w.node_tree.nodes, w.node_tree.links
for n in list(wn): wn.remove(n)
env = wn.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(os.path.join(ROOT, 'render/hdr/studio_kontrast_04.hdr'))
bg = wn.new('ShaderNodeBackground'); bg.inputs['Strength'].default_value = 0.4
black = wn.new('ShaderNodeBackground'); black.inputs['Color'].default_value = (0, 0, 0, 1)
lp = wn.new('ShaderNodeLightPath'); mix = wn.new('ShaderNodeMixShader'); out = wn.new('ShaderNodeOutputWorld')
wl.new(env.outputs['Color'], bg.inputs['Color'])
wl.new(lp.outputs['Is Camera Ray'], mix.inputs['Fac'])
wl.new(bg.outputs[0], mix.inputs[1]); wl.new(black.outputs[0], mix.inputs[2]); wl.new(mix.outputs[0], out.inputs[0])

# ---------------- materials ----------------
def principled(name, color, metal=1.0, rough=0.1, coat=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    b.inputs['Coat Weight'].default_value = coat
    return m, b

def brushed(m, b, lo, hi, bump=0.04):
    """hairline: noise stretched across the sheet drives roughness and a faint bump."""
    nt = m.node_tree; N, L = nt.nodes, nt.links
    tc = N.new('ShaderNodeTexCoord'); mp = N.new('ShaderNodeMapping'); nz = N.new('ShaderNodeTexNoise'); cr = N.new('ShaderNodeValToRGB'); bp = N.new('ShaderNodeBump')
    mp.inputs['Scale'].default_value = (1.5, 320, 1)
    nz.inputs['Scale'].default_value = 3; nz.inputs['Detail'].default_value = 6
    cr.color_ramp.elements[0].color = (lo, lo, lo, 1); cr.color_ramp.elements[1].color = (hi, hi, hi, 1)
    bp.inputs['Strength'].default_value = bump; bp.inputs['Distance'].default_value = 0.002
    L.new(tc.outputs['Object'], mp.inputs['Vector']); L.new(mp.outputs['Vector'], nz.inputs['Vector'])
    L.new(nz.outputs['Fac'], cr.inputs['Fac']); L.new(cr.outputs['Color'], b.inputs['Roughness'])
    L.new(nz.outputs['Fac'], bp.inputs['Height']); L.new(bp.outputs['Normal'], b.inputs['Normal'])
    return m

FINISHES = {  # their D'Ziner sheet range
    'hairline': ((0.80, 0.81, 0.82), True, 0.1, 0.24),
    'mirror': ((0.86, 0.87, 0.88), False, 0.03, 0.03),
    'gold': ((0.86, 0.62, 0.30), True, 0.14, 0.28),
    'bronze': ((0.50, 0.30, 0.16), True, 0.16, 0.32),
    'titanium': ((0.74, 0.66, 0.50), False, 0.05, 0.05),
    'black': ((0.035, 0.036, 0.04), False, 0.08, 0.08),
}
col, hair, lo, hi = FINISHES[a.finish]
sheet_mat, sb = principled('sheet', col, rough=lo, coat=0.15)
if hair: brushed(sheet_mat, sb, lo, hi)
mirror_mat, _ = principled('mirror', (0.86, 0.87, 0.88), rough=0.04, coat=0.3)
granite, gb = principled('granite', (0.018, 0.018, 0.02), metal=0, rough=0.28, coat=0.2)
brushed(granite, gb, 0.2, 0.45, bump=0.15)
floor_mat, fb = principled('floor', (0.0, 0.0, 0.0), metal=0, rough=0.18)
fb.inputs['Specular IOR Level'].default_value = 0.6
_N, _L = floor_mat.node_tree.nodes, floor_mat.node_tree.links
_tc = _N.new('ShaderNodeTexCoord'); _mp = _N.new('ShaderNodeMapping'); _gr = _N.new('ShaderNodeTexGradient'); _gr.gradient_type = 'SPHERICAL'
_mp.inputs['Scale'].default_value = (0.3, 0.42, 1)
_em = _N.new('ShaderNodeEmission'); _em.inputs['Color'].default_value = (0, 0, 0, 1)
_mx = _N.new('ShaderNodeMixShader'); _cr = _N.new('ShaderNodeValToRGB'); _cr.color_ramp.elements[0].position = 0.0; _cr.color_ramp.elements[1].position = 0.9
_L.new(_tc.outputs['Object'], _mp.inputs['Vector']); _L.new(_mp.outputs['Vector'], _gr.inputs['Vector']); _L.new(_gr.outputs['Fac'], _cr.inputs['Fac'])
_L.new(_cr.outputs['Color'], _mx.inputs['Fac']); _L.new(_em.outputs[0], _mx.inputs[1]); _L.new(fb.outputs[0], _mx.inputs[2])
_L.new(_mx.outputs[0], _N['Material Output'].inputs[0])

def emissive(name, color, strength):
    m = bpy.data.materials.new(name); m.use_nodes = True
    N = m.node_tree.nodes; N.remove(N['Principled BSDF'])
    e = N.new('ShaderNodeEmission'); e.inputs['Color'].default_value = (*color, 1); e.inputs['Strength'].default_value = strength
    m.node_tree.links.new(e.outputs[0], N['Material Output'].inputs[0])
    return m, e
laser_mat, _ = emissive('laser', (1.0, 0.22, 0.02), 14)
beam_mat, _ = emissive('beam', (1.0, 0.2, 0.02), 5)
spark_mat, _ = emissive('spark', (1.0, 0.45, 0.12), 25)
hot_mats = [emissive(f'hot{i}', (1.0, 0.2, 0.02), 9 * (1 - i / 4))[0] for i in range(4)]

def link(ob): sc.collection.objects.link(ob); return ob

# ---------------- jali geometry ----------------
SW, SH, SD, PR = 2.4, 3.2, 0.05, 0.42
MX, MY = SW / 2 - 0.18, SH / 2 - 0.18
lattice = {}
for j in range(-8, 9):
    for i in range(-6, 7):
        p = Vector((i * PR + (j & 1) * PR / 2 - PR / 4, j * PR * math.sqrt(3) / 2))
        if abs(p.x) <= MX and abs(p.y) <= MY: lattice[(i, j)] = p

def petal(A, B, seg=20):
    M = (A + B) / 2; d = B - A; L = d.length; ang = math.atan2(d.y, d.x); c, s = math.cos(ang), math.sin(ang)
    loc = [Vector((L * (k / seg - 0.5), 0.17 * L * math.sin(math.pi * k / seg))) * 0.82 for k in range(seg + 1)]
    loc += [Vector((L * (k / seg - 0.5), -0.17 * L * math.sin(math.pi * k / seg))) * 0.82 for k in range(seg - 1, 0, -1)]
    pts = [Vector((M.x + p.x * c - p.y * s, M.y + p.x * s + p.y * c)) for p in loc]
    return {'M': M, 'pts': pts}

petals = []
for (i, j), A in lattice.items():
    odd = j & 1
    for di, dj in ((1, 0), (1 if odd else 0, 1), (0 if odd else -1, 1)):
        B = lattice.get((i + di, j + dj))
        if B: petals.append(petal(A, B))
row = lambda p: round(-p['M'].y / (PR * 0.433))
petals.sort(key=lambda p: (row(p), p['M'].x if row(p) % 2 == 0 else -p['M'].x))
for p in petals:
    cum = [0.0]
    for k in range(1, len(p['pts']) + 1): cum.append(cum[-1] + (p['pts'][k % len(p['pts'])] - p['pts'][k - 1]).length)
    p['cum'] = cum
print('petals', len(petals))

def point_on(p, f):
    d = f * p['cum'][-1]; k = 1
    while k < len(p['cum']) - 1 and p['cum'][k] < d: k += 1
    a_, b_ = p['pts'][k - 1], p['pts'][k % len(p['pts'])]
    t = (d - p['cum'][k - 1]) / ((p['cum'][k] - p['cum'][k - 1]) or 1)
    return a_.lerp(b_, t)

def curve_mesh(loops, depth, name):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'; cu.extrude = depth / 2
    for loop in loops:
        sp = cu.splines.new('POLY'); sp.points.add(len(loop) - 1)
        for k, v in enumerate(loop): sp.points[k].co = (v.x, v.y, 0, 1)
        sp.use_cyclic_u = True
    ob = link(bpy.data.objects.new(name, cu))
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(ob); bpy.data.curves.remove(cu)
    for poly in me.polygons: poly.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(35))
    return me

OUTLINE = [Vector((-SW / 2, -SH / 2)), Vector((SW / 2, -SH / 2)), Vector((SW / 2, SH / 2)), Vector((-SW / 2, SH / 2))]
rig = link(bpy.data.objects.new('rig', None))
sheet = link(bpy.data.objects.new('sheet', curve_mesh([OUTLINE], SD, 's')))
sheet.parent = rig; sheet.rotation_euler = (math.pi / 2, 0, 0)  # stands up, front (+z local) faces the camera (-y)
bev = sheet.modifiers.new('bevel', 'BEVEL'); bev.width = 0.006; bev.segments = 3; bev.limit_method = 'ANGLE'; bev.harden_normals = True
sheet.data.materials.append(sheet_mat)
built_n = 0
def set_sheet(n):
    global built_n
    if n == built_n: return
    old = sheet.data
    sheet.data = curve_mesh([OUTLINE] + [p['pts'] for p in petals[:n]], SD, 's')
    sheet.data.materials.append(sheet_mat)
    bpy.data.meshes.remove(old); built_n = n

def poly_curve(name, mat, depth):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = depth; cu.bevel_resolution = 2
    ob = link(bpy.data.objects.new(name, cu)); ob.parent = sheet; cu.materials.append(mat); return ob
def set_poly(ob, pts, cyclic=False):
    cu = ob.data; cu.splines.clear()
    if len(pts) < 2: ob.hide_render = True; return
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for k, v in enumerate(pts): sp.points[k].co = (v.x, v.y, SD / 2 + 0.003, 1)
    sp.use_cyclic_u = cyclic; ob.hide_render = False

FZ = SD / 2 + 0.003
trace = poly_curve('trace', laser_mat, 0.004)
hots = [poly_curve(f'hot{i}', hot_mats[i], 0.0035) for i in range(4)]
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.012); head = bpy.context.object; head.parent = sheet; head.data.materials.append(laser_mat)
bpy.ops.mesh.primitive_cylinder_add(radius=0.0025, depth=8, vertices=12); beam = bpy.context.object; beam.data.materials.append(beam_mat)
beam.data.transform(Matrix.Translation((0, 0, 4))); beam.parent = sheet
beam.rotation_euler = (-0.55, 0, 0)  # leans up and toward the camera
head_light = link(bpy.data.objects.new('hl', bpy.data.lights.new('hl', 'POINT'))); head_light.parent = sheet
head_light.data.color = (1, 0.4, 0.1); head_light.data.shadow_soft_size = 0.02

# ---------------- gate (assembles around the sheet near the end) ----------------
def rbox(name, size, loc, mat):
    bpy.ops.mesh.primitive_cube_add(size=1); ob = bpy.context.object; ob.name = name
    ob.data.transform(Matrix.Diagonal((*size, 1))); ob.location = loc; ob.parent = rig
    m = ob.modifiers.new('b', 'BEVEL'); m.width = min(size) * 0.15; m.segments = 4
    for poly in ob.data.polygons: poly.use_smooth = True
    ob.data.materials.append(mat); return ob
T, FW, FH = 0.1, SW + 0.2, SH + 0.2
gate = [rbox('top', (FW, T * 1.3, T), (0, 0, FH / 2 - T / 2), mirror_mat), rbox('bot', (FW, T * 1.3, T), (0, 0, -FH / 2 + T / 2), mirror_mat),
        rbox('l', (T, T * 1.3, FH), (-FW / 2 + T / 2, 0, 0), mirror_mat), rbox('r', (T, T * 1.3, FH), (FW / 2 - T / 2, 0, 0), mirror_mat)]
pillars = [rbox('pl', (0.42, 0.42, FH + 0.7), (-FW / 2 - 0.36, 0, 0.35), granite), rbox('pr', (0.42, 0.42, FH + 0.7), (FW / 2 + 0.36, 0, 0.35), granite),
           rbox('cl', (0.54, 0.54, 0.08), (-FW / 2 - 0.36, 0, FH / 2 + 0.74), mirror_mat), rbox('cr', (0.54, 0.54, 0.08), (FW / 2 + 0.36, 0, FH / 2 + 0.74), mirror_mat)]
gate_home = {o.name: o.location.copy() for o in gate + pillars}

# ---------------- floor, lights, camera ----------------
bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, -2.45)); floor = bpy.context.object; floor.data.materials.append(floor_mat)
def area(name, size, loc, energy, color=(1, 1, 1)):
    L = bpy.data.lights.new(name, 'AREA'); L.shape = 'RECTANGLE'; L.size, L.size_y = size; L.energy = energy; L.color = color
    ob = link(bpy.data.objects.new(name, L)); ob.location = loc
    ob.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); return ob
key = area('key', (7, 1.6), (-3.5, -5, 4.5), 900)
rim_l = area('rimL', (0.35, 7), (-4.5, 3, 0.6), 1600)
rim_r = area('rimR', (0.3, 7), (4.5, 2.5, 0.4), 1100, (1, 0.97, 0.94))
top = area('top', (6, 0.35), (0, -0.5, 5.5), 600)
fill = area('fill', (4, 4), (6, -7, 0.5), 120)
front = area('front', (7, 2.6), (-1.5, -15, 3.2), 2600)
side = area('side', (0.9, 7), (-8, -2.5, 1.2), 700)  # caught by the face while the sheet turns in: the hero highlight sweep  # big softbox behind camera: the bright-to-dark sweep across the face
# warm backlight panel: a soft halo around the sheet and light through the jali
halo_mat, _he = emissive('halo', (1.0, 0.78, 0.55), 1.0)
_N, _L = halo_mat.node_tree.nodes, halo_mat.node_tree.links
_tc = _N.new('ShaderNodeTexCoord'); _gr = _N.new('ShaderNodeTexGradient'); _gr.gradient_type = 'SPHERICAL'
_mp = _N.new('ShaderNodeMapping'); _mp.inputs['Scale'].default_value = (0.5, 0.5, 1)
_cr = _N.new('ShaderNodeValToRGB'); _cr.color_ramp.interpolation = 'EASE'; _cr.color_ramp.elements[0].position = 0.25; _cr.color_ramp.elements[1].color = (0.6, 0.6, 0.6, 1)
_L.new(_tc.outputs['Object'], _mp.inputs['Vector']); _L.new(_mp.outputs['Vector'], _gr.inputs['Vector']); _L.new(_gr.outputs['Fac'], _cr.inputs['Fac']); _L.new(_cr.outputs['Color'], _he.inputs['Strength'])
bpy.ops.mesh.primitive_plane_add(size=9, location=(0, 3.2, 0.1), rotation=(math.pi / 2, 0, 0)); halo = bpy.context.object; halo.data.materials.append(halo_mat)
halo.visible_glossy = False; halo.visible_diffuse = False

cam = link(bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))); sc.camera = cam
cam.data.lens = 65; cam.data.dof.use_dof = True; cam.data.dof.aperture_fstop = 4.0

# ---------------- choreography ----------------
def ss(x): x = min(1, max(0, x)); return x * x * (3 - 2 * x)
KEYS = [  # frame: yaw, pitch, roll (deg), camera distance, lens shift x
    (0, (-40, 16, 4), 14.0, 0.0), (48, (-16, 6, 0), 13.0, -0.13), (200, (-9, 4, 0), 12.6, -0.13),
    (246, (32, 10, 0), 10.8, -0.1), (270, (-6, 3, 0), 15.8, -0.12), (LAST, (-14, 3, 0), 16.2, -0.12)]
def pose(f):
    for (f0, r0, d0, s0), (f1, r1, d1, s1) in zip(KEYS, KEYS[1:]):
        if f <= f1:
            t = ss((f - f0) / (f1 - f0))
            return [x + (y - x) * t for x, y in zip(r0, r1)], d0 + (d1 - d0) * t, s0 + (s1 - s0) * t
    return list(KEYS[-1][1]), KEYS[-1][2], KEYS[-1][3]
CUT0, CUT1, GATE0, GATE1 = 52, 200, 262, 316

sparks, slugs, prev_n = [], [], 0
spark_ob = link(bpy.data.objects.new('sparks', bpy.data.meshes.new('sparks'))); spark_ob.data.materials.append(spark_mat)

def build_sparks():
    verts, faces = [], []
    for s in sparks:
        p0, v = s['p'], s['v']; p1 = p0 - v * 0.03
        d = (p1 - p0).normalized() if (p1 - p0).length > 1e-6 else Vector((0, 0, 1))
        u = d.orthogonal().normalized() * 0.0035; w_ = d.cross(u).normalized() * 0.0035
        b = len(verts)
        for q in (p0, p1):
            for k in range(4): ang = k * math.pi / 2; verts.append(q + u * math.cos(ang) + w_ * math.sin(ang))
        faces += [(b + k, b + (k + 1) % 4, b + 4 + (k + 1) % 4, b + 4 + k) for k in range(4)]
    me = spark_ob.data; me.clear_geometry(); me.from_pydata(verts, [], faces)

def spawn_slug(p):
    loop = [q - p['M'] for q in p['pts']]
    ob = link(bpy.data.objects.new('slug', curve_mesh([loop], SD, 'slug'))); ob.data.materials.append(sheet_mat)
    bpy.context.view_layer.update()
    ob.matrix_world = sheet.matrix_world @ Matrix.Translation((p['M'].x, p['M'].y, 0))
    slugs.append({'ob': ob, 'v': Vector((random.uniform(-0.3, 0.3), random.uniform(0.6, 1.2), random.uniform(-0.2, 0.3))),
                  'w': Vector((random.uniform(-5, 5), random.uniform(-5, 5), random.uniform(-3, 3))), 'life': 34})

os.makedirs(a.out, exist_ok=True)
dt = 1 / 30
for f in range(LAST + 1):
    if a.still and f not in render_frames: continue
    (yaw, pitch, roll), dist, shift = pose(f)
    t = f / 30
    rig.rotation_euler = Euler((math.radians(pitch), math.radians(roll), math.radians(yaw)), 'XYZ')
    rig.location = (0, 0, 0.05 * math.sin(t * 1.4))
    cam.location = (0, -dist, 0.25); cam.rotation_euler = (math.radians(90), 0, 0)
    cam.data.shift_x = shift; cam.data.dof.focus_distance = dist
    # slow light sweep: the key and rims drift so highlights travel across the steel
    sw = math.sin(t * 0.7)
    key.location = (-3.5 + 2.2 * sw, -5, 4.5); key.rotation_euler = (Vector((0, 0, 0)) - key.location).to_track_quat('-Z', 'Y').to_euler()
    rim_l.location.z = 0.6 + 0.8 * sw

    cut = 0 if a.still else min(1, max(0, (f - CUT0) / (CUT1 - CUT0)))
    if a.still: cut = 1
    total = len(petals); n = min(total, int(cut * total)); fr = cut * total - n
    set_sheet(n)
    on = 0 < cut < 1 and n < total and not a.still
    if on:
        p = petals[n]; steps = max(2, int(fr * 40))
        set_poly(trace, [point_on(p, fr * k / steps) for k in range(steps + 1)])
        h = point_on(p, fr); head.location = (h.x, h.y, FZ); beam.location = head.location; head_light.location = (h.x, h.y, FZ + 0.03)
    else: set_poly(trace, [])
    head.hide_render = beam.hide_render = not on
    head_light.data.energy = (15 + random.random() * 10) if on else 0
    for i, ob in enumerate(hots):
        k = n - 1 - i
        if on and k >= 0: set_poly(ob, petals[k]['pts'], cyclic=True)
        else: set_poly(ob, [])
    bpy.context.view_layer.update()
    if not a.still:
        for i in range(prev_n, n)[-3:]: spawn_slug(petals[i])
        prev_n = n
        if on:
            hw = head.matrix_world.translation.copy()
            for _ in range(10):
                sparks.append({'p': hw.copy(), 'v': Vector((random.uniform(-1.4, 1.4), random.uniform(-2.2, -0.6), random.uniform(-0.2, 1.6))), 'life': random.randint(6, 16)})
        for s in sparks: s['v'].z -= 7 * dt; s['p'] += s['v'] * dt; s['life'] -= 1
        sparks[:] = [s for s in sparks if s['life'] > 0]
        build_sparks()
        for s in slugs:
            s['v'].z -= 9 * dt; ob = s['ob']; ob.location += s['v'] * dt
            ob.rotation_euler.x += s['w'].x * dt; ob.rotation_euler.y += s['w'].y * dt; ob.rotation_euler.z += s['w'].z * dt; s['life'] -= 1
        for s in [s for s in slugs if s['life'] <= 0]: me = s['ob'].data; bpy.data.objects.remove(s['ob']); bpy.data.meshes.remove(me)
        slugs[:] = [s for s in slugs if s['life'] > 0]
    # gate: bars slide in from outside, pillars rise from the floor
    g = 0 if a.still else ss((f - GATE0) / (GATE1 - GATE0))
    for i, o in enumerate(gate):
        k = ss(g * 1.6 - i * 0.15); home = gate_home[o.name]
        o.location = home * (1 + 1.5 * (1 - k)); o.hide_render = k <= 0.001
    for i, o in enumerate(pillars):
        k = ss(g * 1.4 - 0.2 - (i % 2) * 0.1); home = gate_home[o.name]
        o.location = (home.x, home.y, home.z - 6 * (1 - k)); o.hide_render = k <= 0.001

    if f in render_frames:
        sc.frame_set(f)
        sc.render.filepath = os.path.join(a.out, f'{a.finish}.jpg' if a.still else f'f{f:04d}.jpg')
        import time; t0 = time.time()
        bpy.ops.render.render(write_still=True)
        print('rendered', f, round(time.time() - t0, 1), 's', flush=True)
