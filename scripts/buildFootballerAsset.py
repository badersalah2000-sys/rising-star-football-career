"""
Deterministic Blender 4.2 + MPFB2 + CMU Mocap builder for realistic GLB football characters.

Usage (inside headless Blender):
  HOME=/tmp/blender_home blender -b --python scripts/buildFootballerAsset.py -- \
    --slot homeOutfield --out public/models/home_outfield.glb

All base meshes, skins, eyes, hair, and clothing come from MakeHuman / MPFB2 CC0 1.0 assets.
All motion capture clips come from the CMU Graphics Lab Motion Capture Database (worldwide free commercial use).
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Matrix, Quaternion, Vector
from mathutils.kdtree import KDTree

bpy.ops.preferences.addon_enable(module="bl_ext.user_default.mpfb")
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.locationservice import LocationService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

BVH_DIR = "/tmp/cmu_bvh"
MAX_TEX_SIZE = 1024


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    out_path = os.path.abspath("public/models/home_outfield.glb")
    slot = "homeOutfield"
    i = 0
    while i < len(argv):
        if argv[i] == "--out" and i + 1 < len(argv):
            out_path = os.path.abspath(argv[i + 1])
            i += 2
        elif argv[i] == "--slot" and i + 1 < len(argv):
            slot = argv[i + 1]
            i += 2
        else:
            i += 1
    return slot, out_path


def build_clean_principled_material(name, base_color=(0.8, 0.8, 0.8, 1.0), roughness=0.65, metallic=0.02, bump_image=None, normal_image=None, diffuse_image=None, bump_strength=0.18, use_alpha=False):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    out.location = (400, 0)
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (100, 0)
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if diffuse_image is not None:
        tex = nodes.new("ShaderNodeTexImage")
        tex.location = (-350, 180)
        tex.image = diffuse_image
        if base_color != (1.0, 1.0, 1.0, 1.0):
            mix = nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            mix.inputs[7].default_value = base_color
            mix.location = (-100, 180)
            links.new(tex.outputs["Color"], mix.inputs[6])
            links.new(mix.outputs[2], bsdf.inputs["Base Color"])
        else:
            links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        if use_alpha:
            links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])

    if normal_image is not None:
        normal_image.colorspace_settings.name = "Non-Color"
        ntex = nodes.new("ShaderNodeTexImage")
        ntex.location = (-350, -180)
        ntex.image = normal_image
        nmap = nodes.new("ShaderNodeNormalMap")
        nmap.location = (-100, -180)
        nmap.inputs["Strength"].default_value = 0.8
        links.new(ntex.outputs["Color"], nmap.inputs["Color"])
        links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    elif bump_image is not None:
        bump_image.colorspace_settings.name = "Non-Color"
        btex = nodes.new("ShaderNodeTexImage")
        btex.location = (-350, -180)
        btex.image = bump_image
        bump = nodes.new("ShaderNodeBump")
        bump.location = (-100, -180)
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.004
        links.new(btex.outputs["Color"], bump.inputs["Height"])
        links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def find_image_in_material(mat, keyword):
    if not mat or not mat.use_nodes:
        return None
    for node in mat.node_tree.nodes:
        if node.type == "TEX_IMAGE" and node.image is not None:
            if keyword.lower() in node.image.name.lower() or keyword.lower() in (node.image.filepath or "").lower():
                return node.image
    return None


def shrink_all_images(max_dim=MAX_TEX_SIZE):
    for img in bpy.data.images:
        if img.source != "FILE" or img.size[0] == 0 or img.size[1] == 0:
            continue
        w, h = img.size[0], img.size[1]
        if max(w, h) > max_dim:
            scale = max_dim / max(w, h)
            nw = max(64, int(round(w * scale)))
            nh = max(64, int(round(h * scale)))
            img.scale(nw, nh)
            img.pack()


def remove_under_cloth_body_faces(human_obj, shirt_obj, shorts_obj, socks_obj, shoes_obj):
    """Mask out torso/pelvis/lower-leg body polygons hidden beneath tight clothes so skin never pokes through during sprints/kicks."""
    # Evaluate world coordinates of mesh vertices in rest pose
    keep_vgroup = human_obj.vertex_groups.get("body")
    body_indices = set()
    if keep_vgroup is not None:
        idx = keep_vgroup.index
        for v in human_obj.data.vertices:
            for g in v.groups:
                if g.group == idx and g.weight > 0.5:
                    body_indices.add(v.index)
                    break
    else:
        body_indices = {v.index for v in human_obj.data.vertices}

    # Hide body helper vertices first + vertices fully covered under jersey, shorts, and socks/boots
    # Keep neck (z > 1.50), lower arms/hands, exposed knees (z in [0.47, 0.87]), and head!
    visible_vg = human_obj.vertex_groups.new(name="visible_skin")
    keep_verts = []
    for v in human_obj.data.vertices:
        if v.index not in body_indices:
            continue
        x, y, z = v.co.x, v.co.y, v.co.z
        # Under jersey torso/shoulders (shirt z=[1.09, 1.54], |x| < 0.23): leave collar margin z >= 1.48 and upper arms |x| > 0.21
        under_shirt = (1.07 < z < 1.49) and (abs(x) < 0.215)
        # Under shorts pelvis & upper thighs (shorts z=[0.88, 1.11])
        under_shorts = (0.90 < z < 1.10) and (abs(x) < 0.21)
        # Under socks & boots (z < 0.435)
        under_socks_boots = z < 0.435
        if not (under_shirt or under_shorts or under_socks_boots):
            keep_verts.append(v.index)
    visible_vg.add(keep_verts, 1.0, "REPLACE")

    # Remove old Hide helpers mask and replace with visible_skin mask
    for m in list(human_obj.modifiers):
        if m.type == "MASK":
            human_obj.modifiers.remove(m)
    mod = human_obj.modifiers.new("HideUnderCloth", "MASK")
    mod.vertex_group = "visible_skin"
    mod.show_in_editmode = True


def create_curved_decal_patch(name, target_cloth, rig_obj, material, z_min, z_max, x_half, y_sign, nx, nz, offset_n=0.0045, x_center=0.0):
    """
    Create a curved bone-weighted decal grid conforming closely to the sculpted jersey surface.
    y_sign = +1.0 for BACK (+Y in Blender, -Z in Three.js), -1.0 for FRONT (-Y in Blender, +Z in Three.js).
    UVs span [0..1, 0..1] upright as seen from outside looking at that face.
    """
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_cloth = target_cloth.evaluated_get(depsgraph)
    mesh = bpy.data.meshes.new(name + "_mesh")
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    grid = []
    ray_dir = Vector((0.0, -y_sign, 0.0))
    for iz in range(nz + 1):
        v_frac = iz / nz
        z = z_min + v_frac * (z_max - z_min)
        row = []
        for ix in range(nx + 1):
            u_frac = ix / nx
            # Facing the back (+Y): left-to-right from viewer looking at back is -X -> +X!
            # Facing the front (-Y): left-to-right from viewer looking at front is +X -> -X!
            x = x_center + ((-x_half + 2.0 * x_half * u_frac) if y_sign > 0 else (x_half - 2.0 * x_half * u_frac))
            origin = Vector((x, y_sign * 0.45, z))
            hit, loc, norm, _ = eval_cloth.ray_cast(origin, ray_dir)
            if hit:
                pt = loc + norm.normalized() * offset_n
            else:
                pt = Vector((x, y_sign * 0.135, z))
            vert = bm.verts.new(pt)
            row.append((vert, u_frac, v_frac))
        grid.append(row)

    for iz in range(nz):
        for ix in range(nx):
            v00, u00, w00 = grid[iz][ix]
            v10, u10, w10 = grid[iz][ix + 1]
            v11, u11, w11 = grid[iz + 1][ix + 1]
            v01, u01, w01 = grid[iz + 1][ix]
            face = bm.faces.new((v00, v10, v11, v01) if y_sign > 0 else (v00, v01, v11, v10))
            face.smooth = True
            uvs = [(u00, w00), (u10, w10), (u11, w11), (u01, w01)] if y_sign > 0 else [(u00, w00), (u01, w01), (u11, w11), (u10, w10)]
            for loop, uv in zip(face.loops, uvs):
                loop[uv_layer].uv = uv

    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)
    obj.parent = rig_obj

    # Transfer bone weights directly from nearest vertices of the sculpted shirt
    # so decals deform cleanly with Spine/Spine1/LowerBack without operator quirks.
    src_verts = target_cloth.data.vertices
    kd = KDTree(len(src_verts))
    for i, v in enumerate(src_verts):
        kd.insert(target_cloth.matrix_world @ v.co, i)
    kd.balance()

    src_groups = {g.index: g.name for g in target_cloth.vertex_groups}
    dst_groups = {}
    for dv in obj.data.vertices:
        nearest = kd.find_n(obj.matrix_world @ dv.co, 3)
        accum = {}
        total_w = 0.0
        for _co, idx, dist in nearest:
            inv_d = 1.0 / max(dist, 1e-4)
            total_w += inv_d
            for g in src_verts[idx].groups:
                gname = src_groups.get(g.group)
                if gname:
                    accum[gname] = accum.get(gname, 0.0) + g.weight * inv_d
        if total_w > 0.0:
            for gname, wsum in accum.items():
                w = wsum / total_w
                if w > 1e-4:
                    if gname not in dst_groups:
                        dst_groups[gname] = obj.vertex_groups.new(name=gname)
                    dst_groups[gname].add([dv.index], w, "REPLACE")

    arm_mod = obj.modifiers.new("Armature", "ARMATURE")
    arm_mod.object = rig_obj
    arm_mod.use_vertex_groups = True
    return obj


def retarget_bvh_clip(mpfb_rig, bvh_path, clip_name, f_start, f_end, frame_step=4, make_loop=False, time_scale=1.0, hip_z_offset=0.0):
    """
    Import a CMU MotionBuilder BVH file, align its global forward direction to Blender -Y (+Z in Three.js),
    retarget world-space bone orientations cleanly onto MPFB2's cmu_mb rig (compensating A-pose -> T-pose rest offset),
    strip horizontal Hips root motion, and store as a 30fps Action on mpfb_rig.
    """
    bpy.ops.import_anim.bvh(filepath=bvh_path, global_scale=0.056)
    bvh_rig = [o for o in bpy.data.objects if o.type == "ARMATURE" and o != mpfb_rig][0]
    bvh_act = bvh_rig.animation_data.action

    # Measure MPFB rest height of Hips for vertical bounce scaling
    mpfb_hip_z = mpfb_rig.data.bones["Hips"].head_local.z
    # Compute BVH neutral Hips Z at f_start
    bpy.context.scene.frame_set(f_start)
    bpy.context.view_layer.update()
    bvh_hip_pos0 = (bvh_rig.matrix_world @ bvh_rig.pose.bones["Hips"].head).copy()

    # Determine BVH horizontal facing direction at f_start using Hips local +Z (front of CMU pelvis)
    hips_pb = bvh_rig.pose.bones["Hips"]
    hips_world_mat = (bvh_rig.matrix_world @ hips_pb.matrix).to_3x3()
    bvh_fwd = (hips_world_mat @ Vector((0.0, 0.0, 1.0)))
    bvh_fwd.z = 0.0
    if bvh_fwd.length < 1e-4:
        bvh_fwd = Vector((0.0, -1.0, 0.0))
    bvh_fwd.normalize()
    # Target forward in Blender is -Y (0, -1, 0) -> Three.js +Z!
    yaw_src = math.atan2(bvh_fwd.y, bvh_fwd.x)
    yaw_dst = math.atan2(-1.0, 0.0)
    yaw_fix = Quaternion((0.0, 0.0, 1.0), yaw_dst - yaw_src).to_matrix()

    # Precompute T-pose alignment for MPFB bones so MPFB matches BVH rest directions
    # Specifically, MPFB's LeftArm/RightArm start in ~45-deg A-pose whereas CMU BVH starts in T-pose.
    # For each shared bone, align MPFB rest bone direction to rotated BVH rest bone direction!
    bvh_rest_mats = {}
    mpfb_tpose_mats = {}
    shared_bones = [
        "Hips", "LowerBack", "Spine", "Spine1", "Neck", "Neck1", "Head",
        "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand",
        "RightShoulder", "RightArm", "RightForeArm", "RightHand",
        "LHipJoint", "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase",
        "RHipJoint", "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase",
    ]
    for bname in shared_bones:
        bb = bvh_rig.data.bones.get(bname)
        mb = mpfb_rig.data.bones.get(bname)
        if not bb or not mb:
            continue
        b_rest = yaw_fix @ bb.matrix_local.to_3x3()
        bvh_rest_mats[bname] = b_rest

        m_rest = mb.matrix_local.to_3x3()
        # Shortest-arc direction alignment from MPFB rest bone tangent (Y-axis) to BVH rest bone tangent (Z-rotated)
        m_dir = (mb.tail_local - mb.head_local)
        b_dir = yaw_fix @ (bb.tail_local - bb.head_local)
        if m_dir.length > 1e-4 and b_dir.length > 1e-4:
            q_align = m_dir.normalized().rotation_difference(b_dir.normalized())
            # Keep anatomical twist moderate by only applying direction alignment to limbs
            if any(k in bname for k in ["Arm", "Shoulder", "Hand", "UpLeg", "Leg"]):
                mpfb_tpose_mats[bname] = q_align.to_matrix() @ m_rest
            else:
                mpfb_tpose_mats[bname] = m_rest
        else:
            mpfb_tpose_mats[bname] = m_rest

    # Clear pose on mpfb_rig and create target Action
    bpy.context.view_layer.objects.active = mpfb_rig
    bpy.ops.object.mode_set(mode="POSE")
    for pb in mpfb_rig.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = Quaternion()
        pb.location = Vector((0, 0, 0))

    new_act = bpy.data.actions.new(name=clip_name)
    mpfb_rig.animation_data_create()
    mpfb_rig.animation_data.action = new_act

    src_frames = list(range(f_start, f_end + 1, frame_step))
    if src_frames[-1] != f_end:
        src_frames.append(f_end)

    # Measure min foot Z across clip to ground lowest point nicely at z=0
    z_scale = mpfb_hip_z / max(0.5, bvh_hip_pos0.z)

    out_fps = 30.0
    src_fps = 120.0
    frame_dur = (frame_step / src_fps) * out_fps / max(0.25, time_scale)

    # First pass: compute pose matrices for every sampled frame
    sampled_poses = []
    for idx, sf in enumerate(src_frames):
        bpy.context.scene.frame_set(sf)
        bpy.context.view_layer.update()

        frame_pose = {}
        # Root Hips vertical bounce (strip X/Y horizontal root motion!)
        bvh_hp_now = bvh_rig.matrix_world @ bvh_rig.pose.bones["Hips"].head
        dz = (bvh_hp_now.z - bvh_hip_pos0.z) * z_scale + hip_z_offset
        frame_pose["Hips_loc"] = Vector((0.0, 0.0, dz))

        # Hierarchical world rotation retargeting (top-down order so parent world matrices match)
        for bname in shared_bones:
            bpb = bvh_rig.pose.bones.get(bname)
            mpb = mpfb_rig.pose.bones.get(bname)
            if not bpb or not mpb or bname not in bvh_rest_mats:
                continue
            r_bvh_now = yaw_fix @ (bvh_rig.matrix_world @ bpb.matrix).to_3x3()
            delta_world = r_bvh_now @ bvh_rest_mats[bname].inverted()
            r_target_world = delta_world @ mpfb_tpose_mats[bname]
            frame_pose[bname] = r_target_world.to_quaternion()

        sampled_poses.append(frame_pose)

    # If cyclic loop requested, smoothly blend last 3 frames into frame 0 for seamless looping
    if make_loop and len(sampled_poses) > 4:
        first = sampled_poses[0]
        last_idx = len(sampled_poses) - 1
        blend_n = min(3, last_idx // 3)
        for k in range(blend_n + 1):
            t = 1.0 - (k / (blend_n + 1)) if k < blend_n else 1.0
            i = last_idx - (blend_n - k)
            if i == last_idx:
                t = 1.0
            else:
                t = (k + 1) / (blend_n + 1) * 0.65
            sampled_poses[i]["Hips_loc"] = sampled_poses[i]["Hips_loc"].lerp(first["Hips_loc"], t)
            for bname in shared_bones:
                if bname in sampled_poses[i] and bname in first:
                    sampled_poses[i][bname] = sampled_poses[i][bname].slerp(first[bname], t)

    # Write keyframes onto mpfb_rig in topological parent-to-child order
    # Also track lowest foot/toe joint Z across the clip so standing/running feet touch turf cleanly
    min_foot_z = 999.0
    for idx, fpose in enumerate(sampled_poses):
        mpfb_rig.pose.bones["Hips"].location = fpose["Hips_loc"]
        for bname in shared_bones:
            mpb = mpfb_rig.pose.bones.get(bname)
            if not mpb or bname not in fpose:
                continue
            q_world = fpose[bname]
            if mpb.parent:
                p_world = mpb.parent.matrix.to_3x3().to_quaternion()
                r_rest_local = (mpb.parent.bone.matrix_local.to_3x3().inverted() @ mpb.bone.matrix_local.to_3x3()).to_quaternion()
                # mpb.matrix.3x3 = p_world @ r_rest_local @ mpb.rotation_quaternion
                q_local = (p_world @ r_rest_local).inverted() @ q_world
            else:
                r_rest_local = mpb.bone.matrix_local.to_3x3().to_quaternion()
                q_local = r_rest_local.inverted() @ q_world
            mpb.rotation_quaternion = q_local
            bpy.context.view_layer.update()
        # Measure lowest foot/toe joint height in world space for grounding (rest shoes sole is ~0.045m below LeftToeBase head)
        for fn in ("LeftFoot", "RightFoot", "LeftToeBase", "RightToeBase"):
            fpb = mpfb_rig.pose.bones.get(fn)
            if fpb:
                min_foot_z = min(min_foot_z, fpb.head.z, fpb.tail.z)

    # Rest LeftToeBase tail sits ~0.018m above ground; shift Hips Z slightly if clip floats or sinks
    rest_toe_z = min(
        mpfb_rig.data.bones["LeftToeBase"].tail_local.z,
        mpfb_rig.data.bones["RightToeBase"].tail_local.z,
    )
    ground_adjust_z = (rest_toe_z - min_foot_z) if (min_foot_z < 900.0 and clip_name not in ("Jump", "GK_Dive")) else 0.0
    # Clamp adjustment so extreme jumps/kicks keep authentic height while standing/running stays grounded
    ground_adjust_z = max(-0.18, min(0.18, ground_adjust_z))

    for idx, fpose in enumerate(sampled_poses):
        out_f = 1.0 + idx * frame_dur
        hips_loc = fpose["Hips_loc"].copy()
        hips_loc.z += ground_adjust_z
        mpfb_rig.pose.bones["Hips"].location = hips_loc
        mpfb_rig.pose.bones["Hips"].keyframe_insert(data_path="location", frame=out_f)

        for bname in shared_bones:
            mpb = mpfb_rig.pose.bones.get(bname)
            if not mpb or bname not in fpose:
                continue
            q_world = fpose[bname]
            if mpb.parent:
                p_world = mpb.parent.matrix.to_3x3().to_quaternion()
                r_rest_local = (mpb.parent.bone.matrix_local.to_3x3().inverted() @ mpb.bone.matrix_local.to_3x3()).to_quaternion()
                q_local = (p_world @ r_rest_local).inverted() @ q_world
            else:
                r_rest_local = mpb.bone.matrix_local.to_3x3().to_quaternion()
                q_local = r_rest_local.inverted() @ q_world
            mpb.rotation_quaternion = q_local
            bpy.context.view_layer.update()
            mpb.keyframe_insert(data_path="rotation_quaternion", frame=out_f)

    # Remove temporary BVH armature & its action
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.data.objects.remove(bvh_rig, do_unlink=True)
    if bvh_act and bvh_act.users == 0:
        bpy.data.actions.remove(bvh_act)

    # Store as NLA strip so GLTFExporter exports every named clip cleanly
    track = mpfb_rig.animation_data.nla_tracks.new()
    track.name = clip_name
    strip = track.strips.new(clip_name, 1, new_act)
    strip.name = clip_name
    print(f"Retargeted clip '{clip_name}': {len(sampled_poses)} keyframes, duration={(len(sampled_poses)-1)*frame_dur/30.0:.2f}s")
    return new_act


def main():
    slot, out_path = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)

    # 1. Create Realistic Athletic Male Humanoid (MPFB2 CC0)
    macro = TargetService.get_default_macro_info_dict()
    macro["gender"] = 1.0
    macro["age"] = 0.30
    macro["muscle"] = 0.85
    macro["weight"] = 0.34
    macro["height"] = 0.68
    macro["proportions"] = 0.65
    macro["race"] = {"african": 0.0, "asian": 0.0, "caucasian": 1.0}

    human = HumanService.create_human(
        mask_helpers=True,
        detailed_helpers=True,
        extra_vertex_groups=True,
        feet_on_ground=True,
        scale=0.1,
        macro_detail_dict=macro,
    )

    rig = HumanService.add_builtin_rig(human, "cmu_mb", import_weights=True)
    rig.name = "FootballerArmature"

    data_dir = LocationService.get_user_data()

    # 2. Equip Eyes, Eyebrows, Eyelashes, Hair, and Athletic Football Kit (all CC0)
    eyes = HumanService.add_mhclo_asset(os.path.join(data_dir, "eyes/high-poly/high-poly.mhclo"), human, asset_type="Eyes", subdiv_levels=0, material_type="MAKESKIN")
    brows = HumanService.add_mhclo_asset(os.path.join(data_dir, "eyebrows/eyebrow001/eyebrow001.mhclo"), human, asset_type="Eyebrows", subdiv_levels=0, material_type="MAKESKIN")
    lashes = HumanService.add_mhclo_asset(os.path.join(data_dir, "eyelashes/eyelashes01/eyelashes01.mhclo"), human, asset_type="Eyelashes", subdiv_levels=0, material_type="MAKESKIN")
    hair = HumanService.add_mhclo_asset(os.path.join(data_dir, "hair/short02/short02.mhclo"), human, asset_type="Hair", subdiv_levels=0, material_type="MAKESKIN")

    shirt = HumanService.add_mhclo_asset(os.path.join(data_dir, "clothes/toigo_basic_tucked_t-shirt/toigo_basic_tucked_t-shirt.mhclo"), human, asset_type="Clothes", subdiv_levels=0, material_type="MAKESKIN")
    shorts = HumanService.add_mhclo_asset(os.path.join(data_dir, "clothes/cortu_jeans_shorts/cortu_jeans_shorts.mhclo"), human, asset_type="Clothes", subdiv_levels=0, material_type="MAKESKIN")
    socks = HumanService.add_mhclo_asset(os.path.join(data_dir, "clothes/crude_high_socks/crudehighsocks.mhclo"), human, asset_type="Clothes", subdiv_levels=0, material_type="MAKESKIN")
    boots = HumanService.add_mhclo_asset(os.path.join(data_dir, "clothes/shoes03/shoes03.mhclo"), human, asset_type="Clothes", subdiv_levels=0, material_type="MAKESKIN")

    # Apply realistic photo-derived human skin texture (MAKESKIN exports cleanly to glTF Principled BSDF)
    skin_path = os.path.join(data_dir, "skins/young_caucasian_male/young_caucasian_male.mhmat")
    HumanService.set_character_skin(skin_path, human, skin_type="MAKESKIN")

    # Convert skin material names cleanly while keeping PBR skin diffuse texture intact
    skin_diff = find_image_in_material(human.data.materials[0], "diffuse") or find_image_in_material(human.data.materials[0], "lightskinned")
    if skin_diff:
        clean_skin_mat = build_clean_principled_material("Face_Skin_PBR", base_color=(1.0, 1.0, 1.0, 1.0), roughness=0.58, metallic=0.02, diffuse_image=skin_diff)
        for i in range(len(human.data.materials)):
            mname = human.data.materials[i].name.lower()
            if "body" in mname or "ear" in mname or "lip" in mname or "nail" in mname:
                human.data.materials[i] = clean_skin_mat

    # Preserve Hair PBR diffuse + normal maps + strand alpha
    hair_diff = find_image_in_material(hair.data.materials[0], "short02_diffuse") or find_image_in_material(hair.data.materials[0], "diffuse")
    hair_norm = find_image_in_material(hair.data.materials[0], "short02_normal") or find_image_in_material(hair.data.materials[0], "norm")
    if hair_diff or hair_norm:
        hair_mat = build_clean_principled_material("Hair_PBR", base_color=(0.35, 0.25, 0.18, 1.0), roughness=0.72, metallic=0.04, diffuse_image=hair_diff, normal_image=hair_norm, use_alpha=True)
        hair.data.materials[0] = hair_mat

    # Jersey: preserve sculpted fabric bump map + clean breathable jersey weave color (tinted dynamically at runtime!)
    shirt_bump = find_image_in_material(shirt.data.materials[0], "bump")
    jersey_mat = build_clean_principled_material("Kit_Jersey", base_color=(0.11, 0.31, 0.85, 1.0), roughness=0.66, metallic=0.03, bump_image=shirt_bump, bump_strength=0.22)
    shirt.data.materials[0] = jersey_mat

    # Shorts: replace denim look with matte polyester football shorts while keeping cloth normal map!
    shorts_norm = find_image_in_material(shorts.data.materials[0], "norm")
    shorts_mat = build_clean_principled_material("Kit_Shorts", base_color=(0.06, 0.09, 0.16, 1.0), roughness=0.72, metallic=0.03, normal_image=shorts_norm)
    shorts.data.materials[0] = shorts_mat

    # Socks: clean athletic ribbed knit football socks
    socks_mat = build_clean_principled_material("Kit_Socks", base_color=(0.11, 0.31, 0.85, 1.0), roughness=0.76, metallic=0.02)
    socks.data.materials[0] = socks_mat

    # Boots: preserve shoes03 UV diffuse texture tinted with pro speed-boot gloss
    boot_diff = find_image_in_material(boots.data.materials[0], "shoes03_diffuse") or find_image_in_material(boots.data.materials[0], "diffuse")
    boots_mat = build_clean_principled_material("Boots_PBR", base_color=(0.95, 0.82, 0.18, 1.0), roughness=0.34, metallic=0.14, diffuse_image=boot_diff)
    boots.data.materials[0] = boots_mat

    # Mask covered body geometry (under jersey, shorts, socks, boots) & apply mask modifiers after clearing shape keys
    remove_under_cloth_body_faces(human, shirt, shorts, socks, boots)

    for obj in list(bpy.data.objects):
        if obj.type == "MESH":
            bpy.context.view_layer.objects.active = obj
            if obj.data.shape_keys:
                obj.shape_key_clear()
            for mod in list(obj.modifiers):
                if mod.type == "MASK":
                    bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
                    bpy.ops.object.modifier_apply(modifier=mod.name)

    # Normalize human height cleanly to ~1.78m (applying scale to armature + children)
    # Measure highest/lowest mesh points across human + boots + hair
    zs = []
    for obj in [human, hair, boots]:
        for v in obj.data.vertices:
            zs.append((obj.matrix_world @ v.co).z)
    z_min, z_max = min(zs), max(zs)
    cur_h = z_max - z_min
    target_h = 1.78
    if cur_h > 0.2:
        s = target_h / cur_h
        rig.scale = (s, s, s)
        rig.location.z = -z_min * s
        bpy.context.view_layer.update()
        # Apply scale cleanly to armature + meshes
        bpy.ops.object.select_all(action="DESELECT")
        rig.select_set(True)
        for ch in rig.children:
            ch.select_set(True)
        bpy.context.view_layer.objects.active = rig
        bpy.ops.object.transform_apply(location=True, rotation=False, scale=True)

    # 3. Create curved bone-skinned jersey decal surfaces for dynamic back name/number & chest crest
    back_decal_mat = build_clean_principled_material("Kit_Back_Print", base_color=(1.0, 1.0, 1.0, 1.0), roughness=0.55, metallic=0.02)
    create_curved_decal_patch("JerseyBackPrint", shirt, rig, back_decal_mat, z_min=1.18, z_max=1.47, x_half=0.115, y_sign=1.0, nx=6, nz=6, offset_n=0.0045)

    crest_decal_mat = build_clean_principled_material("Kit_Chest_Crest", base_color=(1.0, 1.0, 1.0, 1.0), roughness=0.55, metallic=0.05)
    create_curved_decal_patch("JerseyChestCrest", shirt, rig, crest_decal_mat, z_min=1.34, z_max=1.41, x_half=0.035, y_sign=-1.0, nx=2, nz=2, offset_n=0.005, x_center=0.072)

    # Shrink textures cleanly to max 1024px & pack
    shrink_all_images(MAX_TEX_SIZE)

    # 4. Retarget Genuine CMU Motion Capture Clips onto FootballerArmature
    clip_specs = [
        ("Idle", f"{BVH_DIR}/10_01.bvh", 260, 420, 8, True, 1.0, 0.0),
        ("Walk", f"{BVH_DIR}/10_04.bvh", 241, 381, 5, True, 1.0, 0.0),
        ("Run", f"{BVH_DIR}/16_35.bvh", 51, 148, 4, True, 1.0, 0.0),
        ("Sprint", f"{BVH_DIR}/09_01.bvh", 31, 121, 3, True, 1.15, 0.0),
        ("Turn", f"{BVH_DIR}/127_15.bvh", 20, 100, 4, False, 1.2, 0.0),
        ("Shoot", f"{BVH_DIR}/10_01.bvh", 540, 650, 4, False, 1.35, 0.0),
        ("Pass", f"{BVH_DIR}/10_05.bvh", 241, 341, 4, False, 1.45, 0.0),
        ("Tackle", f"{BVH_DIR}/127_23.bvh", 40, 125, 4, False, 1.3, 0.0),
        ("Jump", f"{BVH_DIR}/16_01.bvh", 75, 205, 4, False, 1.25, 0.0),
        ("GK_Dive", f"{BVH_DIR}/127_23.bvh", 45, 130, 4, False, 1.15, 0.0),
        ("Goal_Celebration", f"{BVH_DIR}/16_01.bvh", 95, 200, 4, True, 0.95, 0.0),
    ]

    for spec in clip_specs:
        retarget_bvh_clip(rig, spec[1], spec[0], *spec[2:])

    # Clear active action so NLA tracks export cleanly without overriding frame 0 rest pose
    if rig.animation_data:
        rig.animation_data.action = None

    # Reset pose to neutral rest
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="POSE")
    for pb in rig.pose.bones:
        pb.rotation_quaternion = Quaternion()
        pb.location = Vector((0, 0, 0))
    bpy.ops.object.mode_set(mode="OBJECT")

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_animations=True,
        export_nla_strips=True,
        export_nla_strips_merged_animation_name="Animation",
        export_skins=True,
        export_all_influences=False,
        export_image_format="WEBP",
        export_image_quality=82,
    )
    print(f"SUCCESS: Exported {out_path} ({os.path.getsize(out_path) / 1024:.1f} KB)")


if __name__ == "__main__":
    main()

