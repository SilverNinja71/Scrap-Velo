"""
Scrap-Velo (Titan Swing) — Zero-Rig Procedural Bot & Modular Damage Generator
Blender 5.3+ headless Python script.

Generates stylized, low-poly, game-ready zero-rig rigid-body 3D models for all three
Scrap-Velo chassis archetypes (Valkyrie, Strider, Anvil) plus their distinct Kinetic
Maces and 7 detachable modular armor plates per bot (50%, 100%, 150%+ Instability).

Outputs:
  - Assets/Models/valkyrie.glb
  - Assets/Models/strider.glb
  - Assets/Models/anvil.glb
  - Assets/Models/scrap_velo_bots.blend

Coordinate Conventions:
  - Blender World: +Z Up, -Y Forward, +X Character Left, -X Character Right, 1 unit = 1 meter.
  - Feet soles rest at Z = 0.000m.
  - glTF 2.0 Export (export_yup=True): +Y Up, +Z Forward, +X Character Left, -X Character Right.

Usage:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python \
    "/Users/lin/Documents/Obsidian Vault/Game Development/Open Game 100 grand 2026/Scrap Velo/Assets/Scripts/generate_scrap_velo_bots.py"
"""

import json
import math
import os
import struct
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector


# =============================================================================
# 1. CANONICAL PALETTE, CONSTANTS & PATHS
# =============================================================================

SCRIPT_DIR = Path(__file__).resolve().parent
MODELS_DIR = SCRIPT_DIR.parent / "Models"
MODELS_DIR.mkdir(parents=True, exist_ok=True)

PALETTE_HEX = {
    "safety_orange": "#FF5A1F",
    "cobalt_blue": "#1B6EF3",
    "stark_white": "#F2F4F8",
    "matte_charcoal": "#242830",
    "industrial_steel": "#3A414C",
    "thruster_cyan": "#00E5FF",
    "thruster_amber": "#FFB000",
    "thruster_red": "#FF2A2A",
}

ARCHETYPE_SPECS = {
    "valkyrie": {
        "display_name": "Valkyrie",
        "root_name": "Valkyrie_Root",
        "target_height": 1.95,
        "glb_filename": "valkyrie.glb",
        "colors": {
            "primary": PALETTE_HEX["safety_orange"],
            "secondary": PALETTE_HEX["stark_white"],
            "frame": PALETTE_HEX["matte_charcoal"],
            "trim": PALETTE_HEX["industrial_steel"],
            "emissive": PALETTE_HEX["thruster_cyan"],
            "thruster": PALETTE_HEX["thruster_cyan"],
        },
        # Proportions (meters, feet at Z = 0.0)
        "leg_spread_x": 0.20,
        "hip_z": 0.90,
        "ankle_z": 0.14,
        "foot_len_y": 0.30,
        "foot_w_x": 0.15,
        "thigh_r": 0.085,
        "shin_r": 0.072,
        "torso_bottom_z": 0.88,
        "torso_top_z": 1.54,
        "torso_w_bottom": 0.34,
        "torso_w_top": 0.56,
        "torso_d_bottom": 0.26,
        "torso_d_top": 0.34,
        "shoulder_x": 0.38,
        "shoulder_z": 1.44,
        "arm_len": 0.62,
        "arm_r": 0.062,
        "neck_z": 1.56,
        "head_w": 0.24,
        "head_d": 0.28,
        "head_h": 0.25,
        "crest_h": 0.14,
        "pauldron_size": (0.24, 0.28, 0.22),
        "pack_w": 0.44,
        "pack_d": 0.24,
        "pack_h": 0.44,
        "nozzle_r_top": 0.068,
        "nozzle_r_bot": 0.095,
        "nozzle_h": 0.20,
        "mace_radius": 0.18,
        "mace_style": "razor_flail",
    },
    "strider": {
        "display_name": "Strider",
        "root_name": "Strider_Root",
        "target_height": 2.15,
        "glb_filename": "strider.glb",
        "colors": {
            "primary": PALETTE_HEX["cobalt_blue"],
            "secondary": PALETTE_HEX["stark_white"],
            "frame": PALETTE_HEX["matte_charcoal"],
            "trim": PALETTE_HEX["industrial_steel"],
            "emissive": PALETTE_HEX["thruster_amber"],
            "thruster": PALETTE_HEX["thruster_cyan"],
        },
        "leg_spread_x": 0.24,
        "hip_z": 0.98,
        "ankle_z": 0.16,
        "foot_len_y": 0.34,
        "foot_w_x": 0.19,
        "thigh_r": 0.105,
        "shin_r": 0.090,
        "torso_bottom_z": 0.95,
        "torso_top_z": 1.70,
        "torso_w_bottom": 0.42,
        "torso_w_top": 0.66,
        "torso_d_bottom": 0.32,
        "torso_d_top": 0.42,
        "shoulder_x": 0.45,
        "shoulder_z": 1.58,
        "arm_len": 0.68,
        "arm_r": 0.078,
        "neck_z": 1.72,
        "head_w": 0.28,
        "head_d": 0.30,
        "head_h": 0.28,
        "crest_h": 0.15,
        "pauldron_size": (0.28, 0.34, 0.28),
        "pack_w": 0.52,
        "pack_d": 0.28,
        "pack_h": 0.50,
        "nozzle_r_top": 0.082,
        "nozzle_r_bot": 0.112,
        "nozzle_h": 0.22,
        "mace_radius": 0.22,
        "mace_style": "mag_hammer",
    },
    "anvil": {
        "display_name": "Anvil",
        "root_name": "Anvil_Root",
        "target_height": 2.40,
        "glb_filename": "anvil.glb",
        "colors": {
            "primary": PALETTE_HEX["matte_charcoal"],
            "secondary": PALETTE_HEX["industrial_steel"],
            "frame": PALETTE_HEX["matte_charcoal"],
            "trim": PALETTE_HEX["safety_orange"],
            "emissive": PALETTE_HEX["thruster_red"],
            "thruster": PALETTE_HEX["thruster_cyan"],
        },
        "leg_spread_x": 0.31,
        "hip_z": 1.04,
        "ankle_z": 0.19,
        "foot_len_y": 0.42,
        "foot_w_x": 0.26,
        "thigh_r": 0.145,
        "shin_r": 0.130,
        "torso_bottom_z": 1.00,
        "torso_top_z": 1.92,
        "torso_w_bottom": 0.62,
        "torso_w_top": 0.92,
        "torso_d_bottom": 0.48,
        "torso_d_top": 0.60,
        "shoulder_x": 0.62,
        "shoulder_z": 1.76,
        "arm_len": 0.78,
        "arm_r": 0.110,
        "neck_z": 1.92,
        "head_w": 0.34,
        "head_d": 0.34,
        "head_h": 0.30,
        "crest_h": 0.18,
        "pauldron_size": (0.40, 0.48, 0.40),
        "pack_w": 0.74,
        "pack_d": 0.38,
        "pack_h": 0.66,
        "nozzle_r_top": 0.115,
        "nozzle_r_bot": 0.155,
        "nozzle_h": 0.28,
        "mace_radius": 0.30,
        "mace_style": "siege_breaker",
    },
}


# =============================================================================
# 2. COLOR & PBR MATERIAL UTILITIES (BLENDER 5.3 SAFE)
# =============================================================================

