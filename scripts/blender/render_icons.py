"""Headless Blender 5.1 flat 2D icon generator for Gemini-Task-Auto.

Models crisp Swiss/Braun industrial flat 2D icons on stacked Z-planes and renders
through a top-down orthographic camera with pure flat Emission shaders.
Palette: Carbon Ink (#141413), Archival Bone (#F3F1EA), Signal Orange (#E04826),
Technical Forest (#1F6F4A), Warm Graphite (#57534E).
"""

from __future__ import annotations

import math
import os
import sys

import bpy
import bmesh
from mathutils import Vector


SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_DIR = os.path.join(ROOT_DIR, "assets", "icons")
BLEND_DIR = os.path.join(ROOT_DIR, "assets", "blender")


def srgb_channel_to_linear(c: float) -> float:
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_color: str, alpha: float = 1.0) -> tuple[float, float, float, float]:
    clean = hex_color.lstrip("#")
    r = int(clean[0:2], 16) / 255.0
    g = int(clean[2:4], 16) / 255.0
    b = int(clean[4:6], 16) / 255.0
    return (
        srgb_channel_to_linear(r),
        srgb_channel_to_linear(g),
        srgb_channel_to_linear(b),
        alpha,
    )


def reset_2d_scene() -> bpy.types.Scene:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 32
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 1
    scene.cycles.diffuse_bounces = 0
    scene.cycles.glossy_bounces = 0
    scene.cycles.transmission_bounces = 0
    scene.cycles.transparent_max_bounces = 2
    scene.cycles.pixel_filter_type = "GAUSSIAN"
    scene.cycles.filter_width = 1.15

    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.render.image_settings.compression = 90

    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0

    world = bpy.data.worlds.new("Flat2DWorld")
    scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg is not None:
        bg.inputs["Color"].default_value = (0.0, 0.0, 0.0, 1.0)
        bg.inputs["Strength"].default_value = 0.0

    cam_data = bpy.data.cameras.new("Ortho2DCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 2.0
    cam_obj = bpy.data.objects.new("Ortho2DCam", cam_data)
    cam_obj.location = Vector((0.0, 0.0, 5.0))
    cam_obj.rotation_euler = (0.0, 0.0, 0.0)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    return scene


def make_flat_material(name: str, hex_color: str) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    if mat.node_tree is None:
        mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out_node = nt.nodes.new("ShaderNodeOutputMaterial")
    emit_node = nt.nodes.new("ShaderNodeEmission")
    emit_node.inputs["Color"].default_value = hex_to_linear_rgba(hex_color)
    emit_node.inputs["Strength"].default_value = 1.0
    nt.links.new(emit_node.outputs["Emission"], out_node.inputs["Surface"])
    return mat


def build_palette() -> dict[str, bpy.types.Material]:
    return {
        "ink": make_flat_material("CarbonInk", "#141413"),
        "charcoal": make_flat_material("MatteCharcoal", "#2A2927"),
        "graphite": make_flat_material("WarmGraphite", "#6E6A63"),
        "stone": make_flat_material("WarmStone", "#D6D1C4"),
        "bone": make_flat_material("ArchivalBone", "#F4F2EC"),
        "orange": make_flat_material("SignalOrange", "#E04826"),
        "orange_deep": make_flat_material("DeepVermilion", "#5A1B0D"),
        "forest": make_flat_material("TechnicalForest", "#1F7A4C"),
        "forest_deep": make_flat_material("DeepForest", "#123C27"),
        "ochre": make_flat_material("SignalOchre", "#C97A16"),
        "ochre_deep": make_flat_material("DeepOchre", "#4A2E07"),
    }


def clear_collection(col: bpy.types.Collection) -> None:
    for obj in list(col.objects):
        mesh = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        if isinstance(mesh, bpy.types.Mesh) and mesh.users == 0:
            bpy.data.meshes.remove(mesh)


def link_2d_bmesh(
    col: bpy.types.Collection,
    name: str,
    bm: bmesh.types.BMesh,
    mat: bpy.types.Material,
) -> bpy.types.Object:
    for face in bm.faces:
        face.normal_update()
        if face.normal.z < 0:
            face.normal_flip()
    bmesh.ops.triangulate(bm, faces=list(bm.faces), quad_method="BEAUTY", ngon_method="EAR_CLIP")
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    col.objects.link(obj)
    return obj


def rounded_rect_points(
    cx: float,
    cy: float,
    width: float,
    height: float,
    radius: float,
    arc_steps: int = 16,
) -> list[tuple[float, float]]:
    hw = width / 2.0
    hh = height / 2.0
    r = max(0.0, min(radius, hw, hh))
    if r == 0.0:
        return [
            (cx + hw, cy + hh),
            (cx - hw, cy + hh),
            (cx - hw, cy - hh),
            (cx + hw, cy - hh),
        ]
    corners = [
        (cx + hw - r, cy + hh - r, 0.0),
        (cx - hw + r, cy + hh - r, math.pi / 2.0),
        (cx - hw + r, cy - hh + r, math.pi),
        (cx + hw - r, cy - hh + r, 1.5 * math.pi),
    ]
    pts: list[tuple[float, float]] = []
    for ox, oy, start_angle in corners:
        for i in range(arc_steps):
            a = start_angle + (math.pi / 2.0) * (i / arc_steps)
            pts.append((ox + math.cos(a) * r, oy + math.sin(a) * r))
    return pts


def add_polygon(
    col: bpy.types.Collection,
    name: str,
    points: list[tuple[float, float]],
    z: float,
    mat: bpy.types.Material,
) -> bpy.types.Object:
    bm = bmesh.new()
    verts = [bm.verts.new((x, y, z)) for x, y in points]
    bm.faces.new(verts)
    return link_2d_bmesh(col, name, bm, mat)


def add_loop_ring(
    col: bpy.types.Collection,
    name: str,
    outer_pts: list[tuple[float, float]],
    inner_pts: list[tuple[float, float]],
    z: float,
    mat: bpy.types.Material,
) -> bpy.types.Object:
    bm = bmesh.new()
    n = len(outer_pts)
    o_verts = [bm.verts.new((x, y, z)) for x, y in outer_pts]
    i_verts = [bm.verts.new((x, y, z)) for x, y in inner_pts]
    for idx in range(n):
        nxt = (idx + 1) % n
        bm.faces.new((o_verts[idx], o_verts[nxt], i_verts[nxt], i_verts[idx]))
    return link_2d_bmesh(col, name, bm, mat)


def add_rect(
    col: bpy.types.Collection,
    name: str,
    cx: float,
    cy: float,
    width: float,
    height: float,
    radius: float,
    z: float,
    mat: bpy.types.Material,
) -> bpy.types.Object:
    return add_polygon(col, name, rounded_rect_points(cx, cy, width, height, radius), z, mat)


def add_rect_stroke(
    col: bpy.types.Collection,
    name: str,
    cx: float,
    cy: float,
    width: float,
    height: float,
    radius: float,
    thickness: float,
    z: float,
    mat: bpy.types.Material,
) -> bpy.types.Object:
    outer = rounded_rect_points(cx, cy, width, height, radius)
    inner = rounded_rect_points(
        cx,
        cy,
        max(0.01, width - 2.0 * thickness),
        max(0.01, height - 2.0 * thickness),
        max(0.0, radius - thickness),
    )
    return add_loop_ring(col, name, outer, inner, z, mat)


def add_disk(
    col: bpy.types.Collection,
    name: str,
    cx: float,
    cy: float,
    radius: float,
    z: float,
    mat: bpy.types.Material,
    segments: int = 96,
) -> bpy.types.Object:
    pts = [
        (
            cx + math.cos((2.0 * math.pi * i) / segments) * radius,
            cy + math.sin((2.0 * math.pi * i) / segments) * radius,
        )
        for i in range(segments)
    ]
    return add_polygon(col, name, pts, z, mat)


def add_annulus(
    col: bpy.types.Collection,
    name: str,
    cx: float,
    cy: float,
    outer_r: float,
    inner_r: float,
    z: float,
    mat: bpy.types.Material,
    segments: int = 96,
) -> bpy.types.Object:
    outer = [
        (
            cx + math.cos((2.0 * math.pi * i) / segments) * outer_r,
            cy + math.sin((2.0 * math.pi * i) / segments) * outer_r,
        )
        for i in range(segments)
    ]
    inner = [
        (
            cx + math.cos((2.0 * math.pi * i) / segments) * inner_r,
            cy + math.sin((2.0 * math.pi * i) / segments) * inner_r,
        )
        for i in range(segments)
    ]
    return add_loop_ring(col, name, outer, inner, z, mat)


def add_bar(
    col: bpy.types.Collection,
    name: str,
    x1: float,
    y1: float,
    x2: float,
    y2: float,
    half_w: float,
    z: float,
    mat: bpy.types.Material,
) -> bpy.types.Object:
    dx = x2 - x1
    dy = y2 - y1
    length = math.hypot(dx, dy)
    if length < 1e-6:
        return add_rect(col, name, x1, y1, half_w * 2, half_w * 2, 0.0, z, mat)
    nx = -dy / length * half_w
    ny = dx / length * half_w
    pts = [
        (x1 + nx, y1 + ny),
        (x2 + nx, y2 + ny),
        (x2 - nx, y2 - ny),
        (x1 - nx, y1 - ny),
    ]
    return add_polygon(col, name, pts, z, mat)


def add_sharp_check(
    col: bpy.types.Collection,
    prefix: str,
    cx: float,
    cy: float,
    scale: float,
    half_w: float,
    z: float,
    mat: bpy.types.Material,
) -> None:
    p0 = (cx - 0.36 * scale, cy + 0.00 * scale)
    p1 = (cx - 0.08 * scale, cy - 0.28 * scale)
    p2 = (cx + 0.40 * scale, cy + 0.26 * scale)
    add_bar(col, f"{prefix}_1", p0[0], p0[1], p1[0], p1[1], half_w, z, mat)
    add_bar(col, f"{prefix}_2", p1[0], p1[1], p2[0], p2[1], half_w, z + 0.001, mat)
    add_disk(col, f"{prefix}_j", p1[0], p1[1], half_w, z + 0.002, mat, segments=32)


def build_master_app_icon(col: bpy.types.Collection, pal: dict[str, bpy.types.Material]) -> None:
    # Industrial square-chamfered matte carbon faceplate
    add_rect(col, "TileBg", 0.0, 0.0, 1.84, 1.84, 0.22, 0.00, pal["ink"])
    add_rect_stroke(col, "TileEdge", 0.0, 0.0, 1.84, 1.84, 0.22, 0.055, 0.01, pal["charcoal"])

    # Horizontal recessed slide-switch channel in International Signal Orange
    add_rect(col, "SlideTrack", 0.0, -0.06, 1.32, 0.68, 0.10, 0.02, pal["orange"])
    # Left etched detent notch ("|")
    add_rect(col, "OnMark", -0.36, -0.06, 0.09, 0.28, 0.015, 0.03, pal["ink"])

    # Snapped bone hardware slider block on right with sharp checkmark
    add_rect(col, "SliderBlock", 0.28, -0.06, 0.56, 0.52, 0.06, 0.03, pal["bone"])
    add_sharp_check(col, "Check", 0.28, -0.06, 0.44, 0.048, 0.04, pal["ink"])

    # Top-left tiny technical index bar (Braun faceplate accent)
    add_rect(col, "TopRuleLeft", -0.46, 0.56, 0.42, 0.075, 0.01, 0.02, pal["bone"])
    add_disk(col, "TopDotRight", 0.56, 0.56, 0.085, 0.02, pal["forest"])


def build_power_icon(
    col: bpy.types.Collection,
    pal: dict[str, bpy.types.Material],
    engaged: bool,
) -> None:
    if engaged:
        add_rect(col, "Track", 0.0, 0.0, 1.72, 0.88, 0.12, 0.01, pal["orange"])
        add_rect(col, "Detent", -0.46, 0.0, 0.10, 0.34, 0.01, 0.02, pal["ink"])
        add_rect(col, "Slider", 0.36, 0.0, 0.72, 0.64, 0.06, 0.02, pal["bone"])
        add_rect(col, "Rib1", 0.26, 0.0, 0.06, 0.34, 0.01, 0.03, pal["ink"])
        add_rect(col, "Rib2", 0.46, 0.0, 0.06, 0.34, 0.01, 0.03, pal["ink"])
    else:
        add_rect(col, "Track", 0.0, 0.0, 1.72, 0.88, 0.12, 0.01, pal["charcoal"])
        add_rect_stroke(col, "Border", 0.0, 0.0, 1.72, 0.88, 0.12, 0.07, 0.015, pal["graphite"])
        add_rect(col, "Slider", -0.36, 0.0, 0.68, 0.60, 0.06, 0.02, pal["stone"])
        add_rect(col, "Rib1", -0.46, 0.0, 0.06, 0.32, 0.01, 0.03, pal["charcoal"])
        add_rect(col, "Rib2", -0.26, 0.0, 0.06, 0.32, 0.01, 0.03, pal["charcoal"])


def build_bolt_icon(col: bpy.types.Collection, pal: dict[str, bpy.types.Material]) -> None:
    add_rect(col, "BoltBox", 0.0, 0.0, 1.66, 1.66, 0.18, 0.00, pal["ink"])
    upper_tri = [(0.16, 0.66), (-0.44, -0.04), (0.08, -0.04)]
    lower_tri = [(-0.16, -0.66), (0.44, 0.04), (-0.08, 0.04)]
    add_polygon(col, "BoltUpper", upper_tri, 0.02, pal["orange"])
    add_polygon(col, "BoltLower", lower_tri, 0.025, pal["orange"])


def build_shield_icon(col: bpy.types.Collection, pal: dict[str, bpy.types.Material]) -> None:
    outer = [
        (0.0, 0.82),
        (0.68, 0.58),
        (0.64, -0.04),
        (0.40, -0.52),
        (0.0, -0.84),
        (-0.40, -0.52),
        (-0.64, -0.04),
        (-0.68, 0.58),
    ]
    inner = [(x * 0.78, y * 0.78) for x, y in outer]
    add_polygon(col, "ShieldFill", outer, 0.01, pal["ink"])
    add_loop_ring(col, "ShieldStroke", outer, inner, 0.02, pal["orange"])
    add_sharp_check(col, "ShieldCheck", 0.0, 0.0, 0.64, 0.068, 0.03, pal["bone"])


def build_scope_icon(col: bpy.types.Collection, pal: dict[str, bpy.types.Material]) -> None:
    add_annulus(col, "ScopeRing", 0.0, 0.0, 0.68, 0.54, 0.01, pal["ink"])
    add_rect(col, "TickTop", 0.0, 0.68, 0.13, 0.36, 0.0, 0.02, pal["ink"])
    add_rect(col, "TickBot", 0.0, -0.68, 0.13, 0.36, 0.0, 0.02, pal["ink"])
    add_rect(col, "TickLeft", -0.68, 0.0, 0.36, 0.13, 0.0, 0.02, pal["ink"])
    add_rect(col, "TickRight", 0.68, 0.0, 0.36, 0.13, 0.0, 0.02, pal["ink"])
    add_rect(col, "ScopeCenter", 0.0, 0.0, 0.32, 0.32, 0.04, 0.03, pal["orange"])


def build_rules_brackets_icon(col: bpy.types.Collection, pal: dict[str, bpy.types.Material]) -> None:
    # Sharp 2D technical square brackets + vermilion active rule bar
    t = 0.14
    for idx, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        add_rect(col, f"BrkH{idx}", sx * 0.50, sy * 0.68, 0.52, t, 0.0, 0.02, pal["ink"])
        add_rect(col, f"BrkV{idx}", sx * 0.68, sy * 0.50, t, 0.52, 0.0, 0.021, pal["ink"])
    add_rect(col, "CenterRule", 0.0, 0.0, 0.66, 0.18, 0.02, 0.03, pal["orange"])


def build_log_icon(col: bpy.types.Collection, pal: dict[str, bpy.types.Material]) -> None:
    rows = [
        (0.48, pal["forest"], pal["ink"], 0.96),
        (0.0, pal["orange"], pal["ink"], 0.72),
        (-0.48, pal["graphite"], pal["graphite"], 0.88),
    ]
    for idx, (y, dot_mat, bar_mat, width) in enumerate(rows):
        add_rect(col, f"LogSq{idx}", -0.62, y, 0.24, 0.24, 0.03, 0.02, dot_mat)
        add_rect(col, f"LogBar{idx}", -0.34 + width / 2.0, y, width, 0.16, 0.01, 0.02, bar_mat)


def build_settings_icon(col: bpy.types.Collection, pal: dict[str, bpy.types.Material]) -> None:
    # Braun-style square-block horizontal faders
    sliders = [
        (0.38, 0.26),
        (-0.38, -0.24),
    ]
    for idx, (y, knob_x) in enumerate(sliders):
        add_rect(col, f"TrackBg{idx}", 0.0, y, 1.56, 0.14, 0.02, 0.01, pal["graphite"])
        fill_w = knob_x + 0.78
        add_rect(col, f"TrackFill{idx}", -0.78 + fill_w / 2.0, y, fill_w, 0.14, 0.02, 0.015, pal["orange"])
        add_rect(col, f"Knob{idx}", knob_x, y, 0.34, 0.46, 0.04, 0.025, pal["ink"])
        add_rect(col, f"Notch{idx}", knob_x, y, 0.07, 0.26, 0.0, 0.03, pal["bone"])


def build_pause_icon(col: bpy.types.Collection, pal: dict[str, bpy.types.Material]) -> None:
    add_rect(col, "PauseBox", 0.0, 0.0, 1.62, 1.62, 0.18, 0.00, pal["ochre"])
    add_rect(col, "PauseLeft", -0.24, 0.0, 0.22, 0.78, 0.02, 0.02, pal["ink"])
    add_rect(col, "PauseRight", 0.24, 0.0, 0.22, 0.78, 0.02, 0.02, pal["ink"])


def build_lamp_icon(
    col: bpy.types.Collection,
    pal: dict[str, bpy.types.Material],
    state: str,
) -> None:
    ring_mat, core_mat = {
        "armed": (pal["forest_deep"], pal["forest"]),
        "idle": (pal["charcoal"], pal["graphite"]),
        "blocked": (pal["orange_deep"], pal["orange"]),
    }[state]
    add_rect(col, "LampOuter", 0.0, 0.0, 1.56, 1.56, 0.24, 0.01, ring_mat)
    add_rect(col, "LampCore", 0.0, 0.0, 0.92, 0.92, 0.12, 0.02, core_mat)


def render_png(scene: bpy.types.Scene, filepath: str, size: int) -> None:
    scene.render.resolution_x = size
    scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)


