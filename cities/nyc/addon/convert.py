"""Blender: turn Khronos' CarConcept.glb into the small file the game loads.
blender -b -P convert.py -- CarConcept.glb out.bin preview.png"""
import bpy, json, math, struct, sys
import numpy as np
from mathutils import Matrix, Vector

src, out, preview = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
SC = bpy.context.scene
NARROW = .92
DROP = ('BodyHoodInterior', 'Engine', 'InteriorSteeringEmblem', 'License Plate', 'BodyHoodUnder')   # hidden parts, logos
THIN = {'BodyWindshieldWipers': .1, 'BrakePad': .12, 'Rim': .45,
        'InteriorSeatsFrame': .5, 'InteriorDoorL06': .3, 'InteriorDoorR06': .3}
# name: linear colour, roughness, metalness, extra
MATS = {
    'Paint 1 Carmine': dict(c=[.8, .8, .8], r=.16, m=.35, paint=1), 'Paint 2 Carmine': dict(c=[.022, .022, .024], r=.22, m=.3),
    'Material_2': dict(c=[.012, .012, .013], r=.62, m=0), 'Mechanical': dict(c=[.03, .03, .03], r=.7, m=.3),
    'Interior 1': dict(c=[.018, .018, .02], r=.55, m=0), 'Interior 2': dict(c=[.03, .03, .032], r=.6, m=0),
    'Interior 3 Carmine': dict(c=[.16, .062, .028], r=.5, m=0), 'Panel Sides': dict(c=[.02, .02, .022], r=.5, m=0),
    'Floormat': dict(c=[.012, .012, .012], r=.9, m=0), 'Hardware': dict(c=[.42, .42, .43], r=.32, m=.9),
    'Dashboard': dict(c=[.01, .01, .01], r=.3, m=0, e=[.05, .28, .42]), 'Mirror': dict(c=[.75, .78, .8], r=.05, m=1),
    'Glass': dict(c=[.02, .025, .028], r=.04, m=0, a=.26), 'Headlight': dict(c=[.8, .82, .85], r=.15, m=0, e=[2.2, 2.3, 2.5]),
    'Brakelight': dict(c=[.35, .008, .006], r=.2, m=0, brake=1), 'Signallight': dict(c=[.5, .16, .01], r=.25, m=0),
    'Disc': dict(c=[.35, .35, .36], r=.35, m=.9), 'Brake': dict(c=[.55, .02, .015], r=.35, m=.1),
    'Rim1': dict(c=[.015, .015, .016], r=.3, m=.5), 'Rim2': dict(c=[.62, .63, .65], r=.2, m=.95),
    'Tireside': dict(c=[.014, .014, .014], r=.85, m=0), 'Tiretread': dict(c=[.011, .011, .011], r=.92, m=0)}

parts = {'body': [], 'glass': []}
wheels = {k: [] for k in ('FL', 'FR', 'RL', 'RR')}
pads = {k: [] for k in wheels}
dg = bpy.context.evaluated_depsgraph_get()
meshes = [o for o in SC.objects if o.type == 'MESH']
placed = {o.name: o.matrix_world.copy() for o in SC.objects}
for o in meshes:                                           # detach everything first: parts are parented to each other
    o.data = o.data.copy(); o.parent = None; o.matrix_world = placed[o.name]
bpy.context.view_layer.update()
for o in [o for o in meshes if o.name.startswith(DROP)]:    # really gone, or they would shade the parts we keep
    meshes.remove(o); bpy.data.objects.remove(o)
for o in meshes:
    ratio = next((v for k, v in THIN.items() if k in o.name), None)
    if ratio:
        m = o.modifiers.new('thin', 'DECIMATE'); m.ratio = ratio
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    c = sum((v.co for v in o.data.vertices), Vector()) / len(o.data.vertices)
    if o.name.startswith(('Wheel', 'Mesh_')):
        key = ('F' if c.y < 0 else 'R') + ('L' if c.x > 0 else 'R')
        (pads if 'Pad' in o.name else wheels)[key].append(o)
    else:
        parts['glass' if o.data.materials[0].name == 'Glass' else 'body'].append(o)


def cloud(objs):
    return np.concatenate([np.array([v.co for v in o.data.vertices]) for o in objs])


hubs = {}
for k, objs in wheels.items():
    tyre = cloud([o for o in objs if o.name.startswith('Mesh_')])
    mid = (tyre.max(0) + tyre.min(0)) / 2
    for _ in range(2):                                     # stand it upright and straight: thinnest direction becomes x
        w, v = np.linalg.eigh(np.cov((tyre - tyre.mean(0)).T))
        axis = Vector(v[:, 0]) * (1 if v[0, 0] > 0 else -1)
        break
    turn = axis.rotation_difference(Vector((1, 0, 0))).to_matrix().to_4x4()
    mid = Vector(tyre.mean(0))
    for o in objs + pads[k]:
        o.data.transform(Matrix.Translation(mid) @ turn @ Matrix.Translation(-mid))
    tyre = cloud([o for o in objs if o.name.startswith('Mesh_')])
    lo, hi = tyre.min(0), tyre.max(0)
    hubs[k] = dict(mid=Vector((lo + hi) / 2), radius=float((hi[2] - lo[2]) / 2))
    parts['body'] += pads[k]
    print('HUB', k, [round(x, 3) for x in hubs[k]['mid']], round(hubs[k]['radius'], 3), 'width', round(hi[0] - lo[0], 3))

