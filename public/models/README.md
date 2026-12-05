# 3D Player Model & Skeletal Animation Assets

## Included Assets
- `home_outfield.glb` — Realistic skeletal outfield footballer asset (29,912 skinned triangles, 32 skin joints, embedded WebP PBR textures, 11 optical mocap-retargeted `AnimationClip`s) generated via `scripts/buildFootballerAsset.py` using Blender + MPFB2 / MakeHuman CC0 1.0 assets (`human`, `eyes`, `eyebrow001`, `eyelashes01`, `short02` hair, `young_caucasian_male` skin, `toigo_basic_tucked_t-shirt`, `cortu_jeans_shorts`, `crude_high_socks`, `shoes03`) and optical motion capture from the CMU Graphics Lab Motion Capture Database (`mocap.cs.cmu.edu`, created with funding from NSF EIA-0196217; free for research and commercial projects worldwide).
- `footballer_rig.glb` — Built-in project-authored fallback glTF 2.0 binary skeletal footballer rig (174.6 KB, 22 bones, 8 material slots: `Kit_Jersey`, `Kit_Shorts`, `Kit_Socks`, `Boots`, `Skin`, `Face`, `Hair`, `Gloves`, and all 11 authored `AnimationClip`s). Generated deterministically via `npx tsx scripts/generateFootballerGLB.ts`.

## Replacing With External Licensed GLB/GLTF Assets
You can swap any team or goalkeeper appearance with external legally licensed models (CC0, MIT, Ready Player Me, or properly licensed Blender/Mixamo exports) without modifying gameplay code:

1. Place your `.glb` file(s) inside `public/models/` (for example: `public/models/home_outfield.glb`, `away_outfield.glb`, `home_gk.glb`, `away_gk.glb`).
2. Update `public/models/assets.manifest.json` under `"optionalOverrides"`:
   ```json
   "optionalOverrides": {
     "homeOutfield": "/models/home_outfield.glb",
     "awayOutfield": "/models/away_outfield.glb",
     "homeGoalkeeper": "/models/home_gk.glb",
     "awayGoalkeeper": "/models/away_gk.glb"
   }
   ```
3. **Recommended Conventions for Custom GLBs**:
   - **Height & Orientation**: Standing upright Y-up, facing `+Z`, feet resting on `y = 0`. (`AssetManager` auto-normalizes scale to ~`1.78m` if needed.)
   - **Material Names (optional, enables dynamic kit/number/surname textures)**:
     - `Kit_Jersey` — receives dynamic team colors, crest, back surname, and squad number texture
     - `Kit_Shorts`, `Kit_Socks`, `Boots`, `Skin`, `Face`, `Hair`, `Gloves`
   - **Animation Clip Names** (case-insensitive alias matching supported):
     - `Idle`, `Walk`, `Run`, `Sprint`, `Turn`, `Shoot`, `Pass`, `Tackle`, `Jump`, `GK_Dive`, `Goal_Celebration`
   - **Legal Compliance**: Only use assets you own or are licensed under CC0 / MIT / compatible commercial-friendly licenses. Never include copyrighted EA SPORTS FC or unlicensed third-party club assets.