def srgb_to_linear(channel: float) -> float:
    """Convert a single sRGB channel [0, 1] to linear RGB for Blender/glTF PBR."""
    if channel <= 0.04045:
        return channel / 12.92
    return ((channel + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_code: str, alpha: float = 1.0) -> Tuple[float, float, float, float]:
    """Convert '#RRGGBB' sRGB hex color to linear RGBA tuple."""
    h = hex_code.lstrip("#")
    r = srgb_to_linear(int(h[0:2], 16) / 255.0)
    g = srgb_to_linear(int(h[2:4], 16) / 255.0)
    b = srgb_to_linear(int(h[4:6], 16) / 255.0)
    return (r, g, b, alpha)


def set_bsdf_input(bsdf: bpy.types.Node, name: str, value) -> None:
    """Safely assign a Principled BSDF socket by name if present."""
    sock = bsdf.inputs.get(name)
    if sock is not None:
        sock.default_value = value


def make_pbr_material(
    name: str,
    hex_color: str,
    roughness: float = 0.80,
    metallic: float = 0.10,
    emission_hex: Optional[str] = None,
    emission_strength: float = 0.0,
) -> bpy.types.Material:
    """Create a Blender 5.3 compatible matte/emissive Principled BSDF material."""
    mat = bpy.data.materials.new(name=name)
    if mat.node_tree is None:
        mat.use_nodes = True

    nodes = mat.node_tree.nodes
    bsdf = nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nodes.new(type="ShaderNodeBsdfPrincipled")
        output = nodes.get("Material Output") or nodes.new(type="ShaderNodeOutputMaterial")
        mat.node_tree.links.new(bsdf.outputs["BSDF"], output.inputs["Surface"])

    rgba = hex_to_linear_rgba(hex_color)
    set_bsdf_input(bsdf, "Base Color", rgba)
    set_bsdf_input(bsdf, "Roughness", roughness)
    set_bsdf_input(bsdf, "Metallic", metallic)
    set_bsdf_input(bsdf, "Specular IOR Level", 0.35)

    if emission_hex and emission_strength > 0.0:
        set_bsdf_input(bsdf, "Emission Color", hex_to_linear_rgba(emission_hex))
        set_bsdf_input(bsdf, "Emission Strength", emission_strength)
    else:
        set_bsdf_input(bsdf, "Emission Color", (0.0, 0.0, 0.0, 1.0))
        set_bsdf_input(bsdf, "Emission Strength", 0.0)

    # Viewport display color for clean Blender solid/workbench preview
    mat.diffuse_color = rgba
    return mat


def build_archetype_materials(archetype_key: str, spec: dict) -> Dict[str, bpy.types.Material]:
    """Create the shared matte PBR material slots for an archetype."""
    tag = spec["display_name"]
    colors = spec["colors"]
    is_anvil = archetype_key == "anvil"

    return {
        "primary": make_pbr_material(
            f"Mat_{tag}_Primary",
            colors["primary"],
            roughness=0.80,
            metallic=0.20 if is_anvil else 0.08,
        ),
        "secondary": make_pbr_material(
            f"Mat_{tag}_Secondary",
            colors["secondary"],
            roughness=0.80,
            metallic=0.28 if is_anvil else 0.06,
        ),
        "frame": make_pbr_material(
            f"Mat_{tag}_Frame",
            colors["frame"],
            roughness=0.82,
            metallic=0.30,
        ),
        "trim": make_pbr_material(
            f"Mat_{tag}_Trim",
            colors["trim"],
            roughness=0.78,
            metallic=0.10 if is_anvil else 0.32,
        ),
        "emissive": make_pbr_material(
            f"Mat_{tag}_VisorCore",
            colors["emissive"],
            roughness=0.25,
            metallic=0.0,
            emission_hex=colors["emissive"],
            emission_strength=4.5,
        ),
        "thruster": make_pbr_material(
            f"Mat_{tag}_ThrusterGlow",
            colors["thruster"],
            roughness=0.20,
            metallic=0.0,
            emission_hex=colors["thruster"],
            emission_strength=5.5,
        ),
    }


# =============================================================================
# 3. BMESH HARD-SURFACE PRIMITIVE BUILDERS
# =============================================================================

def add_beveled_box(
    bm: bmesh.types.BMesh,
    size: Tuple[float, float, float],
    center: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot_deg: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    taper_top: Tuple[float, float] = (1.0, 1.0),
    bevel: float = 0.015,
    bevel_segments: int = 1,
    mat_idx: int = 0,
) -> List[bmesh.types.BMFace]:
    """Add a chamfered, optionally tapered hard-surface box into bm."""
    sx, sy, sz = size
    ret = bmesh.ops.create_cube(bm, size=1.0)
    verts = ret["verts"]

    for v in verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= sz
        if v.co.z > 0.0:
            v.co.x *= taper_top[0]
            v.co.y *= taper_top[1]

    # Collect edges belonging strictly to these new vertices
    vert_set = set(verts)
    edges = [e for e in bm.edges if e.verts[0] in vert_set and e.verts[1] in vert_set]

    if bevel > 0.0:
        max_bevel = min(sx, sy, sz) * 0.24
        width = min(bevel, max_bevel)
        bevel_res = bmesh.ops.bevel(
            bm,
            geom=edges,
            offset=width,
            offset_type="OFFSET",
            segments=bevel_segments,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
        vert_set.update(bevel_res.get("verts", []))

    live_verts = [v for v in vert_set if v.is_valid]
    live_set = set(live_verts)
    rot_mat = Euler([math.radians(a) for a in rot_deg], "XYZ").to_matrix().to_4x4()
    trans_mat = Matrix.Translation(Vector(center))
    xform = trans_mat @ rot_mat
    bmesh.ops.transform(bm, matrix=xform, verts=live_verts)

    faces = [f for f in bm.faces if f.is_valid and all(v in live_set for v in f.verts)]
    for f in faces:
        f.material_index = mat_idx
    return faces


def add_prism(
    bm: bmesh.types.BMesh,
    radius_bottom: float,
    radius_top: float,
    height: float,
    segments: int = 8,
    center: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot_deg: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.008,
    mat_idx: int = 0,
) -> List[bmesh.types.BMFace]:
    """Add a hard-surface hexagonal/octagonal cylinder or frustum into bm."""
    ret = bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius_bottom,
        radius2=radius_top,
        depth=height,
    )
    verts = ret["verts"]
    vert_set = set(verts)

    if bevel > 0.0:
        cap_edges = [
            e
            for e in bm.edges
            if e.verts[0] in vert_set
            and e.verts[1] in vert_set
            and abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-4
        ]
        max_b = min(radius_bottom, radius_top, height) * 0.20
        if cap_edges and max_b > 1e-4:
            bevel_res = bmesh.ops.bevel(
                bm,
                geom=cap_edges,
                offset=min(bevel, max_b),
                offset_type="OFFSET",
                segments=1,
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
            )
            vert_set.update(bevel_res.get("verts", []))

    live_verts = [v for v in vert_set if v.is_valid]
    live_set = set(live_verts)
    rot_mat = Euler([math.radians(a) for a in rot_deg], "XYZ").to_matrix().to_4x4()
    trans_mat = Matrix.Translation(Vector(center))
    bmesh.ops.transform(bm, matrix=trans_mat @ rot_mat, verts=live_verts)

    faces = [f for f in bm.faces if f.is_valid and all(v in live_set for v in f.verts)]
    for f in faces:
        f.material_index = mat_idx
    return faces


def add_icosphere(
    bm: bmesh.types.BMesh,
    radius: float,
    subdivisions: int = 2,
    center: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    scale: Tuple[float, float, float] = (1.0, 1.0, 1.0),
    mat_idx: int = 0,
) -> List[bmesh.types.BMFace]:
    """Add a faceted stylized sphere/polyhedron into bm."""
    ret = bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=radius)
    verts = ret["verts"]
    vert_set = set(verts)
    for v in verts:
        v.co.x *= scale[0]
        v.co.y *= scale[1]
        v.co.z *= scale[2]
        v.co += Vector(center)

    faces = [f for f in bm.faces if all(v in vert_set for v in f.verts)]
    for f in faces:
        f.material_index = mat_idx
    return faces


def generate_box_uvs(bm: bmesh.types.BMesh, scale: float = 1.0) -> None:
    """Assign clean deterministic triplanar/box-projected UVs so every GLB has valid TEXCOORD_0."""
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * scale, co.y * scale
            elif ax >= ay and ax >= az:
                u, v = co.y * scale, co.z * scale
            else:
                u, v = co.x * scale, co.z * scale
            loop[uv_layer].uv = (u * 0.5 + 0.5, v * 0.5 + 0.5)


