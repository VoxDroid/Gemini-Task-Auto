"""Headless Blender 5.1 flat 2D icon generator for Gemini-Task-Auto.

Builds crisp, multi-layered 2D vector-grade geometry on stacked Z planes and
renders them through a top-down orthographic camera with pure flat Emission
shaders (Standard view transform, RGBA transparency, zero 3D shading).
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
        "obsidian": make_flat_material("ObsidianBg", "#0D1117"),
        "card": make_flat_material("CardFill", "#151B24"),
        "border": make_flat_material("SlateBorder", "#263040"),
        "track_off": make_flat_material("TrackOff", "#283242"),
        "muted": make_flat_material("MutedSlate", "#64748B"),
        "silver": make_flat_material("LightSlate", "#94A3B8"),
        "slate_hi": make_flat_material("SlateHighlight", "#CBD5E1"),
        "white": make_flat_material("PureWhite", "#F8FAFC"),
        "emerald": make_flat_material("SignalEmerald", "#10B981"),
        "emerald_bright": make_flat_material("BrightEmerald", "#34D399"),
        "emerald_deep": make_flat_material("DeepEmerald", "#073B2A"),
        "amber": make_flat_material("SignalAmber", "#F59E0B"),
        "amber_deep": make_flat_material("DeepAmber", "#4A2906"),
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
    arc_steps: int = 20,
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
        for i in range(arc_steps + 1):
            if i == arc_steps:
                continue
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


def add_rounded_rect(
    col: bpy.types.Collection,
    name: str,
    cx: float,
    cy: float,
    width: float,
    height: float,
    radius: float,
    z: float,
    mat: bpy.types.Material,
    arc_steps: int = 24,
) -> bpy.types.Object:
    pts = rounded_rect_points(cx, cy, width, height, radius, arc_steps)
    return add_polygon(col, name, pts, z, mat)


def add_rounded_rect_stroke(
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
    arc_steps: int = 24,
) -> bpy.types.Object:
    outer = rounded_rect_points(cx, cy, width, height, radius, arc_steps)
    inner = rounded_rect_points(
        cx,
        cy,
        max(0.01, width - 2.0 * thickness),
        max(0.01, height - 2.0 * thickness),
        max(0.0, radius - thickness),
        arc_steps,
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


def add_capsule(
    col: bpy.types.Collection,
    name: str,
    x1: float,
    y1: float,
    x2: float,
    y2: float,
    radius: float,
    z: float,
    mat: bpy.types.Material,
    cap_steps: int = 24,
) -> bpy.types.Object:
    dx = x2 - x1
    dy = y2 - y1
    length = math.hypot(dx, dy)
    if length < 1e-6:
        return add_disk(col, name, x1, y1, radius, z, mat)
    angle = math.atan2(dy, dx)
    pts: list[tuple[float, float]] = []
    # Cap around (x2, y2) from angle - pi/2 to angle + pi/2
    for i in range(cap_steps + 1):
        a = (angle - math.pi / 2.0) + math.pi * (i / cap_steps)
        pts.append((x2 + math.cos(a) * radius, y2 + math.sin(a) * radius))
    # Cap around (x1, y1) from angle + pi/2 to angle + 3*pi/2
    for i in range(cap_steps + 1):
        a = (angle + math.pi / 2.0) + math.pi * (i / cap_steps)
        pts.append((x1 + math.cos(a) * radius, y1 + math.sin(a) * radius))
    return add_polygon(col, name, pts, z, mat)


def add_checkmark(
    col: bpy.types.Collection,
    prefix: str,
    cx: float,
    cy: float,
    scale: float,
    stroke_r: float,
    z: float,
    mat: bpy.types.Material,
) -> None:
    p0 = (cx - 0.36 * scale, cy - 0.02 * scale)
    p1 = (cx - 0.08 * scale, cy - 0.30 * scale)
    p2 = (cx + 0.40 * scale, cy + 0.26 * scale)
    add_capsule(col, f"{prefix}_leg1", p0[0], p0[1], p1[0], p1[1], stroke_r, z, mat)
    add_capsule(col, f"{prefix}_leg2", p1[0], p1[1], p2[0], p2[1], stroke_r, z + 0.001, mat)


def build_master_app_icon(col: bpy.types.Collection, pal: dict[str, bpy.types.Material]) -> None:
    # Flat 2D rounded-square squircle badge
    add_rounded_rect(col, "BadgeBg", 0.0, 0.0, 1.84, 1.84, 0.44, 0.00, pal["obsidian"])
    add_rounded_rect_stroke(col, "BadgeBorder", 0.0, 0.0, 1.84, 1.84, 0.44, 0.055, 0.01, pal["border"])

    # Central flat 2D emerald pill switch track
    add_rounded_rect(col, "SwitchTrackGlow", 0.0, 0.0, 1.38, 0.80, 0.40, 0.015, pal["emerald_deep"])
    add_rounded_rect(col, "SwitchTrack", 0.0, 0.0, 1.24, 0.66, 0.33, 0.02, pal["emerald"])

    # Left subtle "ON" vertical indicator bar on track
    add_capsule(col, "TrackOnTick", -0.34, -0.11, -0.34, 0.11, 0.042, 0.03, pal["emerald_deep"])

    # Right-snapped crisp white 2D circular knob + emerald checkmark inside
    knob_x = 0.28
    add_disk(col, "SwitchKnob", knob_x, 0.0, 0.255, 0.03, pal["white"])
    add_checkmark(col, "KnobCheck", knob_x, 0.01, 0.34, 0.042, 0.04, pal["obsidian"])


def build_power_icon(
    col: bpy.types.Collection,
    pal: dict[str, bpy.types.Material],
    engaged: bool,
) -> None:
    if engaged:
        add_rounded_rect(col, "Track", 0.0, 0.0, 1.66, 0.92, 0.46, 0.01, pal["emerald"])
        add_disk(col, "Thumb", 0.37, 0.0, 0.35, 0.02, pal["white"])
        add_checkmark(col, "Check", 0.37, 0.01, 0.42, 0.052, 0.03, pal["obsidian"])
    else:
        add_rounded_rect(col, "Track", 0.0, 0.0, 1.66, 0.92, 0.46, 0.01, pal["track_off"])
        add_rounded_rect_stroke(col, "TrackStroke", 0.0, 0.0, 1.66, 0.92, 0.46, 0.07, 0.015, pal["muted"])
        add_disk(col, "Thumb", -0.37, 0.0, 0.31, 0.02, pal["silver"])


def build_bolt_icon(col: bpy.types.Collection, pal: dict[str, bpy.types.Material]) -> None:
    add_disk(col, "BoltHalo", 0.0, 0.0, 0.84, 0.00, pal["emerald_deep"])
    # Two clean convex triangles forming a sharp 2D geometric lightning bolt
    upper_tri = [(0.14, 0.72), (-0.46, -0.04), (0.08, -0.04)]
    lower_tri = [(-0.14, -0.72), (0.46, 0.04), (-0.08, 0.04)]
    add_polygon(col, "BoltUpper", upper_tri, 0.02, pal["emerald_bright"])
    add_polygon(col, "BoltLower", lower_tri, 0.025, pal["emerald_bright"])


def build_shield_icon(col: bpy.types.Collection, pal: dict[str, bpy.types.Material]) -> None:
    outer = [
        (0.0, 0.82),
        (0.68, 0.56),
        (0.62, -0.04),
        (0.40, -0.52),
        (0.0, -0.84),
        (-0.40, -0.52),
        (-0.62, -0.04),
        (-0.68, 0.56),
    ]
    inner = [(x * 0.80, y * 0.80) for x, y in outer]
    add_polygon(col, "ShieldFill", outer, 0.01, pal["emerald_deep"])
    add_loop_ring(col, "ShieldStroke", outer, inner, 0.02, pal["emerald"])
    add_checkmark(col, "ShieldCheck", 0.0, 0.0, 0.62, 0.068, 0.03, pal["white"])


def build_scope_icon(col: bpy.types.Collection, pal: dict[str, bpy.types.Material]) -> None:
    add_annulus(col, "ScopeRing", 0.0, 0.0, 0.70, 0.56, 0.01, pal["slate_hi"])
    add_capsule(col, "TickTop", 0.0, 0.42, 0.0, 0.84, 0.062, 0.02, pal["slate_hi"])
    add_capsule(col, "TickBot", 0.0, -0.84, 0.0, -0.42, 0.062, 0.02, pal["slate_hi"])
    add_capsule(col, "TickLeft", -0.84, 0.0, -0.42, 0.0, 0.062, 0.02, pal["slate_hi"])
    add_capsule(col, "TickRight", 0.42, 0.0, 0.84, 0.0, 0.062, 0.02, pal["slate_hi"])
    add_disk(col, "ScopeDot", 0.0, 0.0, 0.21, 0.03, pal["emerald"])


def build_rules_brackets_icon(col: bpy.types.Collection, pal: dict[str, bpy.types.Material]) -> None:
    # Crisp 2D corner rule brackets + active emerald center bar
    r = 0.068
    for idx, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        cx, cy = sx * 0.68, sy * 0.68
        add_capsule(col, f"BrkH{idx}", cx, cy, sx * 0.26, cy, r, 0.02, pal["slate_hi"])
        add_capsule(col, f"BrkV{idx}", cx, cy, cx, sy * 0.26, r, 0.021, pal["slate_hi"])
    add_capsule(col, "CenterRule", -0.30, 0.0, 0.30, 0.0, 0.09, 0.03, pal["emerald"])


def build_log_icon(col: bpy.types.Collection, pal: dict[str, bpy.types.Material]) -> None:
    rows = [
        (0.46, pal["emerald"], pal["slate_hi"], 0.68),
        (0.0, pal["emerald"], pal["silver"], 0.50),
        (-0.46, pal["amber"], pal["silver"], 0.62),
    ]
    for idx, (y, dot_mat, bar_mat, end_x) in enumerate(rows):
        add_disk(col, f"LogDot{idx}", -0.62, y, 0.135, 0.02, dot_mat)
        add_capsule(col, f"LogBar{idx}", -0.28, y, end_x, y, 0.08, 0.02, bar_mat)


def build_settings_icon(col: bpy.types.Collection, pal: dict[str, bpy.types.Material]) -> None:
    # Two clean 2D horizontal fader sliders
    sliders = [
        (0.36, 0.24),
        (-0.36, -0.22),
    ]
    for idx, (y, knob_x) in enumerate(sliders):
        add_capsule(col, f"TrackBg{idx}", -0.74, y, 0.74, y, 0.075, 0.01, pal["track_off"])
        add_capsule(col, f"TrackFill{idx}", -0.74, y, knob_x, y, 0.075, 0.015, pal["emerald"])
        add_disk(col, f"KnobOuter{idx}", knob_x, y, 0.23, 0.025, pal["white"])
        add_disk(col, f"KnobInner{idx}", knob_x, y, 0.095, 0.03, pal["obsidian"])


def build_pause_icon(col: bpy.types.Collection, pal: dict[str, bpy.types.Material]) -> None:
    add_disk(col, "PauseHalo", 0.0, 0.0, 0.84, 0.00, pal["amber_deep"])
    add_annulus(col, "PauseRing", 0.0, 0.0, 0.80, 0.66, 0.01, pal["amber"])
    add_capsule(col, "PauseLeft", -0.21, -0.30, -0.21, 0.30, 0.088, 0.02, pal["amber"])
    add_capsule(col, "PauseRight", 0.21, -0.30, 0.21, 0.30, 0.088, 0.02, pal["amber"])


def build_lamp_icon(
    col: bpy.types.Collection,
    pal: dict[str, bpy.types.Material],
    state: str,
) -> None:
    halo_mat, core_mat = {
        "armed": (pal["emerald_deep"], pal["emerald"]),
        "idle": (pal["track_off"], pal["muted"]),
        "blocked": (pal["amber_deep"], pal["amber"]),
    }[state]
    add_disk(col, "LampHalo", 0.0, 0.0, 0.84, 0.01, halo_mat)
    add_disk(col, "LampCore", 0.0, 0.0, 0.50, 0.02, core_mat)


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

    # 1. Master flat 2D project icon across manifest & documentation sizes
    build_master_app_icon(icon_col, pal)
    for px in (256, 128, 48, 32, 16):
        render_png(scene, os.path.join(OUT_DIR, f"icon-{px}.png"), px)

    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLEND_DIR, "studio_icons.blend"))

    # 2. In-app flat 2D UI icons at 128x128 RGBA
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

    print(f"Rendered {5 + len(jobs)} flat 2D icons into {OUT_DIR}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
