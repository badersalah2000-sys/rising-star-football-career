"""
Deterministic Blender 4.2 + MPFB2 + CMU Mocap builder for realistic GLB football characters.

Usage (inside headless Blender):
  HOME=/tmp/blender_home /tmp/blender_env/blender-4.2.9-linux-x64/blender -b --python scripts/buildFootballerAsset.py -- \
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
from mathutils.bvhtree import BVHTree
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


def build_clean_principled_material(
    name,
    base_color=(0.8, 0.8, 0.8, 1.0),
    roughness=0.65,
    metallic=0.02,
    bump_image=None,
    normal_image=None,
    diffuse_image=None,
    bump_strength=0.18,
    use_alpha=False,
):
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


def tailor_mid_thigh_football_shorts(pants_obj):
    """
    Cut CC0 tailored trousers cleanly at mid-thigh (z = 0.625) using bmesh.ops.bisect_plane,
    add slight athletic thigh flare for natural football shorts silhouette, and keep skin weights intact.
    """
    me = pants_obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
    bmesh.ops.bisect_plane(
        bm,
        geom=geom,
        plane_co=Vector((0.0, 0.0, 0.625)),
        plane_no=Vector((0.0, 0.0, 1.0)),
        clear_inner=True,
        clear_outer=False,
    )

    # Gentle athletic flare below hip line (z < 0.80) so shorts hang cleanly off the thighs
    for v in bm.verts:
        if v.co.z < 0.80:
            t = max(0.0, min(1.0, (0.80 - v.co.z) / 0.175))
            leg_cx = 0.095 if v.co.x >= 0.0 else -0.095
            leg_cy = -0.015
            dx = v.co.x - leg_cx
            dy = v.co.y - leg_cy
            flare = 1.0 + 0.095 * t
            v.co.x = leg_cx + dx * flare
            v.co.y = leg_cy + dy * flare

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    for poly in me.polygons:
        poly.use_smooth = True
    me.update()


def clean_socks_under_boots(socks_obj, shoes_obj):
    """
    Eliminate ankle/foot Z-fighting between socks and boots:
    1) Bisect socks cleanly at z = 0.165 so sock geometry ends inside the shoe collar (no foot/sole overlap).
    2) Compute each leg's true ankle centerline from the sock mesh and tuck sock vertices below z = 0.270
       radially inward away from the shoe exterior, guaranteeing zero coplanar faces at the ankle rim.
    """
    me = socks_obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
    bmesh.ops.bisect_plane(
        bm,
        geom=geom,
        plane_co=Vector((0.0, 0.0, 0.165)),
        plane_no=Vector((0.0, 0.0, 1.0)),
        clear_inner=True,
        clear_outer=False,
    )

    # Compute exact left/right ankle centers from sock mesh vertices in [0.165, 0.265]
    centers = {}
    for side in (1, -1):
        pts = [v.co for v in bm.verts if (v.co.x * side > 0.02) and 0.165 <= v.co.z <= 0.265]
        if pts:
            centers[side] = (
                sum(p.x for p in pts) / len(pts),
                sum(p.y for p in pts) / len(pts),
            )
        else:
            centers[side] = (0.175 * side, -0.012)

    # Tuck lower sock cylinder (z < 0.270) smoothly inward by up to 11mm inside boot collar
    for v in bm.verts:
        if v.co.z < 0.270:
            side = 1 if v.co.x >= 0.0 else -1
            cx, cy = centers[side]
            inward = Vector((cx - v.co.x, cy - v.co.y, 0.0))
            if inward.length > 1e-4:
                inward.normalize()
                t = max(0.0, min(1.0, (0.270 - v.co.z) / 0.095))
                v.co += inward * (0.011 * t)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    for poly in me.polygons:
        poly.use_smooth = True
    me.update()


def compute_boundary_verts_xy(cloth_obj):
    """Find boundary loop vertex positions on a cloth mesh so we never mask skin near open collars or sleeve cuffs."""
    bm = bmesh.new()
    bm.from_mesh(cloth_obj.data)
    bpts = [v.co.copy() for v in bm.verts if v.is_boundary]
    bm.free()
    return bpts


def remove_under_cloth_body_faces(human_obj, shirt_obj, shorts_obj, socks_obj, shoes_obj):
    """
    Mask out body helper geometry and skin strictly covered deep under clothes,
    keeping generous safety margins around the neck/collar opening, sleeve cuffs,
    and shorts hem so skin is never clipped in view and never pokes through during motion.
    """
    depsgraph = bpy.context.evaluated_depsgraph_get()
    shirt_bvh = BVHTree.FromObject(shirt_obj, depsgraph)
    shirt_boundaries = compute_boundary_verts_xy(shirt_obj)

    kd_bound = KDTree(max(1, len(shirt_boundaries)))
    for i, p in enumerate(shirt_boundaries):
        kd_bound.insert(p, i)
    kd_bound.balance()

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

    visible_vg = human_obj.vertex_groups.new(name="visible_skin")
    keep_verts = []
    for v in human_obj.data.vertices:
        if v.index not in body_indices:
            continue
        x, y, z = v.co.x, v.co.y, v.co.z

        # 1. Under shirt torso & upper shoulder interior ONLY when safely away from collar & sleeve hems:
        #    Neck/collar opening stays 100% protected (abs(x) <= 0.095 above z = 1.38), while shoulder tops
        #    up to z = 1.50 (abs(x) > 0.095) are masked cleanly when inside the shirt shell and >2.4cm from hems.
        under_shirt = False
        in_shirt_z = (1.035 < z < 1.385) or (1.385 <= z < 1.50 and abs(x) > 0.095)
        if in_shirt_z and abs(x) < 0.275:
            _co, _idx, bdist = kd_bound.find(v.co)
            if bdist is None or bdist > 0.024:
                loc, norm, _fidx, sdist = shirt_bvh.find_nearest(v.co)
                # Inside cloth shell means vector from body to cloth points outward along cloth normal
                if loc is not None and norm is not None and sdist < 0.048:
                    if (loc - v.co).dot(norm) > 0.0005:
                        under_shirt = True

        # 2. Under mid-thigh football shorts (shorts span z=[0.625, 1.033]):
        #    Safely recessed 3.5 cm inside hem and waistband so thigh hem & waist never clip jaggedly!
        under_shorts = (0.665 < z < 0.995) and (abs(x) < 0.21)

        # 3. Under high socks & boots (socks span z=[0.118, 0.4455]):
        #    Safely recessed 3.2 cm below sock top cuff!
        under_socks_boots = z < 0.412

        if not (under_shirt or under_shorts or under_socks_boots):
            keep_verts.append(v.index)

    visible_vg.add(keep_verts, 1.0, "REPLACE")

    for m in list(human_obj.modifiers):
        if m.type == "MASK":
            human_obj.modifiers.remove(m)
    mod = human_obj.modifiers.new("HideUnderCloth", "MASK")
    mod.vertex_group = "visible_skin"
    mod.show_in_editmode = True


def apply_smart_decimate(obj, ratio, protect_vg_name=None):
    """Apply UV/weight-preserving collapse decimation, optionally protecting a vertex group (e.g. face/head)."""
    bpy.context.view_layer.objects.active = obj
    mod = obj.modifiers.new("PolyBudgetDecimate", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = ratio
    mod.use_collapse_triangulate = False
    if protect_vg_name and protect_vg_name in obj.vertex_groups:
        mod.vertex_group = protect_vg_name
        mod.invert_vertex_group = True
    bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
    bpy.ops.object.modifier_apply(modifier=mod.name)


def decimate_region(obj, pred, ratio):
    """Decimate ONLY vertices matching pred(v) in Edit Mode, leaving unselected regions at 100% detail."""
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_mode(type="VERT")
    bpy.ops.mesh.select_all(action="DESELECT")
    bpy.ops.object.mode_set(mode="OBJECT")
    for v in obj.data.vertices:
        v.select = pred(v)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.decimate(ratio=ratio, use_symmetry=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def create_curved_decal_patch(name, target_cloth, rig_obj, material, z_min, z_max, x_half, y_sign, nx, nz, offset_n=0.009, x_center=0.0):
    """
    Create a curved bone-weighted decal grid conforming closely to the sculpted jersey surface.
    y_sign = +1.0 for BACK (+Y in Blender, -Z in Three.js), -1.0 for FRONT (-Y in Blender, +Z in Three.js).
    Normals point strictly OUTWARD along y_sign * Y, with upright left-to-right UVs as viewed from outside.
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
            # Facing the back (+Y): viewer looks toward -Y, so left->right is +X -> -X
            # Facing the front (-Y): viewer looks toward +Y, so left->right is -X -> +X
            x = x_center + ((x_half - 2.0 * x_half * u_frac) if y_sign > 0 else (-x_half + 2.0 * x_half * u_frac))
            origin = Vector((x, y_sign * 0.45, z))
            hit, loc, norm, _ = eval_cloth.ray_cast(origin, ray_dir)
            if hit:
                pt = loc + norm.normalized() * offset_n
            else:
                pt = Vector((x, y_sign * 0.145, z))
            vert = bm.verts.new(pt)
            row.append((vert, u_frac, v_frac))
        grid.append(row)

    for iz in range(nz):
        for ix in range(nx):
            v00, u00, w00 = grid[iz][ix]
            v10, u10, w10 = grid[iz][ix + 1]
            v11, u11, w11 = grid[iz + 1][ix + 1]
            v01, u01, w01 = grid[iz + 1][ix]
            # Back (+Y): (+Z) x (+X) = +Y outward -> winding (v00, v01, v11, v10)!
            # Front (-Y): (+Z) x (-X) = -Y outward -> winding (v00, v01, v11, v10)!
            face = bm.faces.new((v00, v01, v11, v10))
            face.smooth = True
            # Flip V (1.0 - w) so Blender->glTF (1 - v) cancels CanvasTexture.flipY=true and text renders upright
            uvs = [(u00, 1.0 - w00), (u01, 1.0 - w01), (u11, 1.0 - w11), (u10, 1.0 - w10)]
            for loop, uv in zip(face.loops, uvs):
                loop[uv_layer].uv = uv

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # Double-check average normal faces y_sign * Y; flip if needed
    avg_ny = sum(f.normal.y for f in bm.faces)
    if avg_ny * y_sign < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)

    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)
    obj.parent = rig_obj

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
    retarget world-space bone orientations cleanly onto MPFB2's cmu_mb rig (aligning Neck/Head/Limb rest bones
    while preserving natural shoulder slope without shrug), strip horizontal Hips root motion, and store as 30fps NLA Action.
    """
    bpy.ops.import_anim.bvh(filepath=bvh_path, global_scale=0.056)
    bvh_rig = [o for o in bpy.data.objects if o.type == "ARMATURE" and o != mpfb_rig][0]
    bvh_act = bvh_rig.animation_data.action

    mpfb_hip_z = mpfb_rig.data.bones["Hips"].head_local.z
    bpy.context.scene.frame_set(f_start)
    bpy.context.view_layer.update()
    bvh_hip_pos0 = (bvh_rig.matrix_world @ bvh_rig.pose.bones["Hips"].head).copy()

    hips_pb = bvh_rig.pose.bones["Hips"]
    hips_world_mat = (bvh_rig.matrix_world @ hips_pb.matrix).to_3x3()
    bvh_fwd = hips_world_mat @ Vector((0.0, 0.0, 1.0))
    bvh_fwd.z = 0.0
    if bvh_fwd.length < 1e-4:
        bvh_fwd = Vector((0.0, -1.0, 0.0))
    bvh_fwd.normalize()
    yaw_src = math.atan2(bvh_fwd.y, bvh_fwd.x)
    yaw_dst = math.atan2(-1.0, 0.0)
    yaw_fix = Quaternion((0.0, 0.0, 1.0), yaw_dst - yaw_src).to_matrix()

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
        m_dir = mb.tail_local - mb.head_local
        b_dir = yaw_fix @ (bb.tail_local - bb.head_local)
        if m_dir.length > 1e-4 and b_dir.length > 1e-4:
            q_align = m_dir.normalized().rotation_difference(b_dir.normalized())
            # Align limbs AND Neck/Neck1/Head so MPFB's forward-pitched Neck1 matches BVH upright posture;
            # keep LeftShoulder/RightShoulder at natural anatomical slope (no boxy shrug!).
            if any(k in bname for k in ["Arm", "Hand", "UpLeg", "Leg", "Neck", "Head"]):
                mpfb_tpose_mats[bname] = q_align.to_matrix() @ m_rest
            else:
                mpfb_tpose_mats[bname] = m_rest
        else:
            mpfb_tpose_mats[bname] = m_rest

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

    z_scale = mpfb_hip_z / max(0.5, bvh_hip_pos0.z)
    out_fps = 30.0
    src_fps = 120.0
    frame_dur = (frame_step / src_fps) * out_fps / max(0.25, time_scale)

    sampled_poses = []
    for _idx, sf in enumerate(src_frames):
        bpy.context.scene.frame_set(sf)
        bpy.context.view_layer.update()

        frame_pose = {}
        bvh_hp_now = bvh_rig.matrix_world @ bvh_rig.pose.bones["Hips"].head
        dz = (bvh_hp_now.z - bvh_hip_pos0.z) * z_scale + hip_z_offset
        frame_pose["Hips_loc"] = Vector((0.0, 0.0, dz))

        for bname in shared_bones:
            bpb = bvh_rig.pose.bones.get(bname)
            mpb = mpfb_rig.pose.bones.get(bname)
            if not bpb or not mpb or bname not in bvh_rest_mats:
                continue
            r_bvh_now = yaw_fix @ (bvh_rig.matrix_world @ bpb.matrix).to_3x3()
            delta_world = r_bvh_now @ bvh_rest_mats[bname].inverted()
            # Gently dampen clavicle elevation delta so shoulders stay athletic without collar bunching
            if "Shoulder" in bname:
                q_delta = delta_world.to_quaternion()
                q_delta = Quaternion().slerp(q_delta, 0.35)
                delta_world = q_delta.to_matrix()
            r_target_world = delta_world @ mpfb_tpose_mats[bname]
            frame_pose[bname] = r_target_world.to_quaternion()

        sampled_poses.append(frame_pose)

    if make_loop and len(sampled_poses) > 4:
        first = sampled_poses[0]
        last_idx = len(sampled_poses) - 1
        blend_n = min(3, last_idx // 3)
        for k in range(blend_n + 1):
            i = last_idx - (blend_n - k)
            t = 1.0 if i == last_idx else ((k + 1) / (blend_n + 1) * 0.65)
            sampled_poses[i]["Hips_loc"] = sampled_poses[i]["Hips_loc"].lerp(first["Hips_loc"], t)
            for bname in shared_bones:
                if bname in sampled_poses[i] and bname in first:
                    sampled_poses[i][bname] = sampled_poses[i][bname].slerp(first[bname], t)

    min_foot_z = 999.0
    for _idx, fpose in enumerate(sampled_poses):
        mpfb_rig.pose.bones["Hips"].location = fpose["Hips_loc"]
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
        for fn in ("LeftFoot", "RightFoot", "LeftToeBase", "RightToeBase"):
            fpb = mpfb_rig.pose.bones.get(fn)
            if fpb:
                min_foot_z = min(min_foot_z, fpb.head.z, fpb.tail.z)

    rest_toe_z = min(
        mpfb_rig.data.bones["LeftToeBase"].tail_local.z,
        mpfb_rig.data.bones["RightToeBase"].tail_local.z,
    )
    ground_adjust_z = (rest_toe_z - min_foot_z) if (min_foot_z < 900.0 and clip_name not in ("Jump", "GK_Dive")) else 0.0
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

    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.data.objects.remove(bvh_rig, do_unlink=True)
    if bvh_act and bvh_act.users == 0:
        bpy.data.actions.remove(bvh_act)

    track = mpfb_rig.animation_data.nla_tracks.new()
    track.name = clip_name
    strip = track.strips.new(clip_name, 1, new_act)
    strip.name = clip_name
    print(f"Retargeted clip '{clip_name}': {len(sampled_poses)} keyframes, duration={(len(sampled_poses)-1)*frame_dur/30.0:.2f}s")
    return new_act


def main():
    _slot, out_path = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)

    # 1. Create Realistic Athletic Male Humanoid (MPFB2 CC0) & bake shape keys BEFORE adding rig/clothes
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

    # CRITICAL: Bake the mixed macro shape keys directly into human geometry before rigging/fitting!
    # Never call shape_key_clear() directly, or human shrinks back to neutral Basis away from eyes & clothes.
    if human.data.shape_keys:
        bpy.context.view_layer.objects.active = human
        bpy.ops.object.shape_key_remove(all=True, apply_mix=True)

    rig = HumanService.add_builtin_rig(human, "cmu_mb", import_weights=True)
    rig.name = "FootballerArmature"

    data_dir = LocationService.get_user_data()

    # 2. Equip Low-Poly Eyes (172 tris), Eyebrows, Eyelashes, Hair, Shirt, Tailored Mid-Thigh Shorts, Socks, Boots (all CC0)
    eyes_path = os.path.join(data_dir, "eyes/low-poly/low-poly.mhclo")
    if not os.path.exists(eyes_path):
        eyes_path = os.path.join(data_dir, "eyes/high-poly/high-poly.mhclo")
    eyes = HumanService.add_mhclo_asset(eyes_path, human, asset_type="Eyes", subdiv_levels=0, material_type="MAKESKIN")
    brows = HumanService.add_mhclo_asset(os.path.join(data_dir, "eyebrows/eyebrow001/eyebrow001.mhclo"), human, asset_type="Eyebrows", subdiv_levels=0, material_type="MAKESKIN")
    lashes = HumanService.add_mhclo_asset(os.path.join(data_dir, "eyelashes/eyelashes01/eyelashes01.mhclo"), human, asset_type="Eyelashes", subdiv_levels=0, material_type="MAKESKIN")
    hair = HumanService.add_mhclo_asset(os.path.join(data_dir, "hair/short02/short02.mhclo"), human, asset_type="Hair", subdiv_levels=0, material_type="MAKESKIN")

    shirt = HumanService.add_mhclo_asset(os.path.join(data_dir, "clothes/toigo_basic_tucked_t-shirt/toigo_basic_tucked_t-shirt.mhclo"), human, asset_type="Clothes", subdiv_levels=0, material_type="MAKESKIN")
    shorts = HumanService.add_mhclo_asset(os.path.join(data_dir, "clothes/toigo_wool_pants/toigo_wool_pants.mhclo"), human, asset_type="Clothes", subdiv_levels=0, material_type="MAKESKIN")
    socks = HumanService.add_mhclo_asset(os.path.join(data_dir, "clothes/joepal_crude_high_socks/joepal_crude_high_socks.mhclo"), human, asset_type="Clothes", subdiv_levels=0, material_type="MAKESKIN")
    boots = HumanService.add_mhclo_asset(os.path.join(data_dir, "clothes/shoes03/shoes03.mhclo"), human, asset_type="Clothes", subdiv_levels=0, material_type="MAKESKIN")

    # Tailor trousers cleanly into mid-thigh athletic football shorts, and trim socks inside boots to eliminate Z-fighting
    tailor_mid_thigh_football_shorts(shorts)
    clean_socks_under_boots(socks, boots)

    # Apply realistic human skin texture
    skin_path = os.path.join(data_dir, "skins/young_caucasian_male/young_caucasian_male.mhmat")
    HumanService.set_character_skin(skin_path, human, skin_type="MAKESKIN")

    skin_diff = find_image_in_material(human.data.materials[0], "diffuse") or find_image_in_material(human.data.materials[0], "lightskinned")
    if skin_diff:
        clean_skin_mat = build_clean_principled_material("Face_Skin_PBR", base_color=(1.0, 1.0, 1.0, 1.0), roughness=0.58, metallic=0.02, diffuse_image=skin_diff)
        for i in range(len(human.data.materials)):
            mname = human.data.materials[i].name.lower()
            if "body" in mname or "ear" in mname or "lip" in mname or "nail" in mname:
                human.data.materials[i] = clean_skin_mat

    hair_diff = find_image_in_material(hair.data.materials[0], "short02_diffuse") or find_image_in_material(hair.data.materials[0], "diffuse")
    hair_norm = find_image_in_material(hair.data.materials[0], "short02_normal") or find_image_in_material(hair.data.materials[0], "norm")
    if hair_diff or hair_norm:
        hair_mat = build_clean_principled_material("Hair_PBR", base_color=(0.35, 0.25, 0.18, 1.0), roughness=0.72, metallic=0.04, diffuse_image=hair_diff, normal_image=hair_norm, use_alpha=True)
        hair.data.materials[0] = hair_mat

    shirt_bump = find_image_in_material(shirt.data.materials[0], "bump")
    jersey_mat = build_clean_principled_material("Kit_Jersey", base_color=(0.11, 0.31, 0.85, 1.0), roughness=0.66, metallic=0.03, bump_image=shirt_bump, bump_strength=0.22)
    shirt.data.materials[0] = jersey_mat

    shorts_norm = find_image_in_material(shorts.data.materials[0], "norm")
    shorts_bump = find_image_in_material(shorts.data.materials[0], "bump")
    shorts_mat = build_clean_principled_material("Kit_Shorts", base_color=(0.06, 0.09, 0.16, 1.0), roughness=0.72, metallic=0.03, normal_image=shorts_norm, bump_image=shorts_bump, bump_strength=0.14)
    shorts.data.materials[0] = shorts_mat

    socks_mat = build_clean_principled_material("Kit_Socks", base_color=(0.11, 0.31, 0.85, 1.0), roughness=0.76, metallic=0.02)
    socks.data.materials[0] = socks_mat

    boot_diff = find_image_in_material(boots.data.materials[0], "shoes03_diffuse") or find_image_in_material(boots.data.materials[0], "diffuse")
    boots_mat = build_clean_principled_material("Boots_PBR", base_color=(0.95, 0.95, 0.95, 1.0), roughness=0.34, metallic=0.12, diffuse_image=boot_diff)
    boots.data.materials[0] = boots_mat

    # Mask hidden skin safely & apply mask modifiers (keeping full neck, collar skin, and shorts margin)
    remove_under_cloth_body_faces(human, shirt, shorts, socks, boots)

    for obj in list(bpy.data.objects):
        if obj.type == "MESH":
            bpy.context.view_layer.objects.active = obj
            if obj.data.shape_keys:
                bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
            for mod in list(obj.modifiers):
                if mod.type == "MASK":
                    bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
                    bpy.ops.object.modifier_apply(modifier=mod.name)

    # Region-selective decimation on human so arms/hands/knees keep smooth topology,
    # unseen scalp under hair decimates cleanly, and front face & shirt shoulders stay crisp (~13.5k total tris).
    decimate_region(human, lambda v: v.co.z <= 1.44, 0.30)
    decimate_region(human, lambda v: v.co.z > 1.44 and v.co.y > -0.04, 0.28)
    decimate_region(human, lambda v: v.co.z > 1.44 and v.co.y <= -0.04, 0.62)
    apply_smart_decimate(boots, ratio=0.22)
    apply_smart_decimate(hair, ratio=0.30)
    apply_smart_decimate(shirt, ratio=0.76)
    apply_smart_decimate(shorts, ratio=0.62)

    # Clear custom split normals on decimated clothes and restore clean smooth shading
    for obj in (shirt, shorts):
        bpy.context.view_layer.objects.active = obj
        if obj.data.has_custom_normals:
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
    for obj in (human, shirt, shorts, socks, boots):
        for poly in obj.data.polygons:
            poly.use_smooth = True

    # Normalize human height cleanly to ~1.78m (applying scale to armature + children)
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
        bpy.ops.object.select_all(action="DESELECT")
        rig.select_set(True)
        for ch in rig.children:
            ch.select_set(True)
        bpy.context.view_layer.objects.active = rig
        bpy.ops.object.transform_apply(location=True, rotation=False, scale=True)

    # 3. Create curved outward-facing bone-skinned jersey decal patches
    back_decal_mat = build_clean_principled_material("Kit_Back_Print", base_color=(1.0, 1.0, 1.0, 1.0), roughness=0.55, metallic=0.02)
    create_curved_decal_patch("JerseyBackPrint", shirt, rig, back_decal_mat, z_min=1.15, z_max=1.46, x_half=0.125, y_sign=1.0, nx=8, nz=8, offset_n=0.009)

    crest_decal_mat = build_clean_principled_material("Kit_Chest_Crest", base_color=(1.0, 1.0, 1.0, 1.0), roughness=0.55, metallic=0.05)
    create_curved_decal_patch("JerseyChestCrest", shirt, rig, crest_decal_mat, z_min=1.34, z_max=1.41, x_half=0.035, y_sign=-1.0, nx=2, nz=2, offset_n=0.007, x_center=0.072)

    shrink_all_images(MAX_TEX_SIZE)

    # Print triangle budget report
    total_tris = 0
    for o in bpy.data.objects:
        if o.type == "MESH":
            t = sum(len(p.vertices) - 2 for p in o.data.polygons)
            total_tris += t
            print(f"Mesh '{o.name}': {t} tris")
    print(f"TOTAL_CHARACTER_TRIS={total_tris}")

    # 4. Retarget Genuine CMU Motion Capture Clips onto FootballerArmature
    clip_specs = [
        ("Idle", f"{BVH_DIR}/16_01.bvh", 230, 322, 4, True, 0.85, 0.0),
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

    if rig.animation_data:
        rig.animation_data.action = None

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