def finalize_mesh_object(
    name: str,
    bm: bmesh.types.BMesh,
    materials: List[bpy.types.Material],
    collection: bpy.types.Collection,
    parent: Optional[bpy.types.Object] = None,
    world_origin: Optional[Vector] = None,
    center_origin_to_geometry: bool = False,
    extras: Optional[dict] = None,
) -> bpy.types.Object:
    """
    Convert a bmesh (authored in bot world coordinates) into a clean Blender Mesh Object.

    - If center_origin_to_geometry is True, shifts mesh vertices so the object's origin
      is at the exact bounding-box center of its own geometry (required for detachable
      modular armor plates so physics engines launch them around their true center of mass).
    - Otherwise uses world_origin as the object's pivot (e.g. shoulder/hip/neck joint).
    - Keeps all transforms normalized (scale = 1, rotation = 0) and normals outward.
    """
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()

    if center_origin_to_geometry:
        xs = [v.co.x for v in bm.verts]
        ys = [v.co.y for v in bm.verts]
        zs = [v.co.z for v in bm.verts]
        pivot_world = Vector(((min(xs) + max(xs)) * 0.5, (min(ys) + max(ys)) * 0.5, (min(zs) + max(zs)) * 0.5))
    elif world_origin is not None:
        pivot_world = world_origin.copy()
    else:
        pivot_world = Vector((0.0, 0.0, 0.0))

    # Shift local mesh coordinates relative to pivot_world
    if pivot_world.length > 1e-8:
        bmesh.ops.translate(bm, verts=bm.verts, vec=-pivot_world)

    bm.normal_update()
    generate_box_uvs(bm, scale=1.0)

    mesh = bpy.data.meshes.new(name=f"{name}_Mesh")
    bm.to_mesh(mesh)
    bm.free()

    # Crisp stylized hard-surface shading (flat faceted look with chamfered bevels)
    mesh.polygons.foreach_set("use_smooth", [False] * len(mesh.polygons))
    mesh.update()

    for mat in materials:
        mesh.materials.append(mat)

    obj = bpy.data.objects.new(name=name, object_data=mesh)
    collection.objects.link(obj)

    if parent is not None:
        obj.parent = parent
        # Compute local translation relative to parent's world position
        parent_world = get_world_translation(parent)
        obj.location = pivot_world - parent_world
    else:
        obj.location = pivot_world

    obj.rotation_euler = (0.0, 0.0, 0.0)
    obj.scale = (1.0, 1.0, 1.0)

    if extras:
        for k, v in extras.items():
            obj[k] = v

    return obj


def get_world_translation(obj: bpy.types.Object) -> Vector:
    """Compute cumulative translation of an unrotated parent chain cleanly without depsgraph lag."""
    pos = obj.location.copy()
    p = obj.parent
    while p is not None:
        pos += p.location
        p = p.parent
    return pos


# =============================================================================
# 4. MODULAR BOT ARCHETYPE BUILDER
# =============================================================================

