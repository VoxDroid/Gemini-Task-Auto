"""Headless Blender 5.1 asset generator for Gemini-Task-Auto.

Models and renders bespoke 3D hardware-switchboard icons using Cycles CPU
with transparent RGBA backgrounds, physically based Principled BSDF materials,
and studio 3-point softbox lighting.
"""

from __future__ import annotations

import math
import os
import sys

import bpy
import bmesh
from mathutils import Euler, Matrix, Vector


SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_DIR = os.path.join(ROOT_DIR, "assets", "icons")
BLEND_DIR = os.path.join(ROOT_DIR, "assets", "blender")


def reset_scene() -> bpy.types.Scene:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 2
    scene.cycles.transparent_max_bounces = 4

    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.render.image_settings.compression = 90
    scene.cycles.pixel_filter_type = "BLACKMAN_HARRIS"
    scene.cycles.filter_width = 1.4

    try:
        scene.view_settings.view_transform = "AgX"
    except Exception:
        scene.view_settings.view_transform = "Standard"
    scene.view_settings.exposure = 0.25

    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg is not None:
        bg.inputs["Color"].default_value = (0.04, 0.045, 0.055, 1.0)
        bg.inputs["Strength"].default_value = 0.35

    return scene


def make_material(
    name: str,
    base_color: tuple[float, float, float, float],
    metallic: float = 0.0,
    roughness: float = 0.35,
    coat_weight: float = 0.0,
    coat_roughness: float = 0.1,
    emission_color: tuple[float, float, float, float] | None = None,
    emission_strength: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    if mat.node_tree is None:
        mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = mat.node_tree.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Coat Weight"].default_value = coat_weight
    bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    if emission_color is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = emission_color
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def build_materials() -> dict[str, bpy.types.Material]:
    return {
        "graphite": make_material(
            "AnodizedGraphite",
            (0.048, 0.055, 0.068, 1.0),
            metallic=0.72,
            roughness=0.33,
            coat_weight=0.22,
        ),
        "dark_slate": make_material(
            "DarkSlate",
            (0.085, 0.095, 0.112, 1.0),
            metallic=0.45,
            roughness=0.42,
        ),
        "brass": make_material(
            "BrushedBrass",
            (0.78, 0.56, 0.24, 1.0),
            metallic=0.92,
            roughness=0.24,
            coat_weight=0.1,
        ),
        "copper": make_material(
            "MachinedCopper",
            (0.76, 0.36, 0.20, 1.0),
            metallic=0.90,
            roughness=0.26,
        ),
        "steel": make_material(
            "MachinedSteel",
            (0.62, 0.66, 0.72, 1.0),
            metallic=0.88,
            roughness=0.26,
        ),
        "ivory": make_material(
            "CeramicIvory",
            (0.88, 0.87, 0.84, 1.0),
            metallic=0.0,
            roughness=0.38,
            coat_weight=0.18,
        ),
        "emerald": make_material(
            "EmeraldJewel",
            (0.04, 0.68, 0.34, 1.0),
            metallic=0.0,
            roughness=0.14,
            coat_weight=0.75,
            emission_color=(0.06, 0.85, 0.40, 1.0),
            emission_strength=1.15,
        ),
        "amber": make_material(
            "AmberJewel",
            (0.90, 0.48, 0.08, 1.0),
            metallic=0.0,
            roughness=0.16,
            coat_weight=0.7,
            emission_color=(0.98, 0.56, 0.10, 1.0),
            emission_strength=2.1,
        ),
        "unlit": make_material(
            "SlateUnlit",
            (0.13, 0.15, 0.18, 1.0),
            metallic=0.2,
            roughness=0.48,
        ),
    }


def setup_studio_lights_and_camera(scene: bpy.types.Scene) -> bpy.types.Object:
    rig = bpy.data.collections.new("StudioRig")
    scene.collection.children.link(rig)

    def add_area_light(
        name: str,
        location: tuple[float, float, float],
        target: tuple[float, float, float],
        energy: float,
        size: float,
        color: tuple[float, float, float],
    ) -> None:
        light_data = bpy.data.lights.new(name=name, type="AREA")
        light_data.energy = energy
        light_data.size = size
        light_data.color = color
        light_obj = bpy.data.objects.new(name, light_data)
        light_obj.location = location
        direction = Vector(target) - Vector(location)
        light_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        rig.objects.link(light_obj)

    add_area_light("KeyLight", (-3.2, -3.4, 5.2), (0.0, 0.0, 0.1), 240.0, 3.6, (1.0, 0.96, 0.90))
    add_area_light("FillLight", (3.8, -2.0, 3.2), (0.0, 0.0, 0.1), 115.0, 4.4, (0.86, 0.92, 1.0))
    add_area_light("RimLight", (0.8, 3.6, 4.4), (0.0, 0.0, 0.15), 185.0, 3.0, (0.98, 0.99, 1.0))

    cam_data = bpy.data.cameras.new("StudioCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 2.45
    cam_obj = bpy.data.objects.new("StudioCam", cam_data)
    cam_pos = Vector((0.42, -1.30, 4.20))
    cam_obj.location = cam_pos
    cam_dir = Vector((0.0, 0.0, 0.06)) - cam_pos
    cam_obj.rotation_euler = cam_dir.to_track_quat("-Z", "Y").to_euler()
    rig.objects.link(cam_obj)
    scene.camera = cam_obj
    return cam_obj


def clear_icon_objects(collection: bpy.types.Collection) -> None:
    for obj in list(collection.objects):
        mesh = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        if isinstance(mesh, bpy.types.Mesh) and mesh.users == 0:
            bpy.data.meshes.remove(mesh)


def link_bm(
    collection: bpy.types.Collection,
    name: str,
    bm: bmesh.types.BMesh,
    mat: bpy.types.Material,
    location: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rotation: tuple[float, float, float] = (0.0, 0.0, 0.0),
    smooth: bool = True,
) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        for poly in mesh.polygons:
            poly.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    obj.rotation_euler = rotation
    obj.data.materials.append(mat)
    collection.objects.link(obj)
    return obj


def bevel_all(bm: bmesh.types.BMesh, offset: float, segments: int = 2) -> None:
    if not bm.edges:
        return
    bmesh.ops.bevel(
        bm,
        geom=list(bm.edges),
        offset=offset,
        offset_type="OFFSET",
        segments=segments,
        profile=0.5,
        affect="EDGES",
        clamp_overlap=True,
    )


def extrude_polygon_2d(
    points: list[tuple[float, float]],
    height: float,
    bevel_offset: float = 0.02,
    bevel_segments: int = 2,
) -> bmesh.types.BMesh:
    bm = bmesh.new()
    verts = [bm.verts.new((x, y, -height / 2.0)) for x, y in points]
    face = bm.faces.new(verts)
    bmesh.ops.recalc_face_normals(bm, faces=[face])
    res = bmesh.ops.extrude_face_region(bm, geom=[face])
    top_verts = [g for g in res["geom"] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=top_verts, vec=(0.0, 0.0, height))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel_offset > 0.0:
        bevel_all(bm, bevel_offset, bevel_segments)
    return bm


def make_squircle_points(radius: float, power: float = 4.2, steps: int = 48) -> list[tuple[float, float]]:
    pts: list[tuple[float, float]] = []
    for i in range(steps):
        theta = (2.0 * math.pi * i) / steps
        c = math.cos(theta)
        s = math.sin(theta)
        x = math.copysign(abs(c) ** (2.0 / power), c) * radius
        y = math.copysign(abs(s) ** (2.0 / power), s) * radius
        pts.append((x, y))
    return pts


def make_rounded_rect_points(
    half_w: float,
    half_h: float,
    corner_r: float,
    arc_steps: int = 6,
) -> list[tuple[float, float]]:
    r = min(corner_r, half_w * 0.9, half_h * 0.9)
    centers = [
        (half_w - r, half_h - r, 0.0),
        (-(half_w - r), half_h - r, math.pi / 2.0),
        (-(half_w - r), -(half_h - r), math.pi),
        (half_w - r, -(half_h - r), 1.5 * math.pi),
    ]
    pts: list[tuple[float, float]] = []
    for cx, cy, start_a in centers:
        for i in range(arc_steps + 1):
            a = start_a + (math.pi / 2.0) * (i / arc_steps)
            pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    return pts


def make_box(
    sx: float,
    sy: float,
    sz: float,
    bevel_offset: float = 0.02,
    bevel_segments: int = 2,
) -> bmesh.types.BMesh:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    if bevel_offset > 0.0:
        bevel_all(bm, bevel_offset, bevel_segments)
    return bm


def make_cylinder(
    radius: float,
    depth: float,
    segments: int = 40,
    bevel_offset: float = 0.018,
) -> bmesh.types.BMesh:
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius,
        radius2=radius,
        depth=depth,
    )
    if bevel_offset > 0.0:
        bevel_all(bm, bevel_offset, 2)
    return bm


def make_ring(
    outer_r: float,
    inner_r: float,
    height: float,
    segments: int = 48,
    bevel_offset: float = 0.015,
) -> bmesh.types.BMesh:
    bm = bmesh.new()
    outer_bot = []
    outer_top = []
    inner_bot = []
    inner_top = []
    hz = height / 2.0
    for i in range(segments):
        a = (2.0 * math.pi * i) / segments
        ca, sa = math.cos(a), math.sin(a)
        outer_bot.append(bm.verts.new((ca * outer_r, sa * outer_r, -hz)))
        outer_top.append(bm.verts.new((ca * outer_r, sa * outer_r, hz)))
        inner_bot.append(bm.verts.new((ca * inner_r, sa * inner_r, -hz)))
        inner_top.append(bm.verts.new((ca * inner_r, sa * inner_r, hz)))
    for i in range(segments):
        n = (i + 1) % segments
        bm.faces.new((outer_bot[i], outer_bot[n], outer_top[n], outer_top[i]))
        bm.faces.new((inner_top[i], inner_top[n], inner_bot[n], inner_bot[i]))
        bm.faces.new((outer_top[i], outer_top[n], inner_top[n], inner_top[i]))
        bm.faces.new((inner_bot[i], inner_bot[n], outer_bot[n], outer_bot[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel_offset > 0.0:
        bevel_all(bm, bevel_offset, 2)
    return bm


def build_master_icon(col: bpy.types.Collection, mats: dict[str, bpy.types.Material]) -> None:
    # Machined anodized graphite squircle chassis
    base_bm = extrude_polygon_2d(make_squircle_points(0.88, power=4.2, steps=56), 0.24, 0.045, 3)
    link_bm(col, "MasterBase", base_bm, mats["graphite"], (0.0, 0.0, 0.0))

    # Recessed brushed-brass outer collar ring
    collar_bm = make_ring(0.72, 0.62, 0.11, segments=56, bevel_offset=0.015)
    link_bm(col, "MasterCollar", collar_bm, mats["brass"], (0.0, 0.0, 0.12))

    # Milled inner graphite switch deck
    deck_bm = make_cylinder(0.60, 0.08, segments=56, bevel_offset=0.012)
    link_bm(col, "MasterDeck", deck_bm, mats["dark_slate"], (0.0, 0.0, 0.11))

    # Diagonal checkmark actuator arm (left short leg + right long leg)
    leg1 = make_box(0.32, 0.13, 0.14, bevel_offset=0.028, bevel_segments=3)
    link_bm(
        col,
        "CheckLegShort",
        leg1,
        mats["ivory"],
        (-0.19, -0.08, 0.22),
        rotation=(0.0, 0.0, -math.radians(42)),
    )

    leg2 = make_box(0.58, 0.13, 0.15, bevel_offset=0.028, bevel_segments=3)
    link_bm(
        col,
        "CheckLegLong",
        leg2,
        mats["ivory"],
        (0.08, 0.02, 0.24),
        rotation=(0.0, -math.radians(8), math.radians(48)),
    )

    # Illuminated emerald jewel bead seated at top-right bezel
    bezel_bm = make_ring(0.14, 0.095, 0.09, segments=32, bevel_offset=0.01)
    link_bm(col, "JewelBezel", bezel_bm, mats["brass"], (0.48, 0.48, 0.16))
    jewel_bm = make_cylinder(0.092, 0.08, segments=32, bevel_offset=0.025)
    link_bm(col, "EmeraldBead", jewel_bm, mats["emerald"], (0.48, 0.48, 0.18))


def build_power_switch(
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    engaged: bool,
) -> None:
    housing = extrude_polygon_2d(make_rounded_rect_points(0.68, 0.86, 0.16), 0.22, 0.035, 3)
    link_bm(col, "SwitchHousing", housing, mats["graphite"], (0.0, 0.0, 0.0))

    frame = extrude_polygon_2d(make_rounded_rect_points(0.52, 0.70, 0.11), 0.08, 0.015, 2)
    link_bm(col, "SwitchWell", frame, mats["dark_slate"], (0.0, 0.0, 0.10))

    tilt = math.radians(17) if engaged else -math.radians(17)
    rocker = extrude_polygon_2d(make_rounded_rect_points(0.38, 0.56, 0.08), 0.18, 0.028, 3)
    link_bm(
        col,
        "RockerPaddle",
        rocker,
        mats["ivory"] if engaged else mats["steel"],
        (0.0, 0.0, 0.20),
        rotation=(tilt, 0.0, 0.0),
    )

    strip_y = 0.34 if engaged else -0.34
    strip_z = 0.40 if engaged else 0.40
    strip = make_box(0.46, 0.14, 0.08, bevel_offset=0.015, bevel_segments=2)
    link_bm(
        col,
        "IndicatorStrip",
        strip,
        mats["emerald"] if engaged else mats["unlit"],
        (0.0, strip_y, strip_z),
        rotation=(tilt, 0.0, 0.0),
    )


def build_bolt(col: bpy.types.Collection, mats: dict[str, bpy.types.Material]) -> None:
    base = make_cylinder(0.82, 0.16, segments=56, bevel_offset=0.035)
    link_bm(col, "RelayDisk", base, mats["graphite"], (0.0, 0.0, -0.02))

    ring = make_ring(0.70, 0.61, 0.09, segments=56, bevel_offset=0.014)
    link_bm(col, "RelayRing", ring, mats["steel"], (0.0, 0.0, 0.08))

    bolt_pts = [
        (0.14, 0.62),
        (-0.34, 0.02),
        (-0.02, 0.02),
        (-0.16, -0.62),
        (0.36, -0.02),
        (0.04, -0.02),
    ]
    bolt = extrude_polygon_2d(bolt_pts, 0.18, 0.02, 2)
    link_bm(col, "BrassImpulse", bolt, mats["brass"], (0.0, 0.0, 0.18))


def build_shield(col: bpy.types.Collection, mats: dict[str, bpy.types.Material]) -> None:
    shield_pts = [
        (0.0, 0.80),
        (0.64, 0.56),
        (0.60, 0.02),
        (0.42, -0.44),
        (0.0, -0.82),
        (-0.42, -0.44),
        (-0.60, 0.02),
        (-0.64, 0.56),
    ]
    outer = extrude_polygon_2d(shield_pts, 0.20, 0.032, 3)
    link_bm(col, "ShieldPlate", outer, mats["steel"], (0.0, 0.0, 0.0))

    inner_pts = [(x * 0.72, y * 0.72) for x, y in shield_pts]
    inner = extrude_polygon_2d(inner_pts, 0.12, 0.022, 2)
    link_bm(col, "ShieldCore", inner, mats["graphite"], (0.0, 0.0, 0.12))

    rivet = make_cylinder(0.16, 0.12, segments=32, bevel_offset=0.025)
    link_bm(col, "ShieldBoss", rivet, mats["brass"], (0.0, 0.04, 0.20))


def build_scope(col: bpy.types.Collection, mats: dict[str, bpy.types.Material]) -> None:
    outer_ring = make_ring(0.76, 0.58, 0.18, segments=56, bevel_offset=0.024)
    link_bm(col, "ScopeRing", outer_ring, mats["brass"], (0.0, 0.0, 0.06))

    inner_ring = make_ring(0.44, 0.34, 0.12, segments=48, bevel_offset=0.015)
    link_bm(col, "ScopeInner", inner_ring, mats["steel"], (0.0, 0.0, 0.08))

    for idx, angle in enumerate((0.0, math.pi / 2.0, math.pi, 1.5 * math.pi)):
        tick = make_box(0.32, 0.11, 0.14, bevel_offset=0.018, bevel_segments=2)
        dist = 0.64
        link_bm(
            col,
            f"ScopeTick{idx}",
            tick,
            mats["ivory"],
            (math.cos(angle) * dist, math.sin(angle) * dist, 0.14),
            rotation=(0.0, 0.0, angle),
        )

    bead = make_cylinder(0.14, 0.16, segments=32, bevel_offset=0.03)
    link_bm(col, "ScopeCenter", bead, mats["emerald"], (0.0, 0.0, 0.12))


def build_picker(col: bpy.types.Collection, mats: dict[str, bpy.types.Material]) -> None:
    frame = extrude_polygon_2d(make_rounded_rect_points(0.76, 0.76, 0.14), 0.12, 0.025, 2)
    link_bm(col, "PickerBase", frame, mats["graphite"], (0.0, 0.0, -0.02))

    # Four machined copper corner L-brackets
    corners = [(1, 1), (-1, 1), (-1, -1), (1, -1)]
    for idx, (sx, sy) in enumerate(corners):
        arm_h = make_box(0.34, 0.10, 0.14, bevel_offset=0.018, bevel_segments=2)
        link_bm(col, f"BracketH{idx}", arm_h, mats["copper"], (sx * 0.44, sy * 0.56, 0.10))
        arm_v = make_box(0.10, 0.34, 0.14, bevel_offset=0.018, bevel_segments=2)
        link_bm(col, f"BracketV{idx}", arm_v, mats["copper"], (sx * 0.56, sy * 0.44, 0.10))

    # Crosshair bars + target jewel
    cx = make_box(0.56, 0.08, 0.11, bevel_offset=0.015, bevel_segments=2)
    link_bm(col, "CrossH", cx, mats["ivory"], (0.0, 0.0, 0.12))
    cy = make_box(0.08, 0.56, 0.11, bevel_offset=0.015, bevel_segments=2)
    link_bm(col, "CrossV", cy, mats["ivory"], (0.0, 0.0, 0.12))
    dot = make_cylinder(0.11, 0.14, segments=28, bevel_offset=0.025)
    link_bm(col, "TargetBead", dot, mats["amber"], (0.0, 0.0, 0.16))


def build_log(col: bpy.types.Collection, mats: dict[str, bpy.types.Material]) -> None:
    plate = extrude_polygon_2d(make_rounded_rect_points(0.72, 0.80, 0.14), 0.18, 0.03, 3)
    link_bm(col, "LedgerPlate", plate, mats["graphite"], (0.0, 0.0, 0.0))

    spine = make_box(0.12, 1.24, 0.14, bevel_offset=0.02, bevel_segments=2)
    link_bm(col, "LedgerSpine", spine, mats["brass"], (-0.48, 0.0, 0.12))

    for idx, y_pos in enumerate((0.36, 0.0, -0.36)):
        bar_w = 0.72 if idx != 1 else 0.58
        bar_x = 0.10 if idx != 1 else 0.03
        bar = make_box(bar_w, 0.14, 0.12, bevel_offset=0.022, bevel_segments=2)
        link_bm(col, f"LedgerBar{idx}", bar, mats["ivory"], (bar_x, y_pos, 0.14))


def build_settings(col: bpy.types.Collection, mats: dict[str, bpy.types.Material]) -> None:
    knurl_teeth = 12
    for i in range(knurl_teeth):
        a = (2.0 * math.pi * i) / knurl_teeth
        tooth = make_box(0.24, 0.18, 0.18, bevel_offset=0.024, bevel_segments=2)
        link_bm(
            col,
            f"DialTooth{i}",
            tooth,
            mats["steel"],
            (math.cos(a) * 0.64, math.sin(a) * 0.64, 0.02),
            rotation=(0.0, 0.0, a),
        )

    body = make_cylinder(0.62, 0.22, segments=48, bevel_offset=0.03)
    link_bm(col, "DialBody", body, mats["graphite"], (0.0, 0.0, 0.06))

    cap = make_cylinder(0.38, 0.14, segments=48, bevel_offset=0.022)
    link_bm(col, "DialCap", cap, mats["brass"], (0.0, 0.0, 0.18))

    notch = make_box(0.22, 0.08, 0.10, bevel_offset=0.015, bevel_segments=2)
    link_bm(
        col,
        "DialNotch",
        notch,
        mats["ivory"],
        (0.14, 0.14, 0.24),
        rotation=(0.0, 0.0, math.radians(45)),
    )


def build_pause(col: bpy.types.Collection, mats: dict[str, bpy.types.Material]) -> None:
    base = extrude_polygon_2d(make_rounded_rect_points(0.76, 0.76, 0.16), 0.16, 0.03, 3)
    link_bm(col, "HoldBase", base, mats["graphite"], (0.0, 0.0, -0.02))

    for idx, x_pos in enumerate((-0.24, 0.24)):
        bar = extrude_polygon_2d(make_rounded_rect_points(0.13, 0.44, 0.05), 0.20, 0.026, 3)
        link_bm(col, f"HoldDetent{idx}", bar, mats["amber"], (x_pos, 0.0, 0.15))


def build_lamp(
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    state: str,
) -> None:
    bezel_mat = mats["brass"] if state in ("armed", "blocked") else mats["steel"]
    jewel_mat = {
        "armed": mats["emerald"],
        "idle": mats["unlit"],
        "blocked": mats["amber"],
    }[state]

    housing = make_cylinder(0.80, 0.18, segments=56, bevel_offset=0.032)
    link_bm(col, "LampHousing", housing, mats["graphite"], (0.0, 0.0, -0.02))

    bezel = make_ring(0.70, 0.50, 0.14, segments=56, bevel_offset=0.022)
    link_bm(col, "LampBezel", bezel, bezel_mat, (0.0, 0.0, 0.08))

    jewel = make_cylinder(0.49, 0.18, segments=48, bevel_offset=0.065)
    link_bm(col, "LampJewel", jewel, jewel_mat, (0.0, 0.0, 0.12))


def render_target(
    scene: bpy.types.Scene,
    filepath: str,
    size: int,
    samples: int,
) -> None:
    scene.render.resolution_x = size
    scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.cycles.samples = samples
    scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)


def main() -> int:
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(BLEND_DIR, exist_ok=True)

    scene = reset_scene()
    mats = build_materials()
    setup_studio_lights_and_camera(scene)

    icon_col = bpy.data.collections.new("IconGeometry")
    scene.collection.children.link(icon_col)

    # 1. Master icon in 4 extension manifest sizes
    build_master_icon(icon_col, mats)
    for px, samp in ((128, 64), (48, 48), (32, 48), (16, 48)):
        render_target(scene, os.path.join(OUT_DIR, f"icon-{px}.png"), px, samp)

    # Save master .blend scene for inspectability / reproducibility
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLEND_DIR, "studio_icons.blend"))

    # 2. In-app 3D icons at 128x128 RGBA
    jobs = [
        ("icon-power-on.png", lambda: build_power_switch(icon_col, mats, engaged=True)),
        ("icon-power-off.png", lambda: build_power_switch(icon_col, mats, engaged=False)),
        ("icon-bolt.png", lambda: build_bolt(icon_col, mats)),
        ("icon-shield.png", lambda: build_shield(icon_col, mats)),
        ("icon-scope.png", lambda: build_scope(icon_col, mats)),
        ("icon-picker.png", lambda: build_picker(icon_col, mats)),
        ("icon-log.png", lambda: build_log(icon_col, mats)),
        ("icon-settings.png", lambda: build_settings(icon_col, mats)),
        ("icon-pause.png", lambda: build_pause(icon_col, mats)),
        ("lamp-armed.png", lambda: build_lamp(icon_col, mats, "armed")),
        ("lamp-idle.png", lambda: build_lamp(icon_col, mats, "idle")),
        ("lamp-blocked.png", lambda: build_lamp(icon_col, mats, "blocked")),
    ]

    for filename, builder in jobs:
        clear_icon_objects(icon_col)
        builder()
        render_target(scene, os.path.join(OUT_DIR, filename), 128, 48)

    print(f"Rendered {4 + len(jobs)} bespoke 3D icons into {OUT_DIR}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
