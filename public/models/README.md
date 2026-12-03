# 3D Player Model & Skeletal Animation Assets

## Included Asset
- `footballer_rig.glb` — Built-in project-authored glTF 2.0 binary skeletal footballer rig (174.6 KB, 22 bones, 8 material slots: `Kit_Jersey`, `Kit_Shorts`, `Kit_Socks`, `Boots`, `Skin`, `Face`, `Hair`, `Gloves`, and all 11 authored `AnimationClip`s). Generated deterministically via `npx tsx scripts/generateFootballerGLB.ts`.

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