def build_bot(
    archetype_key: str,
    collection: bpy.types.Collection,
    name_prefix: str = "",
    world_offset: Vector = Vector((0.0, 0.0, 0.0)),
) -> Tuple[bpy.types.Object, List[bpy.types.Object]]:
    """
    Build a complete zero-rig rigid-body bot hierarchy with all 22 canonical nodes.

    Material indices used in every mesh:
      0 = primary   (hull main paint)
      1 = secondary (contrast armor plates)
      2 = frame     (dark charcoal struts/joints)
      3 = trim      (steel/hazard accent)
      4 = emissive  (visor & reactor core glow)
      5 = thruster  (exhaust nozzle inner glow, driven by Heat %)
    """
    spec = ARCHETYPE_SPECS[archetype_key]
    mats_dict = build_archetype_materials(archetype_key, spec)
    mat_list = [
        mats_dict["primary"],    # 0
        mats_dict["secondary"],  # 1
        mats_dict["frame"],      # 2
        mats_dict["trim"],       # 3
        mats_dict["emissive"],   # 4
        mats_dict["thruster"],   # 5
    ]

    def n(base: str) -> str:
        return f"{name_prefix}{base}" if name_prefix else base

    created: List[bpy.types.Object] = []

    # -------------------------------------------------------------------------
    # 4.1 Root Empty (Feet sit on Z = 0.0, Bot faces -Y)
    # -------------------------------------------------------------------------
    root_obj = bpy.data.objects.new(name=spec["root_name"], object_data=None)
    root_obj.empty_display_type = "ARROWS"
    root_obj.empty_display_size = 0.35
    root_obj.location = Vector((0.0, 0.0, 0.0))
    root_obj["archetype"] = archetype_key
    root_obj["target_height_m"] = spec["target_height"]
    root_obj["forward_axis_blender"] = "-Y"
    root_obj["forward_axis_gltf"] = "+Z"
    root_obj["rig_type"] = "zero_rig_rigid_body"
    collection.objects.link(root_obj)
    created.append(root_obj)

    # Shorthand dimensions
    tb_z = spec["torso_bottom_z"]
    tt_z = spec["torso_top_z"]
    th = tt_z - tb_z
    t_mid_z = (tb_z + tt_z) * 0.5
    tw_b = spec["torso_w_bottom"]
    tw_t = spec["torso_w_top"]
    td_b = spec["torso_d_bottom"]
    td_t = spec["torso_d_top"]
    sx = spec["shoulder_x"]
    sz = spec["shoulder_z"]
    is_valk = archetype_key == "valkyrie"
    is_anvil = archetype_key == "anvil"

    # -------------------------------------------------------------------------
    # 4.2 Core_Chassis (Pelvis + Central Torso Housing + Collar)
    # -------------------------------------------------------------------------
    bm = bmesh.new()
    # Pelvis block
    add_beveled_box(
        bm,
        size=(tw_b * 1.05, td_b * 0.96, th * 0.24),
        center=(0.0, 0.0, tb_z + th * 0.08),
        taper_top=(1.08, 1.04),
        bevel=0.02,
        mat_idx=2,
    )
    # Center groin armor guard
    add_beveled_box(
        bm,
        size=(tw_b * 0.44, td_b * 1.10, th * 0.24),
        center=(0.0, -td_b * 0.08, tb_z + th * 0.05),
        taper_top=(1.15, 0.95),
        bevel=0.018,
        mat_idx=0 if not is_anvil else 3,
    )
    # Waist core cylinder / abdomen
    add_prism(
        bm,
        radius_bottom=tw_b * 0.38,
        radius_top=tw_b * 0.44,
        height=th * 0.28,
        segments=8,
        center=(0.0, 0.02, tb_z + th * 0.30),
        bevel=0.012,
        mat_idx=2,
    )
    # Upper torso armored cage (recessed slightly at front/back so reactor sits inside)
    add_beveled_box(
        bm,
        size=(tw_t * 0.86, td_t * 0.72, th * 0.56),
        center=(0.0, 0.01, tb_z + th * 0.70),
        taper_top=(1.06, 0.96),
        bevel=0.028,
        mat_idx=0,
    )
    # Side rib armor flanks (high-contrast secondary panels)
    for side in (-1.0, 1.0):
        add_beveled_box(
            bm,
            size=(tw_t * 0.16, td_t * 0.78, th * 0.44),
            center=(side * tw_t * 0.44, 0.0, tb_z + th * 0.68),
            rot_deg=(0.0, side * (-10.0 if is_valk else -5.0), 0.0),
            bevel=0.018,
            mat_idx=1,
        )
    # Armored collar rim
    add_beveled_box(
        bm,
        size=(tw_t * 0.66, td_t * 0.78, 0.09 if is_anvil else 0.065),
        center=(0.0, 0.02, tt_z - 0.01),
        taper_top=(0.86, 0.88),
        bevel=0.016,
        mat_idx=3 if is_anvil else 1,
    )
    # Anvil extra industrial roll-cage bumper bars over collarbone
    if is_anvil:
        for side in (-1.0, 1.0):
            add_beveled_box(
                bm,
                size=(0.14, 0.46, 0.12),
                center=(side * 0.30, 0.02, tt_z + 0.02),
                rot_deg=(6.0, side * -8.0, 0.0),
                bevel=0.02,
                mat_idx=3,
            )

    core_chassis = finalize_mesh_object(
        name=n("Core_Chassis"),
        bm=bm,
        materials=mat_list,
        collection=collection,
        parent=root_obj,
        world_origin=Vector((0.0, 0.0, t_mid_z)),
        extras={"part_role": "core_torso", "detachable": False},
    )
    created.append(core_chassis)

    # -------------------------------------------------------------------------
    # 4.3 Inner_Frame_Struts (Exposed mechanical skeleton under armor plates)
    # -------------------------------------------------------------------------
    bm = bmesh.new()
    # Shoulder axle bar
    add_prism(
        bm,
        radius_bottom=0.055 if is_anvil else 0.042,
        radius_top=0.055 if is_anvil else 0.042,
        height=sx * 2.02,
        segments=8,
        center=(0.0, 0.0, sz),
        rot_deg=(0.0, 90.0, 0.0),
        bevel=0.006,
        mat_idx=2,
    )
    # Hip axle bar
    add_prism(
        bm,
        radius_bottom=0.052 if is_anvil else 0.038,
        radius_top=0.052 if is_anvil else 0.038,
        height=spec["leg_spread_x"] * 2.1,
        segments=8,
        center=(0.0, 0.0, spec["hip_z"]),
        rot_deg=(0.0, 90.0, 0.0),
        bevel=0.006,
        mat_idx=2,
    )
    # Diagonal hydraulic torso struts (visible once ChestPlate / Pauldrons shear off)
    for side in (-1.0, 1.0):
        # Front diagonal rib piston
        add_prism(
            bm,
            radius_bottom=0.026 if not is_anvil else 0.038,
            radius_top=0.022 if not is_anvil else 0.034,
            height=th * 0.56,
            segments=6,
            center=(side * tw_t * 0.26, -td_t * 0.34, t_mid_z + 0.04),
            rot_deg=(0.0, side * 18.0, 0.0),
            bevel=0.004,
            mat_idx=3,
        )
        # Rear spine brace strut
        add_prism(
            bm,
            radius_bottom=0.024 if not is_anvil else 0.036,
            radius_top=0.024 if not is_anvil else 0.036,
            height=th * 0.52,
            segments=6,
            center=(side * tw_t * 0.22, td_t * 0.34, t_mid_z + 0.04),
            rot_deg=(0.0, side * -12.0, 0.0),
            bevel=0.004,
            mat_idx=2,
        )
        # Shoulder ball-joint frame socket
        add_icosphere(
            bm,
            radius=spec["arm_r"] * 1.18,
            subdivisions=1,
            center=(side * sx, 0.0, sz),
            mat_idx=2,
        )
    # Central reactor mounting ring
    add_prism(
        bm,
        radius_bottom=tw_t * 0.24,
        radius_top=tw_t * 0.24,
        height=td_t * 0.88,
        segments=8,
        center=(0.0, 0.0, t_mid_z + th * 0.14),
        rot_deg=(90.0, 0.0, 0.0),
        bevel=0.01,
        mat_idx=2,
    )

    inner_struts = finalize_mesh_object(
        name=n("Inner_Frame_Struts"),
        bm=bm,
        materials=mat_list,
        collection=collection,
        parent=core_chassis,
        world_origin=Vector((0.0, 0.0, t_mid_z)),
        extras={"part_role": "inner_frame", "detachable": False},
    )
    created.append(inner_struts)

    # -------------------------------------------------------------------------
    # 4.4 Reactor_Core_Emissive (Exposed brightly at 100% Instability!)
    # -------------------------------------------------------------------------
    reactor_z = t_mid_z + th * 0.14
    reactor_r = tw_t * 0.175
    bm = bmesh.new()
    # Front-to-back glowing plasma reactor drum
    add_prism(
        bm,
        radius_bottom=reactor_r,
        radius_top=reactor_r * 0.92,
        height=td_t * 0.94,
        segments=8,
        center=(0.0, 0.0, reactor_z),
        rot_deg=(90.0, 0.0, 0.0),
        bevel=0.014,
        mat_idx=4,
    )
    # Faceted glowing core crystal bulge at front & back
    add_icosphere(
        bm,
        radius=reactor_r * 0.95,
        subdivisions=2,
        center=(0.0, -td_t * 0.36, reactor_z),
        scale=(1.0, 0.55, 1.0),
        mat_idx=4,
    )
    add_icosphere(
        bm,
        radius=reactor_r * 0.85,
        subdivisions=2,
        center=(0.0, td_t * 0.36, reactor_z),
        scale=(1.0, 0.55, 1.0),
        mat_idx=4,
    )

    reactor_core = finalize_mesh_object(
        name=n("Reactor_Core_Emissive"),
        bm=bm,
        materials=mat_list,
        collection=collection,
        parent=core_chassis,
        world_origin=Vector((0.0, 0.0, reactor_z)),
        extras={"part_role": "reactor_core", "exposed_at_instability": 100, "detachable": False},
    )
    created.append(reactor_core)

    # -------------------------------------------------------------------------
    # 4.5 Head_Unit & Visor_Emissive (Expressive Zero-Rig Face)
    # -------------------------------------------------------------------------
    neck_z = spec["neck_z"]
    hw = spec["head_w"]
    hd = spec["head_d"]
    hh = spec["head_h"]
    head_center_z = neck_z + hh * 0.5

    bm = bmesh.new()
    # Neck piston column
    add_prism(
        bm,
        radius_bottom=hw * 0.28,
        radius_top=hw * 0.24,
        height=0.09,
        segments=8,
        center=(0.0, 0.01, neck_z - 0.01),
        bevel=0.005,
        mat_idx=2,
    )
    # Main stylized helmet shell
    add_beveled_box(
        bm,
        size=(hw, hd, hh),
        center=(0.0, 0.0, head_center_z),
        taper_top=(0.82 if is_valk else (0.90 if not is_anvil else 0.96), 0.86 if is_valk else 0.92),
        bevel=0.025,
        mat_idx=0 if not is_valk else 1,
    )
    # Jaw/chin guard
    add_beveled_box(
        bm,
        size=(hw * 0.78, hd * 0.62, hh * 0.28),
        center=(0.0, -hd * 0.22, neck_z + hh * 0.16),
        taper_top=(1.08, 0.90),
        bevel=0.014,
        mat_idx=2,
    )
    # Ear sensor pods
    for side in (-1.0, 1.0):
        add_prism(
            bm,
            radius_bottom=hh * 0.22,
            radius_top=hh * 0.16,
            height=0.06,
            segments=6,
            center=(side * (hw * 0.51), 0.02, head_center_z),
            rot_deg=(0.0, 90.0, 0.0),
            bevel=0.006,
            mat_idx=3 if is_anvil else 0,
        )

    head_unit = finalize_mesh_object(
        name=n("Head_Unit"),
        bm=bm,
        materials=mat_list,
        collection=collection,
        parent=core_chassis,
        world_origin=Vector((0.0, 0.0, neck_z)),
        extras={"part_role": "head", "detachable": False},
    )
    created.append(head_unit)

    # Visor_Emissive (Distinct archetype eye/visor shape facing -Y)
    bm = bmesh.new()
    visor_y = -hd * 0.49
    visor_z = head_center_z + hh * 0.04
    if is_valk:
        # Sharp aggressive V-chevron visor (recessed cleanly onto helmet face)
        for side in (-1.0, 1.0):
            add_beveled_box(
                bm,
                size=(hw * 0.44, 0.04, hh * 0.24),
                center=(side * hw * 0.19, visor_y + 0.014, visor_z + 0.01),
                rot_deg=(0.0, side * 14.0, side * -10.0),
                bevel=0.006,
                mat_idx=4,
            )
    elif is_anvil:
        # Heavy armored bunker slit visor
        add_beveled_box(
            bm,
            size=(hw * 0.80, 0.05, hh * 0.22),
            center=(0.0, visor_y, visor_z - 0.01),
            bevel=0.006,
            mat_idx=4,
        )
    else:
        # Strider wide expressive wrap-around visor
        add_beveled_box(
            bm,
            size=(hw * 0.84, 0.055, hh * 0.34),
            center=(0.0, visor_y, visor_z),
            taper_top=(0.94, 0.90),
            bevel=0.008,
            mat_idx=4,
        )

    visor_obj = finalize_mesh_object(
        name=n("Visor_Emissive"),
        bm=bm,
        materials=mat_list,
        collection=collection,
        parent=head_unit,
        world_origin=Vector((0.0, visor_y, visor_z)),
        extras={
            "part_role": "expressive_visor",
            "visor_states": "Idle,Boost,Lock-On,Hit-Stop,OverheatStall,Victory",
            "detachable": False,
        },
    )
    created.append(visor_obj)

    # -------------------------------------------------------------------------
    # 4.6 Thruster_Pack & Dual Exhaust Nozzles (Thruster_Nozzle_L / R)
    # -------------------------------------------------------------------------
    pw = spec["pack_w"]
    pd = spec["pack_d"]
    ph = spec["pack_h"]
    pack_y = td_t * 0.56 + pd * 0.46
    pack_z = t_mid_z + th * 0.18

    bm = bmesh.new()
    # Main backpack core housing
    add_beveled_box(
        bm,
        size=(pw, pd, ph),
        center=(0.0, pack_y, pack_z),
        taper_top=(0.88 if is_valk else 0.95, 0.85),
        bevel=0.022,
        mat_idx=2 if is_anvil else 1,
    )
    # Center dorsal fin / vent intake
    add_beveled_box(
        bm,
        size=(pw * 0.26, pd * 0.85, ph * 0.80),
        center=(0.0, pack_y + pd * 0.22, pack_z + ph * 0.08),
        taper_top=(0.65, 0.60),
        bevel=0.015,
        mat_idx=0 if not is_anvil else 3,
    )
    # Archetype-specific wings / stabilizers
    for side in (-1.0, 1.0):
        if is_valk:
            # Swept aerodynamic jump-jet wings
            add_beveled_box(
                bm,
                size=(0.34, 0.16, 0.05),
                center=(side * (pw * 0.56 + 0.10), pack_y + 0.06, pack_z + ph * 0.22),
                rot_deg=(12.0, side * 26.0, side * -20.0),
                taper_top=(0.75, 0.65),
                bevel=0.008,
                mat_idx=0,
            )
        elif is_anvil:
            # Heavy twin intake shrouds
            add_beveled_box(
                bm,
                size=(0.18, 0.26, 0.26),
                center=(side * (pw * 0.42), pack_y + 0.04, pack_z + ph * 0.36),
                rot_deg=(-12.0, 0.0, 0.0),
                bevel=0.018,
                mat_idx=3,
            )
        else:
            # Strider angled thruster fins
            add_beveled_box(
                bm,
                size=(0.20, 0.18, 0.07),
                center=(side * (pw * 0.52 + 0.05), pack_y + 0.04, pack_z + ph * 0.20),
                rot_deg=(8.0, side * 18.0, side * -12.0),
                bevel=0.010,
                mat_idx=0,
            )

    thruster_pack = finalize_mesh_object(
        name=n("Thruster_Pack"),
        bm=bm,
        materials=mat_list,
        collection=collection,
        parent=core_chassis,
        world_origin=Vector((0.0, td_t * 0.48, pack_z)),
        extras={"part_role": "thruster_pack", "detachable": False},
    )
    created.append(thruster_pack)

    # Dual Exhaust Nozzles (L = +X, R = -X)
    noz_r_top = spec["nozzle_r_top"]
    noz_r_bot = spec["nozzle_r_bot"]
    noz_h = spec["nozzle_h"]
    for side_label, side_sign in (("L", 1.0), ("R", -1.0)):
        noz_x = side_sign * pw * 0.32
        noz_y = pack_y + pd * 0.18
        noz_mount_z = pack_z - ph * 0.44
        bm = bmesh.new()
        # Outer metallic exhaust bell (angled slightly rearward +Y)
        add_prism(
            bm,
            radius_bottom=noz_r_bot,
            radius_top=noz_r_top,
            height=noz_h,
            segments=8,
            center=(noz_x, noz_y + 0.03, noz_mount_z - noz_h * 0.48),
            rot_deg=(14.0, side_sign * -6.0, 0.0),
            bevel=0.008,
            mat_idx=2,
        )
        # Inner emissive plasma thruster core (heat-driven Cyan -> Amber -> Red)
        add_prism(
            bm,
            radius_bottom=noz_r_bot * 0.72,
            radius_top=noz_r_top * 0.62,
            height=noz_h * 0.65,
            segments=8,
            center=(noz_x, noz_y + 0.045, noz_mount_z - noz_h * 0.66),
            rot_deg=(14.0, side_sign * -6.0, 0.0),
            bevel=0.004,
            mat_idx=5,
        )
        nozzle_obj = finalize_mesh_object(
            name=n(f"Thruster_Nozzle_{side_label}"),
            bm=bm,
            materials=mat_list,
            collection=collection,
            parent=thruster_pack,
            world_origin=Vector((noz_x, noz_y, noz_mount_z)),
            extras={
                "part_role": "thruster_nozzle",
                "heat_color_0_59": PALETTE_HEX["thruster_cyan"],
                "heat_color_60_84": PALETTE_HEX["thruster_amber"],
                "heat_color_85_100": PALETTE_HEX["thruster_red"],
                "detachable": False,
            },
        )
        created.append(nozzle_obj)

    # -------------------------------------------------------------------------
    # 4.7 Rigid Arms (Arm_L = +X, Arm_R = -X)
    # -------------------------------------------------------------------------
    arm_len = spec["arm_len"]
    arm_r = spec["arm_r"]
    arms: Dict[str, bpy.types.Object] = {}
    wrist_world_positions: Dict[str, Vector] = {}

    for side_label, side_sign in (("L", 1.0), ("R", -1.0)):
        sh_x = side_sign * (sx + (0.04 if is_anvil else 0.02))
        elbow_z = sz - arm_len * 0.46
        wrist_z = sz - arm_len * 0.96
        wrist_x = sh_x + side_sign * 0.04
        wrist_y = -0.05

        bm = bmesh.new()
        # Upper arm strut
        add_prism(
            bm,
            radius_bottom=arm_r * 0.88,
            radius_top=arm_r * 1.05,
            height=arm_len * 0.44,
            segments=8,
            center=(sh_x + side_sign * 0.015, 0.0, sz - arm_len * 0.23),
            rot_deg=(0.0, side_sign * -4.0, 0.0),
            bevel=0.008,
            mat_idx=2,
        )
        # Elbow mechanical hinge cylinder
        add_prism(
            bm,
            radius_bottom=arm_r * 1.02,
            radius_top=arm_r * 1.02,
            height=arm_r * 2.1,
            segments=8,
            center=(sh_x + side_sign * 0.03, -0.01, elbow_z),
            rot_deg=(0.0, 90.0, 0.0),
            bevel=0.006,
            mat_idx=3,
        )
        # Forearm chassis core (ForearmGuard armor snaps around the outside of this)
        add_beveled_box(
            bm,
            size=(arm_r * 1.85, arm_r * 1.95, arm_len * 0.42),
            center=(wrist_x, -0.035, (elbow_z + wrist_z) * 0.5),
            rot_deg=(8.0, 0.0, 0.0),
            taper_top=(1.08, 1.08),
            bevel=0.012,
            mat_idx=0 if not is_anvil else 1,
        )
        # Stylized manipulator fist / grapple clamp
        add_beveled_box(
            bm,
            size=(arm_r * 1.55, arm_r * 1.75, arm_r * 1.65),
            center=(wrist_x, wrist_y - 0.01, wrist_z - arm_r * 0.45),
            bevel=0.010,
            mat_idx=2,
        )

        arm_obj = finalize_mesh_object(
            name=n(f"Arm_{side_label}"),
            bm=bm,
            materials=mat_list,
            collection=collection,
            parent=core_chassis,
            world_origin=Vector((sh_x, 0.0, sz)),
            extras={"part_role": f"rigid_arm_{side_label.lower()}", "detachable": False},
        )
        created.append(arm_obj)
        arms[side_label] = arm_obj
        wrist_world_positions[side_label] = Vector((wrist_x, wrist_y - 0.02, wrist_z - arm_r * 0.45))

    # -------------------------------------------------------------------------
    # 4.8 Rigid Legs (Leg_L = +X, Leg_R = -X) — Exact Ground Contact at Z = 0.0
    # -------------------------------------------------------------------------
    leg_x = spec["leg_spread_x"]
    hip_z = spec["hip_z"]
    ankle_z = spec["ankle_z"]
    knee_z = (hip_z + ankle_z) * 0.52
    thigh_r = spec["thigh_r"]
    shin_r = spec["shin_r"]
    foot_l = spec["foot_len_y"]
    foot_w = spec["foot_w_x"]
    foot_h = ankle_z

    for side_label, side_sign in (("L", 1.0), ("R", -1.0)):
        lx = side_sign * leg_x
        bm = bmesh.new()

        # Hip joint socket
        add_icosphere(
            bm,
            radius=thigh_r * 0.92,
            subdivisions=1,
            center=(lx, 0.0, hip_z),
            mat_idx=2,
        )
        # Thigh armor housing
        thigh_h = hip_z - knee_z
        add_beveled_box(
            bm,
            size=(thigh_r * 1.85, thigh_r * 2.05, thigh_h * 0.96),
            center=(lx, -0.015 if is_valk else 0.0, (hip_z + knee_z) * 0.5),
            rot_deg=(-6.0 if is_valk else -2.0, 0.0, 0.0),
            taper_top=(1.12, 1.10),
            bevel=0.018,
            mat_idx=1 if not is_anvil else 0,
        )
        # Knee piston guard
        add_beveled_box(
            bm,
            size=(shin_r * 1.75, shin_r * 2.1, 0.13 if not is_anvil else 0.18),
            center=(lx, -shin_r * 0.42, knee_z),
            bevel=0.014,
            mat_idx=0 if not is_anvil else 3,
        )
        # Lower shin thruster-leg housing
        shin_h = knee_z - ankle_z
        add_beveled_box(
            bm,
            size=(shin_r * 1.75, shin_r * 2.0, shin_h * 0.96),
            center=(lx, 0.025 if is_valk else 0.01, (knee_z + ankle_z) * 0.5),
            rot_deg=(8.0 if is_valk else 3.0, 0.0, 0.0),
            taper_top=(1.10, 1.15),
            bevel=0.016,
            mat_idx=0 if not is_anvil else 1,
        )
        # Ankle joint cylinder
        add_prism(
            bm,
            radius_bottom=shin_r * 0.72,
            radius_top=shin_r * 0.72,
            height=foot_w * 0.88,
            segments=8,
            center=(lx, 0.0, ankle_z),
            rot_deg=(0.0, 90.0, 0.0),
            bevel=0.005,
            mat_idx=2,
        )
        # Foot block — bottom sits strictly at Z = 0.000
        add_beveled_box(
            bm,
            size=(foot_w, foot_l, foot_h),
            center=(lx, -foot_l * 0.16, foot_h * 0.5),
            taper_top=(0.82, 0.76),
            bevel=0.014,
            mat_idx=2,
        )
        # Toe cap contrast trim (raised slightly above sole so Z=0 stays flat)
        add_beveled_box(
            bm,
            size=(foot_w * 0.86, foot_l * 0.36, foot_h * 0.58),
            center=(lx, -foot_l * 0.42, foot_h * 0.36),
            bevel=0.010,
            mat_idx=0 if not is_anvil else 3,
        )

        # Clamp any vertex below Z=0.000 due to bevel rounding precisely to Z=0.000
        min_z = min(v.co.z for v in bm.verts)
        if abs(min_z) > 1e-6:
            for v in bm.verts:
                v.co.z -= min_z

        leg_obj = finalize_mesh_object(
            name=n(f"Leg_{side_label}"),
            bm=bm,
            materials=mat_list,
            collection=collection,
            parent=core_chassis,
            world_origin=Vector((lx, 0.0, hip_z)),
            extras={"part_role": f"rigid_leg_{side_label.lower()}", "detachable": False},
        )
        created.append(leg_obj)

    # -------------------------------------------------------------------------
    # 4.9 Kinetic Mace & Tether Anchor (Mounted to Arm_R)
    # -------------------------------------------------------------------------
    anchor_pos = wrist_world_positions["R"] + Vector((-0.02, -0.06, -0.02))
    bm = bmesh.new()
    # Magnetic grapple/mace winch collar on right wrist
    add_prism(
        bm,
        radius_bottom=arm_r * 1.15,
        radius_top=arm_r * 1.25,
        height=0.09,
        segments=8,
        center=(anchor_pos.x, anchor_pos.y, anchor_pos.z),
        rot_deg=(90.0, 0.0, 0.0),
        bevel=0.006,
        mat_idx=3,
    )
    add_prism(
        bm,
        radius_bottom=arm_r * 0.65,
        radius_top=arm_r * 0.65,
        height=0.10,
        segments=8,
        center=(anchor_pos.x, anchor_pos.y - 0.015, anchor_pos.z),
        rot_deg=(90.0, 0.0, 0.0),
        bevel=0.004,
        mat_idx=4,
    )
    mace_anchor = finalize_mesh_object(
        name=n("Mace_Tether_Anchor"),
        bm=bm,
        materials=mat_list,
        collection=collection,
        parent=arms["R"],
        world_origin=anchor_pos,
        extras={"part_role": "mace_tether_anchor", "detachable": False},
    )
    created.append(mace_anchor)

    # Kinetic_Mace_Head (Archetype-distinct melee wrecking head positioned forward of wrist)
    mr = spec["mace_radius"]
    mace_center = anchor_pos + Vector((-mr * 0.55, -(mr * 1.45 + 0.14), -0.06))
    bm = bmesh.new()

    if spec["mace_style"] == "razor_flail":
        # Valkyrie: Aerodynamic diamond/octagonal kinetic flail with 4 razor fins + cyan magnetic band
        add_icosphere(bm, radius=mr * 0.85, subdivisions=1, center=tuple(mace_center), scale=(0.95, 1.25, 0.95), mat_idx=2)
        add_prism(
            bm,
            radius_bottom=mr * 0.96,
            radius_top=mr * 0.96,
            height=mr * 0.34,
            segments=8,
            center=tuple(mace_center),
            rot_deg=(90.0, 0.0, 0.0),
            bevel=0.008,
            mat_idx=4,
        )
        for angle in (0.0, 90.0, 180.0, 270.0):
            rad = math.radians(angle)
            fx = mace_center.x + math.cos(rad) * mr * 0.78
            fz = mace_center.z + math.sin(rad) * mr * 0.78
            add_beveled_box(
                bm,
                size=(mr * 0.70, mr * 1.45, mr * 0.18),
                center=(fx, mace_center.y, fz),
                rot_deg=(0.0, angle, 0.0),
                taper_top=(0.55, 0.70),
                bevel=0.008,
                mat_idx=0,
            )
    elif spec["mace_style"] == "mag_hammer":
        # Strider: Balanced octagonal kinetic core with 6 impact lugs + amber induction rings
        add_icosphere(bm, radius=mr * 0.92, subdivisions=2, center=tuple(mace_center), mat_idx=2)
        for rot in ((90.0, 0.0, 0.0), (0.0, 90.0, 0.0)):
            add_prism(
                bm,
                radius_bottom=mr * 1.02,
                radius_top=mr * 1.02,
                height=mr * 0.32,
                segments=8,
                center=tuple(mace_center),
                rot_deg=rot,
                bevel=0.010,
                mat_idx=0,
            )
        add_prism(
            bm,
            radius_bottom=mr * 1.06,
            radius_top=mr * 1.06,
            height=mr * 0.14,
            segments=8,
            center=tuple(mace_center),
            rot_deg=(0.0, 0.0, 0.0),
            bevel=0.005,
            mat_idx=4,
        )
        for dx, dy, dz in ((1, 0, 0), (-1, 0, 0), (0, -1, 0), (0, 1, 0), (0, 0, 1), (0, 0, -1)):
            add_beveled_box(
                bm,
                size=(mr * 0.42, mr * 0.42, mr * 0.42),
                center=(mace_center.x + dx * mr * 0.85, mace_center.y + dy * mr * 0.85, mace_center.z + dz * mr * 0.85),
                bevel=0.012,
                mat_idx=1,
            )
    else:
        # Anvil: Massive heavy industrial Siege-Breaker wrecking head with hazard bands & crushing flanges
        add_icosphere(bm, radius=mr * 0.96, subdivisions=2, center=tuple(mace_center), mat_idx=2)
        add_prism(
            bm,
            radius_bottom=mr * 1.07,
            radius_top=mr * 1.07,
            height=mr * 0.30,
            segments=8,
            center=tuple(mace_center),
            rot_deg=(90.0, 0.0, 0.0),
            bevel=0.014,
            mat_idx=3,
        )
        add_prism(
            bm,
            radius_bottom=mr * 1.05,
            radius_top=mr * 1.05,
            height=mr * 0.30,
            segments=8,
            center=tuple(mace_center),
            rot_deg=(0.0, 90.0, 0.0),
            bevel=0.014,
            mat_idx=3,
        )
        # Glowing red-orange thermal core vents
        add_prism(
            bm,
            radius_bottom=mr * 1.04,
            radius_top=mr * 1.04,
            height=mr * 0.16,
            segments=8,
            center=tuple(mace_center),
            rot_deg=(0.0, 0.0, 0.0),
            bevel=0.006,
            mat_idx=4,
        )
        # 8 reinforced impact studs
        for sx_i in (-1, 1):
            for sy_i in (-1, 1):
                for sz_i in (-1, 1):
                    vdir = Vector((sx_i, sy_i, sz_i)).normalized()
                    pos = mace_center + vdir * (mr * 0.88)
                    add_beveled_box(
                        bm,
                        size=(mr * 0.36, mr * 0.36, mr * 0.36),
                        center=tuple(pos),
                        bevel=0.014,
                        mat_idx=1,
                    )

    # Rear magnetic tether eye-loop on the mace head
    add_prism(
        bm,
        radius_bottom=mr * 0.26,
        radius_top=mr * 0.20,
        height=mr * 0.42,
        segments=8,
        center=(mace_center.x, mace_center.y + mr * 0.96, mace_center.z),
        rot_deg=(90.0, 0.0, 0.0),
        bevel=0.008,
        mat_idx=2,
    )

    mace_head = finalize_mesh_object(
        name=n("Kinetic_Mace_Head"),
        bm=bm,
        materials=mat_list,
        collection=collection,
        parent=mace_anchor,
        center_origin_to_geometry=True,
        extras={
            "part_role": "kinetic_mace_head",
            "mace_style": spec["mace_style"],
            "heavy_threshold_mph": 80.0,
            "detachable": False,
        },
    )
    created.append(mace_head)

    # -------------------------------------------------------------------------
    # 4.10 DETACHABLE MODULAR ARMOR PLATES (Origins Centered on Plate Geometry)
    # -------------------------------------------------------------------------

    # --- STAGE 1: 50% Instability — Pauldrons Shear Off ---
    px, py, pz = spec["pauldron_size"]
    for side_label, side_sign in (("L", 1.0), ("R", -1.0)):
        bm = bmesh.new()
        p_cx = side_sign * (sx + px * 0.34)
        p_cz = sz + pz * 0.22
        # Main sloped shoulder armor cap
        add_beveled_box(
            bm,
            size=(px, py, pz),
            center=(p_cx, 0.0, p_cz),
            rot_deg=(0.0, side_sign * (-18.0 if is_valk else (-12.0 if not is_anvil else -8.0)), 0.0),
            taper_top=(0.74 if is_valk else 0.84, 0.86),
            bevel=0.022,
            mat_idx=0 if not is_anvil else 3,
        )
        # Layered trim ridge on pauldron
        add_beveled_box(
            bm,
            size=(px * 0.56, py * 1.06, pz * 0.32),
            center=(p_cx + side_sign * px * 0.16, 0.0, p_cz + pz * 0.28),
            rot_deg=(0.0, side_sign * -14.0, 0.0),
            bevel=0.012,
            mat_idx=1 if not is_anvil else 0,
        )
        pauldron = finalize_mesh_object(
            name=n(f"Armor_Dmg50_Pauldron_{side_label}"),
            bm=bm,
            materials=mat_list,
            collection=collection,
            parent=arms[side_label],
            center_origin_to_geometry=True,
            extras={
                "part_role": "modular_armor",
                "damage_threshold": 50,
                "detach_impulse_dir": [side_sign * 0.85, 0.15, 0.50],
                "detachable": True,
            },
        )
        created.append(pauldron)

    # --- STAGE 2: 100% Instability — ChestPlate & BackShroud Shear Off (Exposing Reactor!) ---
    # Front ChestPlate
    bm = bmesh.new()
    cp_w = tw_t * 0.74
    cp_d = 0.09 if not is_anvil else 0.13
    cp_h = th * 0.50
    cp_y = -td_t * 0.44 - cp_d * 0.28
    cp_z = reactor_z + 0.01
    add_beveled_box(
        bm,
        size=(cp_w, cp_d, cp_h),
        center=(0.0, cp_y, cp_z),
        rot_deg=(-10.0 if is_valk else -6.0, 0.0, 0.0),
        taper_top=(1.10, 0.88),
        bevel=0.020,
        mat_idx=1 if not is_anvil else 0,
    )
    # Center sternum chevron badge
    add_beveled_box(
        bm,
        size=(cp_w * 0.42, cp_d * 0.65, cp_h * 0.52),
        center=(0.0, cp_y - cp_d * 0.36, cp_z + 0.01),
        rot_deg=(-10.0 if is_valk else -6.0, 0.0, 0.0),
        taper_top=(0.80, 0.80),
        bevel=0.010,
        mat_idx=0 if not is_anvil else 3,
    )
    chest_plate = finalize_mesh_object(
        name=n("Armor_Dmg100_ChestPlate"),
        bm=bm,
        materials=mat_list,
        collection=collection,
        parent=core_chassis,
        center_origin_to_geometry=True,
        extras={
            "part_role": "modular_armor",
            "damage_threshold": 100,
            "exposes_node": "Reactor_Core_Emissive",
            "detach_impulse_dir": [0.0, -0.90, 0.44],
            "detachable": True,
        },
    )
    created.append(chest_plate)

    # Rear BackShroud (sits between torso and thruster housing / upper reactor cowling)
    bm = bmesh.new()
    bs_w = tw_t * 0.68
    bs_d = 0.08 if not is_anvil else 0.11
    bs_h = th * 0.42
    bs_y = td_t * 0.42
    bs_z = reactor_z - 0.02
    add_beveled_box(
        bm,
        size=(bs_w, bs_d, bs_h),
        center=(0.0, bs_y, bs_z),
        rot_deg=(8.0, 0.0, 0.0),
        taper_top=(0.92, 0.85),
        bevel=0.016,
        mat_idx=0 if not is_anvil else 3,
    )
    back_shroud = finalize_mesh_object(
        name=n("Armor_Dmg100_BackShroud"),
        bm=bm,
        materials=mat_list,
        collection=collection,
        parent=core_chassis,
        center_origin_to_geometry=True,
        extras={
            "part_role": "modular_armor",
            "damage_threshold": 100,
            "exposes_node": "Reactor_Core_Emissive",
            "detach_impulse_dir": [0.0, 0.85, 0.52],
            "detachable": True,
        },
    )
    created.append(back_shroud)

    # --- STAGE 3: 150%+ Instability — ForearmGuards & CrestPlate Shear Off ---
    for side_label, side_sign in (("L", 1.0), ("R", -1.0)):
        bm = bmesh.new()
        sh_x = side_sign * (sx + (0.04 if is_anvil else 0.02))
        elbow_z = sz - arm_len * 0.46
        wrist_z = sz - arm_len * 0.96
        fg_x = sh_x + side_sign * (arm_r * 1.45 + 0.04)
        fg_z = (elbow_z + wrist_z) * 0.5
        add_beveled_box(
            bm,
            size=(arm_r * 0.95, arm_r * 2.15, arm_len * 0.38),
            center=(fg_x, -0.04, fg_z),
            rot_deg=(8.0, side_sign * -6.0, 0.0),
            taper_top=(0.85, 0.92),
            bevel=0.012,
            mat_idx=1 if not is_anvil else 3,
        )
        forearm_guard = finalize_mesh_object(
            name=n(f"Armor_Dmg150_ForearmGuard_{side_label}"),
            bm=bm,
            materials=mat_list,
            collection=collection,
            parent=arms[side_label],
            center_origin_to_geometry=True,
            extras={
                "part_role": "modular_armor",
                "damage_threshold": 150,
                "detach_impulse_dir": [side_sign * 0.92, -0.25, 0.30],
                "detachable": True,
            },
        )
        created.append(forearm_guard)

    # Head CrestPlate (Sets exact top height = target_height!)
    bm = bmesh.new()
    head_top_z = neck_z + hh
    crest_h = spec["target_height"] - head_top_z
    crest_z = head_top_z + crest_h * 0.5
    if is_valk:
        # Swept aerodynamic dorsal fin crest
        add_beveled_box(
            bm,
            size=(0.065, hd * 1.05, crest_h),
            center=(0.0, 0.03, crest_z),
            rot_deg=(-14.0, 0.0, 0.0),
            taper_top=(0.55, 0.65),
            bevel=0.010,
            mat_idx=0,
        )
    elif is_anvil:
        # Heavy armored bulldozer brow crest
        add_beveled_box(
            bm,
            size=(hw * 1.08, hd * 0.92, crest_h),
            center=(0.0, -0.02, crest_z),
            taper_top=(0.86, 0.80),
            bevel=0.016,
            mat_idx=3,
        )
    else:
        # Strider balanced central crest ridge + side crown plates
        add_beveled_box(
            bm,
            size=(hw * 0.42, hd * 0.94, crest_h),
            center=(0.0, 0.0, crest_z),
            taper_top=(0.72, 0.78),
            bevel=0.012,
            mat_idx=1,
        )
        for side in (-1.0, 1.0):
            add_beveled_box(
                bm,
                size=(0.045, hd * 0.62, crest_h * 0.72),
                center=(side * hw * 0.36, 0.02, head_top_z + crest_h * 0.32),
                rot_deg=(0.0, side * -12.0, 0.0),
                bevel=0.008,
                mat_idx=0,
            )

    # Normalize crest top vertex precisely to target_height
    max_z = max(v.co.z for v in bm.verts)
    delta_z = spec["target_height"] - max_z
    if abs(delta_z) > 1e-5:
        for v in bm.verts:
            v.co.z += delta_z

    crest_plate = finalize_mesh_object(
        name=n("Armor_Dmg150_CrestPlate"),
        bm=bm,
        materials=mat_list,
        collection=collection,
        parent=head_unit,
        center_origin_to_geometry=True,
        extras={
            "part_role": "modular_armor",
            "damage_threshold": 150,
            "detach_impulse_dir": [0.0, 0.25, 0.97],
            "detachable": True,
        },
    )
    created.append(crest_plate)

    # Apply final lineup offset rigidly to root_obj (leaves all child local offsets exact)
    root_obj.location = world_offset.copy()

    return root_obj, created