floor = min(h['mid'].z - h['radius'] for h in hubs.values())
everything = cloud(parts['body'])
centre = (everything[:, 1].max() + everything[:, 1].min()) / 2
fix = Matrix.Diagonal((NARROW, 1, 1, 1)) @ Matrix.Translation((0, -centre, -floor))


def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    o.data.transform(fix)
    return o


body, glass = join(parts['body'], 'body'), join(parts['glass'], 'glass')
rolling = {k: join(v, 'wheel' + k) for k, v in wheels.items()}
for k, h in hubs.items():
    h['mid'] = fix @ h['mid']

SC.render.engine = 'CYCLES'; SC.cycles.device = 'CPU'; SC.cycles.samples = 48; SC.cycles.use_denoising = False
SC.world = bpy.data.worlds.new('w'); SC.world.light_settings.distance = .7
glass.hide_render = True
for o in [body, *rolling.values()]:
    a = o.data.color_attributes.new('AO', 'BYTE_COLOR', 'CORNER')
    o.data.color_attributes.active_color = a
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
glass.hide_render = False

chunks, blob, tris = [], b'', 0
for o, node in [(body, 'body'), (glass, 'body')] + [(rolling[k], k) for k in rolling]:
    me = o.data
    me.calc_normals_split(); me.calc_loop_triangles()
    n = len(me.loops)
    co = np.empty(len(me.vertices) * 3, 'f4'); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    vi = np.empty(n, 'i4'); me.loops.foreach_get('vertex_index', vi)
    no = np.empty(n * 3, 'f4'); me.loops.foreach_get('normal', no); no = no.reshape(-1, 3)
    ao = np.ones(n, 'f4')
    if 'AO' in me.color_attributes:
        c = np.empty(n * 4, 'f4'); me.color_attributes['AO'].data.foreach_get('color', c); ao = c.reshape(-1, 4)[:, 0]
    pos = co[vi]
    if node != 'body':
        pos = pos - np.array(hubs[node]['mid'], 'f4')
    pos = np.stack([-pos[:, 0], pos[:, 2], pos[:, 1]], 1); no = np.stack([-no[:, 0], no[:, 2], no[:, 1]], 1)
    lt = np.empty(len(me.loop_triangles) * 3, 'i4'); me.loop_triangles.foreach_get('loops', lt)
    mi = np.empty(len(me.loop_triangles), 'i4'); me.loop_triangles.foreach_get('material_index', mi)
    lt = lt.reshape(-1, 3)
    names = [m.name for m in me.materials]
    for name in dict.fromkeys(names):
        use = lt[np.isin(mi, [i for i, x in enumerate(names) if x == name])].ravel()
        if not len(use):
            continue
        rows = np.concatenate([np.round(pos[use] * 5000), np.round(no[use] * 127), np.round(ao[use, None] * 255)], 1).astype('i4')
        uniq, idx = np.unique(rows, axis=0, return_inverse=True)
        idx = idx.ravel()
        p = (uniq[:, :3] / 5000).astype('<f4').tobytes()
        q = np.concatenate([uniq[:, 3:6], np.zeros((len(uniq), 1), 'i4')], 1).astype('i1').tobytes()
        a = np.repeat(uniq[:, 6:7], 4, 1).astype('u1'); a[:, 3] = 255
        x = idx.astype('<u4').tobytes()
        chunks.append(dict(node=node, mat=name, verts=len(uniq), corners=len(idx), at=len(blob)))
        blob += p + q + a.tobytes() + x
        tris += len(idx) // 3
b = cloud([body])
head = dict(name='concept', chunks=chunks, mats={k: v for k, v in MATS.items() if any(c['mat'] == k for c in chunks)},
            hubs={k: dict(at=[-h['mid'].x, h['mid'].z, h['mid'].y], radius=h['radius']) for k, h in hubs.items()},
            size=[float(x) for x in (b.max(0) - b.min(0))])
missing = {c['mat'] for c in chunks} - set(MATS)
assert not missing, missing
h = json.dumps(head).encode(); h += b' ' * (-(len(h) + 4) % 4)
open(out, 'wb').write(struct.pack('<I', len(h)) + h + blob)
print('DONE', tris, 'triangles', len(blob) // 1000, 'kB', len(chunks), 'chunks', head['size'], head['hubs'])

cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); SC.collection.objects.link(cam); SC.camera = cam
cam.location = (4.2, -5, 2); cam.rotation_euler = (Vector((0, 0, .5)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
SC.world.use_nodes = True; SC.world.node_tree.nodes['Background'].inputs[0].default_value = (.7, .8, 1, 1)
sun = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); sun.data.energy = 3; sun.rotation_euler = (.7, .3, 0); SC.collection.objects.link(sun)
SC.cycles.samples = 24; SC.render.resolution_x, SC.render.resolution_y = 640, 380
for i, at in enumerate([(4.2, -5, 2), (-3.6, 5.2, 2.2)]):
    cam.location = at; cam.rotation_euler = (Vector((0, 0, .5)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    SC.render.filepath = preview.replace('.png', f'{i}.png'); bpy.ops.render.render(write_still=True)