def main() -> int:
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(BLEND_DIR, exist_ok=True)

    scene = reset_2d_scene()
    pal = build_palette()

    icon_col = bpy.data.collections.new("Flat2DIcons")
    scene.collection.children.link(icon_col)

    build_master_app_icon(icon_col, pal)
    for px in (256, 128, 48, 32, 16):
        render_png(scene, os.path.join(OUT_DIR, f"icon-{px}.png"), px)

    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLEND_DIR, "studio_icons.blend"))

    jobs = [
        ("icon-power-on.png", lambda: build_power_icon(icon_col, pal, engaged=True)),
        ("icon-power-off.png", lambda: build_power_icon(icon_col, pal, engaged=False)),
        ("icon-bolt.png", lambda: build_bolt_icon(icon_col, pal)),
        ("icon-shield.png", lambda: build_shield_icon(icon_col, pal)),
        ("icon-scope.png", lambda: build_scope_icon(icon_col, pal)),
        ("icon-picker.png", lambda: build_rules_brackets_icon(icon_col, pal)),
        ("icon-log.png", lambda: build_log_icon(icon_col, pal)),
        ("icon-settings.png", lambda: build_settings_icon(icon_col, pal)),
        ("icon-pause.png", lambda: build_pause_icon(icon_col, pal)),
        ("lamp-armed.png", lambda: build_lamp_icon(icon_col, pal, "armed")),
        ("lamp-idle.png", lambda: build_lamp_icon(icon_col, pal, "idle")),
        ("lamp-blocked.png", lambda: build_lamp_icon(icon_col, pal, "blocked")),
    ]

    for filename, builder in jobs:
        clear_collection(icon_col)
        builder()
        render_png(scene, os.path.join(OUT_DIR, filename), 128)

    print(f"Rendered {5 + len(jobs)} flat 2D industrial icons into {OUT_DIR}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