# =============================================================================
# 5. GEOMETRY METRICS, EXPORT & GLB BINARY VERIFICATION
# =============================================================================

def measure_bot_stats(objects: List[bpy.types.Object]) -> dict:
    """Measure exact face/triangle counts, bounding box, node list, and pivot checks."""
    bpy.context.view_layer.update()
    total_verts = 0
    total_faces = 0
    total_tris = 0
    min_co = Vector((1e9, 1e9, 1e9))
    max_co = Vector((-1e9, -1e9, -1e9))
    node_details = []

    for obj in objects:
        entry = {
            "name": obj.name,
            "type": obj.type,
            "parent": obj.parent.name if obj.parent else None,
            "local_pos": [round(c, 4) for c in obj.location],
        }
        if obj.type == "MESH":
            mesh = obj.data
            mesh.calc_loop_triangles()
            v_cnt = len(mesh.vertices)
            f_cnt = len(mesh.polygons)
            t_cnt = len(mesh.loop_triangles)
            total_verts += v_cnt
            total_faces += f_cnt
            total_tris += t_cnt
            entry["verts"] = v_cnt
            entry["faces"] = f_cnt
            entry["tris"] = t_cnt

            # World bounds
            world_pts = [obj.matrix_world @ v.co for v in mesh.vertices]
            for pt in world_pts:
                min_co.x = min(min_co.x, pt.x)
                min_co.y = min(min_co.y, pt.y)
                min_co.z = min(min_co.z, pt.z)
                max_co.x = max(max_co.x, pt.x)
                max_co.y = max(max_co.y, pt.y)
                max_co.z = max(max_co.z, pt.z)

            # Verify centered origin for detachable armor plates
            if obj.get("detachable", False):
                local_xs = [v.co.x for v in mesh.vertices]
                local_ys = [v.co.y for v in mesh.vertices]
                local_zs = [v.co.z for v in mesh.vertices]
                center_err = Vector((
                    (min(local_xs) + max(local_xs)) * 0.5,
                    (min(local_ys) + max(local_ys)) * 0.5,
                    (min(local_zs) + max(local_zs)) * 0.5,
                )).length
                entry["origin_center_error_m"] = round(center_err, 6)
                entry["damage_threshold"] = obj.get("damage_threshold")

        node_details.append(entry)

    return {
        "node_count": len(objects),
        "total_verts": total_verts,
        "total_faces": total_faces,
        "total_tris": total_tris,
        "bbox_min_m": [round(min_co.x, 4), round(min_co.y, 4), round(min_co.z, 4)],
        "bbox_max_m": [round(max_co.x, 4), round(max_co.y, 4), round(max_co.z, 4)],
        "dimensions_m": [
            round(max_co.x - min_co.x, 4),
            round(max_co.y - min_co.y, 4),
            round(max_co.z - min_co.z, 4),
        ],
        "nodes": node_details,
    }


