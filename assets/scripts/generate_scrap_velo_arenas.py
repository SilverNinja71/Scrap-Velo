#!/usr/bin/env python3
"""
Scrap-Velo (Titan Swing) — Section 3.2 Greybox Arena Generator (Blender 5.3)

Reads canonical coordinates and trigger specifications from:
    ../Data/arena_layouts.json

Generates clean, color-coded matte PBR greybox .glb scenes for:
    - orbital_scrapyard_greybox.glb
    - magnetic_turbine_towers_greybox.glb
    - gauntlet_time_trial_greybox.glb

Coordinate Convention:
    arena_layouts.json uses right-handed Y-up meters [x, y, z].
    This script maps [x, y, z] -> Blender Z-up (x, -z, y) and exports with
    glTF export_yup=True so exported GLB coordinates match arena_layouts.json 1:1.

Usage:
    /Applications/Blender.app/Contents/MacOS/Blender --background --python \
        "generate_scrap_velo_arenas.py"
"""

import json
import math
import os
import sys

import bpy
import bmesh
from mathutils import Euler, Matrix, Vector


SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ASSETS_DIR = os.path.dirname(SCRIPT_DIR)
DATA_PATH = os.path.join(ASSETS_DIR, "Data", "arena_layouts.json")
MODELS_DIR = os.path.join(ASSETS_DIR, "Models")


def hex_to_linear_rgba(hex_str: str, alpha: float = 1.0) -> tuple:
    """Convert #RRGGBB hex string (sRGB) into linear RGBA tuple for Blender."""
    h = hex_str.lstrip("#")
    sr = int(h[0:2], 16) / 255.0
    sg = int(h[2:4], 16) / 255.0
    sb = int(h[4:6], 16) / 255.0

    def srgb_to_lin(c: float) -> float:
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return (srgb_to_lin(sr), srgb_to_lin(sg), srgb_to_lin(sb), alpha)


def game_to_blender_pos(pos: list) -> Vector:
    """Map right-handed Y-up [x, y, z] -> Blender Z-up Vector(x, -z, y)."""
    return Vector((float(pos[0]), -float(pos[2]), float(pos[1])))


def game_to_blender_rot(rot_deg: list) -> Euler:
    """Map Y-up Euler degrees [rx, ry, rz] -> Blender Z-up Euler radians."""
    rx = math.radians(float(rot_deg[0]))
    ry = math.radians(float(rot_deg[1]))
    rz = math.radians(float(rot_deg[2]))
    return Euler((rx, -rz, ry), "XYZ")


def clear_scene() -> None:
    """Reset the Blender scene cleanly between arena exports."""
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_matte_material(
    name: str,
    hex_color: str,
    roughness: float = 0.80,
    metallic: float = 0.15,
    emission_strength: float = 0.0,
    alpha: float = 1.0,
) -> bpy.types.Material:
    """Create a clean matte Principled BSDF PBR material using canonical hex."""
    mat = bpy.data.materials.new(name=name)
    if bpy.app.version < (5, 0, 0):
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    rgba = hex_to_linear_rgba(hex_color, alpha=alpha)
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = rgba
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
    return mat


def create_material_palette(palette_hex: dict) -> dict:
    """Build all canonical greybox materials for the current scene."""
    return {
        "industrial_steel": make_matte_material(
            "MAT_IndustrialSteel",
            palette_hex["industrial_steel"],
            roughness=0.82,
            metallic=0.25,
        ),
        "matte_charcoal": make_matte_material(
            "MAT_MatteCharcoal",
            palette_hex["matte_charcoal"],
            roughness=0.80,
            metallic=0.20,
        ),
        "cobalt_anchor": make_matte_material(
            "MAT_CobaltGrappleAnchor",
            palette_hex["cobalt_blue"],
            roughness=0.60,
            metallic=0.20,
            emission_strength=0.45,
        ),
        "cobalt_rail": make_matte_material(
            "MAT_CobaltGrindRail",
            palette_hex["cobalt_blue"],
            roughness=0.55,
            metallic=0.35,
            emission_strength=0.35,
        ),
        "safety_orange_barrier": make_matte_material(
            "MAT_SafetyOrangeDestructible",
            palette_hex["safety_orange"],
            roughness=0.72,
            metallic=0.10,
            emission_strength=0.15,
        ),
        "safety_orange_forge": make_matte_material(
            "MAT_SafetyOrangeForgeVent",
            palette_hex["safety_orange"],
            roughness=0.60,
            metallic=0.15,
            emission_strength=0.85,
        ),
        "thruster_cyan_coolant": make_matte_material(
            "MAT_ThrusterCyanCoolant",
            palette_hex["thruster_cyan"],
            roughness=0.35,
            metallic=0.05,
            emission_strength=0.65,
            alpha=0.72,
        ),
        "stark_white_marker": make_matte_material(
            "MAT_StarkWhiteObjective",
            palette_hex["stark_white"],
            roughness=0.75,
            metallic=0.05,
            emission_strength=0.35,
        ),
    }