def inspect_glb_file(glb_path: Path) -> dict:
    """Parse the exported GLB 2.0 JSON chunk directly to confirm nodes, skins=0, and file size."""
    raw = glb_path.read_bytes()
    magic, version, length = struct.unpack_from("<4sII", raw, 0)
    assert magic == b"glTF", f"Invalid GLB magic in {glb_path}"
    chunk_len, chunk_type = struct.unpack_from("<I4s", raw, 12)
    assert chunk_type == b"JSON", f"Missing JSON chunk in {glb_path}"
    gltf_json = json.loads(raw[20 : 20 + chunk_len].decode("utf-8"))

    node_names = [nd.get("name", "") for nd in gltf_json.get("nodes", [])]
    skins = gltf_json.get("skins", [])
    meshes = gltf_json.get("meshes", [])
    materials = [m.get("name", "") for m in gltf_json.get("materials", [])]

    return {
        "file_bytes": len(raw),
        "gltf_version": version,
        "glb_node_count": len(node_names),
        "glb_nodes": node_names,
        "glb_mesh_count": len(meshes),
        "glb_skin_count": len(skins),
        "glb_materials": materials,
    }


def reset_empty_scene() -> None:
    """Start from a completely clean factory-empty Blender scene."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


def export_single_bot_glb(archetype_key: str) -> dict:
    """Build one bot cleanly at origin with exact canonical node names and export GLB."""
    reset_empty_scene()
    spec = ARCHETYPE_SPECS[archetype_key]
    col = bpy.data.collections.new(spec["display_name"])
    bpy.context.scene.collection.children.link(col)

    root_obj, objects = build_bot(archetype_key, col, name_prefix="", world_offset=Vector((0.0, 0.0, 0.0)))
    stats = measure_bot_stats(objects)

    # Select only this bot's hierarchy for export
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = root_obj

    glb_path = MODELS_DIR / spec["glb_filename"]
    bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_extras=True,
        export_normals=True,
        export_texcoords=True,
        export_materials="EXPORT",
        export_skins=False,
        export_animations=False,
    )

    glb_check = inspect_glb_file(glb_path)
    stats["glb_path"] = str(glb_path)
    stats["glb_verification"] = glb_check
    return stats


def build_combined_master_blend() -> str:
    """
    Create scrap_velo_bots.blend with all three archetypes lined up side-by-side in
    dedicated collections (Valkyrie at X=-2.8m, Strider at X=0.0m, Anvil at X=+2.8m)
    plus an industrial inspection floor and 3-point studio lighting.
    """
    reset_empty_scene()
    scene = bpy.context.scene

    offsets = {
        "valkyrie": Vector((-2.8, 0.0, 0.0)),
        "strider": Vector((0.0, 0.0, 0.0)),
        "anvil": Vector((2.8, 0.0, 0.0)),
    }

    for key in ("valkyrie", "strider", "anvil"):
        spec = ARCHETYPE_SPECS[key]
        col = bpy.data.collections.new(spec["display_name"])
        scene.collection.children.link(col)
        # Prefix child names in combined .blend to prevent Blender .001 auto-renaming
        build_bot(key, col, name_prefix=f"{spec['display_name']}_", world_offset=offsets[key])

    # Studio inspection collection (backdrop floor, 3-point light rig, camera)
    studio_col = bpy.data.collections.new("Studio_Inspection")
    scene.collection.children.link(studio_col)

    # Industrial Steel inspection floor (#3A414C)
    bm = bmesh.new()
    add_beveled_box(bm, size=(12.0, 8.0, 0.06), center=(0.0, 0.0, -0.03), bevel=0.005, mat_idx=0)
    floor_mat = make_pbr_material("Mat_Arena_IndustrialSteel", PALETTE_HEX["industrial_steel"], roughness=0.85, metallic=0.25)
    finalize_mesh_object("Arena_Inspection_Floor", bm, [floor_mat], studio_col)

    # 3-Point studio lights
    lights = [
        ("Key_Light", "AREA", (4.5, -5.5, 5.5), (50.0, 0.0, 35.0), 650.0, 3.0),
        ("Fill_Light", "AREA", (-5.0, -4.0, 3.5), (65.0, 0.0, -45.0), 220.0, 4.0),
        ("Rim_Light", "AREA", (0.0, 5.5, 4.2), (-55.0, 0.0, 180.0), 420.0, 4.5),
    ]
    for lname, ltype, loc, rot_deg, energy, size in lights:
        ldata = bpy.data.lights.new(name=lname, type=ltype)
        ldata.energy = energy
        ldata.size = size
        lobj = bpy.data.objects.new(name=lname, object_data=ldata)
        lobj.location = Vector(loc)
        lobj.rotation_euler = Euler([math.radians(a) for a in rot_deg], "XYZ")
        studio_col.objects.link(lobj)

    # Lineup camera facing the bots' front (-Y faces camera at -Y looking toward +Y)
    cam_data = bpy.data.cameras.new(name="Lineup_Camera")
    cam_data.lens = 42.0
    cam_obj = bpy.data.objects.new(name="Lineup_Camera", object_data=cam_data)
    cam_obj.location = Vector((0.0, -9.6, 1.55))
    cam_obj.rotation_euler = Euler((math.radians(87.0), 0.0, 0.0), "XYZ")
    studio_col.objects.link(cam_obj)
    scene.camera = cam_obj

    blend_path = MODELS_DIR / "scrap_velo_bots.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    return str(blend_path)


# =============================================================================
# 6. MAIN ENTRYPOINT
# =============================================================================

def main() -> None:
    report = {"blender_version": bpy.app.version_string, "bots": {}}

    for archetype_key in ("valkyrie", "strider", "anvil"):
        report["bots"][archetype_key] = export_single_bot_glb(archetype_key)

    report["blend_path"] = build_combined_master_blend()

    # Save machine-readable manifest beside models for downstream QA / Claude handoff
    manifest_path = MODELS_DIR / "bot_export_manifest.json"
    manifest_path.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print("\n=== SCRAP-VELO BOT EXPORT REPORT ===")
    print(json.dumps(report, indent=2))
    print("=== END REPORT ===\n")


if __name__ == "__main__":
    main()