def get_or_create_collection(name: str) -> bpy.types.Collection:
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


def link_mesh_object(
    name: str,
    bm: bmesh.types.BMesh,
    material: bpy.types.Material,
    collection: bpy.types.Collection,
    location: Vector = Vector((0.0, 0.0, 0.0)),
    rotation: Euler = Euler((0.0, 0.0, 0.0), "XYZ"),
) -> bpy.types.Object:
    """Finalize a BMesh into a Blender Object linked to the target collection."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    obj.rotation_euler = rotation
    if material is not None:
        obj.data.materials.append(material)
    collection.objects.link(obj)
    return obj


def add_box(
    name: str,
    pos_game: list,
    size_game: list,
    rot_deg_game: list,
    material: bpy.types.Material,
    collection: bpy.types.Collection,
) -> bpy.types.Object:
    bm = bmesh.new()
    # Size in game [sx, sy, sz] -> Blender [sx, sz, sy]
    sx, sy, sz = float(size_game[0]), float(size_game[1]), float(size_game[2])
    scale_mat = Matrix.Diagonal((sx, sz, sy, 1.0))
    bmesh.ops.create_cube(bm, size=1.0, matrix=scale_mat)
    return link_mesh_object(
        name,
        bm,
        material,
        collection,
        location=game_to_blender_pos(pos_game),
        rotation=game_to_blender_rot(rot_deg_game),
    )


def add_cylinder(
    name: str,
    pos_game: list,
    radius: float,
    height: float,
    material: bpy.types.Material,
    collection: bpy.types.Collection,
    segments: int = 32,
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=float(radius),
        radius2=float(radius),
        depth=float(height),
    )
    return link_mesh_object(
        name,
        bm,
        material,
        collection,
        location=game_to_blender_pos(pos_game),
    )


def add_sphere(
    name: str,
    pos_game: list,
    radius: float,
    material: bpy.types.Material,
    collection: bpy.types.Collection,
    subdivisions: int = 2,
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=float(radius))
    return link_mesh_object(
        name,
        bm,
        material,
        collection,
        location=game_to_blender_pos(pos_game),
    )


def add_torus(
    name: str,
    pos_game: list,
    major_radius: float,
    minor_radius: float,
    material: bpy.types.Material,
    collection: bpy.types.Collection,
    major_segs: int = 36,
    minor_segs: int = 12,
    normal_game: list = None,
) -> bpy.types.Object:
    """Create a procedural torus oriented either horizontally (default +Y normal) or along normal_game."""
    bm = bmesh.new()
    rings = []
    for i in range(major_segs):
        theta = 2.0 * math.pi * i / major_segs
        cos_t, sin_t = math.cos(theta), math.sin(theta)
        ring = []
        for j in range(minor_segs):
            phi = 2.0 * math.pi * j / minor_segs
            r = major_radius + minor_radius * math.cos(phi)
            x = r * cos_t
            y = r * sin_t
            z = minor_radius * math.sin(phi)
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)

    for i in range(major_segs):
        next_i = (i + 1) % major_segs
        for j in range(minor_segs):
            next_j = (j + 1) % minor_segs
            bm.faces.new(
                (rings[i][j], rings[next_i][j], rings[next_i][next_j], rings[i][next_j])
            )

    rot = Euler((0.0, 0.0, 0.0), "XYZ")
    if normal_game is not None:
        target_normal = game_to_blender_pos(normal_game)
        if target_normal.length > 1e-5:
            target_normal.normalize()
            quat = Vector((0.0, 0.0, 1.0)).rotation_difference(target_normal)
            rot = quat.to_euler("XYZ")

    return link_mesh_object(
        name,
        bm,
        material,
        collection,
        location=game_to_blender_pos(pos_game),
        rotation=rot,
    )


def catmull_rom_sample(points: list, samples_per_segment: int = 6) -> list:
    """Smoothly interpolate spline control points via centripetal Catmull-Rom."""
    pts = [Vector(p) for p in points]
    if len(pts) < 2:
        return pts
    padded = [pts[0] + (pts[0] - pts[1])] + pts + [pts[-1] + (pts[-1] - pts[-2])]
    out = []
    for i in range(1, len(padded) - 2):
        p0, p1, p2, p3 = padded[i - 1], padded[i], padded[i + 1], padded[i + 2]
        steps = samples_per_segment if i < len(padded) - 3 else samples_per_segment + 1
        for s in range(steps):
            t = s / float(samples_per_segment)
            t2 = t * t
            t3 = t2 * t
            pt = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            out.append(pt)
    return out


def add_spline_rail(
    name: str,
    control_points_game: list,
    tube_radius: float,
    material: bpy.types.Material,
    collection: bpy.types.Collection,
    radial_segs: int = 10,
) -> bpy.types.Object:
    """Sweep a circular cross-section along smoothed Blender-space spline points."""
    b_pts = [game_to_blender_pos(p) for p in control_points_game]
    sampled = catmull_rom_sample(b_pts, samples_per_segment=6)
    bm = bmesh.new()
    rings = []

    for idx, pt in enumerate(sampled):
        if idx == 0:
            tangent = (sampled[1] - sampled[0]).normalized()
        elif idx == len(sampled) - 1:
            tangent = (sampled[-1] - sampled[-2]).normalized()
        else:
            tangent = (sampled[idx + 1] - sampled[idx - 1]).normalized()

        up = Vector((0.0, 0.0, 1.0))
        if abs(tangent.dot(up)) > 0.95:
            up = Vector((1.0, 0.0, 0.0))
        side = tangent.cross(up).normalized()
        binorm = side.cross(tangent).normalized()

        ring = []
        for s in range(radial_segs):
            ang = 2.0 * math.pi * s / radial_segs
            offset = (side * math.cos(ang) + binorm * math.sin(ang)) * float(tube_radius)
            ring.append(bm.verts.new(pt + offset))
        rings.append(ring)

    for i in range(len(rings) - 1):
        for s in range(radial_segs):
            ns = (s + 1) % radial_segs
            bm.faces.new((rings[i][s], rings[i + 1][s], rings[i + 1][ns], rings[i][ns]))

    # Cap ends
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])

    return link_mesh_object(name, bm, material, collection)


def build_arena(arena_key: str, arena_data: dict, palette_hex: dict) -> str:
    """Build all greybox collections/meshes for one arena and export as .glb."""
    clear_scene()
    mats = create_material_palette(palette_hex)

    col_platforms = get_or_create_collection("01_Platforms_Structure")
    col_anchors = get_or_create_collection("02_Grapple_Anchors")
    col_rails = get_or_create_collection("03_Magnetic_Grind_Rails")
    col_hazards = get_or_create_collection("04_Thermal_Hazards")
    col_barriers = get_or_create_collection("05_Destructible_Barriers")
    col_objectives = get_or_create_collection("06_Spawns_And_Objectives")

    # 1. Platforms & Structural Geometry
    for p in arena_data.get("platforms", []):
        shape = p["shape"]
        mat = mats.get(p.get("material", "industrial_steel"), mats["industrial_steel"])
        if shape == "box":
            add_box(p["id"], p["position"], p["size"], p.get("rotation_deg", [0, 0, 0]), mat, col_platforms)
        elif shape == "cylinder":
            add_cylinder(p["id"], p["position"], p["radius_m"], p["height_m"], mat, col_platforms)
        elif shape == "torus":
            add_torus(p["id"], p["position"], p["major_radius_m"], p["minor_radius_m"], mat, col_platforms)

    # 2. Grapple Anchors (Cobalt Blue sphere + magnetic collar ring)
    for a in arena_data.get("grapple_anchors", []):
        r = float(a.get("radius_m", 1.1))
        add_sphere(a["id"], a["position"], r, mats["cobalt_anchor"], col_anchors, subdivisions=2)
        add_torus(
            a["id"] + "_collar",
            a["position"],
            r * 1.45,
            r * 0.22,
            mats["cobalt_anchor"],
            col_anchors,
            major_segs=20,
            minor_segs=8,
        )

    # 3. Magnetic Grind Rails (Cobalt Blue swept splines)
    for rail in arena_data.get("grind_rails", []):
        add_spline_rail(
            rail["id"],
            rail["control_points"],
            rail.get("tube_radius_m", 0.5),
            mats["cobalt_rail"],
            col_rails,
        )

    # 4a. Molten Forge Vents (Safety Orange base nozzle + updraft column volume)
    for v in arena_data.get("molten_forge_vents", []):
        add_cylinder(
            v["id"] + "_nozzle",
            v["position"],
            v["radius_m"] * 1.15,
            1.4,
            mats["matte_charcoal"],
            col_hazards,
            segments=24,
        )
        add_cylinder(
            v["id"] + "_plume",
            v["trigger_center"],
            v["radius_m"],
            v["column_height_m"],
            mats["safety_orange_forge"],
            col_hazards,
            segments=24,
        )

    # 4b. Coolant Waterfalls (Thruster Cyan columns/curtains)
    for cw in arena_data.get("coolant_waterfalls", []):
        shape = cw.get("shape", "box")
        if shape == "cylinder":
            add_cylinder(
                cw["id"],
                cw["position"],
                cw["radius_m"],
                cw["height_m"],
                mats["thruster_cyan_coolant"],
                col_hazards,
                segments=24,
            )
        else:
            add_box(
                cw["id"],
                cw["position"],
                cw["size"],
                cw.get("rotation_deg", [0, 0, 0]),
                mats["thruster_cyan_coolant"],
                col_hazards,
            )

    # 5. Destructible Barriers (Safety Orange panels)
    for b in arena_data.get("destructible_barriers", []):
        add_box(
            b["id"],
            b["position"],
            b["size"],
            b.get("rotation_deg", [0, 0, 0]),
            mats["safety_orange_barrier"],
            col_barriers,
        )

    # 6a. Spawn Pads (Stark White discs)
    for sp in arena_data.get("spawn_points", []):
        pad_pos = [sp["position"][0], sp["position"][1] - 1.2, sp["position"][2]]
        add_cylinder(sp["id"], pad_pos, 2.2, 0.4, mats["stark_white_marker"], col_objectives, segments=20)

    # 6b. King of the Reactor Waypoint Rings (Orbital Scrapyard)
    for wp in arena_data.get("reactor_zone_waypoints", []):
        add_torus(
            wp["id"],
            wp["position"],
            wp["zone_radius_m"],
            0.35,
            mats["stark_white_marker"],
            col_objectives,
            major_segs=32,
            minor_segs=8,
        )

    # 6c. Core Dunk Center Battery Pedestal + Goals (Magnetic Turbine Towers)
    core_dunk = arena_data.get("core_dunk")
    if core_dunk:
        bat = core_dunk["center_battery_spawn"]
        add_sphere(
            "core_dunk_battery_spawn",
            bat["position"],
            bat["battery_radius_m"],
            mats["stark_white_marker"],
            col_objectives,
            subdivisions=2,
        )
        for goal in core_dunk["goals"]:
            add_torus(
                goal["id"],
                goal["position"],
                goal["ring_radius_m"],
                0.55,
                mats["stark_white_marker"],
                col_objectives,
                major_segs=32,
                minor_segs=10,
                normal_game=goal["facing_normal"],
            )

    # 6d. Gauntlet Sequential Checkpoints (Stark White Rings)
    for cp in arena_data.get("checkpoints", []):
        add_torus(
            cp["id"],
            cp["position"],
            cp["gate_radius_m"],
            0.45,
            mats["stark_white_marker"],
            col_objectives,
            major_segs=32,
            minor_segs=10,
            normal_game=cp.get("facing_normal", [-1.0, 0.0, 0.0]),
        )

    os.makedirs(MODELS_DIR, exist_ok=True)
    out_filename = os.path.basename(arena_data["greybox_glb"])
    out_path = os.path.join(MODELS_DIR, out_filename)

    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print(f"[Scrap-Velo] Exported {arena_key} -> {out_path} ({len(bpy.data.objects)} objects)")
    return out_path


def main() -> int:
    if not os.path.exists(DATA_PATH):
        print(f"ERROR: Could not find {DATA_PATH}", file=sys.stderr)
        return 1

    with open(DATA_PATH, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    palette_hex = manifest["canonical_palette"]
    arenas = manifest["arenas"]

    exported = []
    for key in ["orbital_scrapyard", "magnetic_turbine_towers", "gauntlet_time_trial"]:
        if key not in arenas:
            print(f"ERROR: Missing arena '{key}' in {DATA_PATH}", file=sys.stderr)
            return 1
        out_path = build_arena(key, arenas[key], palette_hex)
        exported.append(out_path)

    print(f"[Scrap-Velo] Successfully generated {len(exported)} greybox GLB arenas.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
