---
name: anime-pose-reference
description: >-
  Pose VRM avatars and generate drawing references with the anime-pose CLI on Linux.
  Use this skill to create or validate pose JSON, mirror a pose, adjust joints or
  camera settings, inspect a pose from four angles, or render matching color,
  silhouette, depth, normal, skeleton, and body-part images.
license: AGPL-3.0-or-later
---

# Pose a VRM avatar and render drawing references

Run commands from the `anime-pose-reference` project root. For the first build, follow the [installation instructions](README.md#安裝與第一張圖) in the project's README.

Use the built-in mannequin by default. To switch avatars, add `--model /path/to/avatar.vrm` to both `preview` and `render`. Use a trusted local VRM file with embedded resources.

For repeated previews, run `node dist/cli.js worker --idle 300` in a separate terminal. Wait for the worker to print JSON before continuing.

## Create or mirror a pose

- **Adapt a preset.** Run `node dist/cli.js list` and choose the closest pose. Save the example below as `draft.json`. Set `extends` to the chosen preset ID and override just the fields that need to change.
- **Mirror a pose.** Run `node dist/cli.js mirror wave-casual -o draft.json`. To mirror an existing file, replace `wave-casual` with its path and choose a different output filename.

```json
{
  "schemaVersion": "1.0",
  "id": "greeting",
  "extends": "wave-casual"
}
```

For hand poses, start with `relaxed`, `open`, `fist`, `peace`, or `point`, then override individual finger bones. When changing one rotation axis, copy the inherited values for the other two axes. Each override replaces the entire vector.

## Validate and refine the pose

1. Run `node dist/cli.js validate draft.json`. Fix bone names, angles, or inheritance errors before reviewing `warnings`. Add `--clamp` to compare the result with joint limits applied. This leaves the file unchanged.
2. Run `node dist/cli.js preview draft.json --out out/try1`. Review `framing`, `joints`, `missingBones`, and `warnings` in `report.json` alongside `debug_sheet.png` in the output directory.
3. Inspect the four views using the table below. For intended contact, compare the world coordinates of the two joints and check the mesh for intersections.
4. Adjust one joint group per pass by about 3 to 10 degrees. Start with the hips and spine, then work through the shoulders and elbows before adjusting fingers. Preserve slight asymmetry. Validate and preview again, using a fresh output directory for each pass. Record what changed.

| View | What to check |
| --- | --- |
| Main camera | Check the crop and proportions against the intended composition. |
| Front | Inspect shoulder alignment and balance. |
| Right side | Check how the knees and elbows bend and where the soles meet the ground. |
| Top | Check palm contact and front-to-back spacing. |

## Continue after manual edits in Pose Studio

The user may rotate joints in the `studio` web page and save them into the same pose file.

- Re-read the pose file before every change. Angles that differ from what you last wrote are the user's decisions. Keep them unless the user asks you to change them.
- An entry missing from `ikTargets` was released by a manual edit. Do not add it back.
- Edits to a built-in pose are saved as a new file under `out/.studio/poses/`. If the user says they saved but the original file is unchanged, read the newest `run.json` under `out/.studio/runs/` whose `source` is `studio`, then continue with its `poseFile`.

## Coordinate and rotation conventions

| Setting | Guidance |
| --- | --- |
| World space | Use meters. Before turning the avatar, +Y points up, +Z points forward, and +X points to the avatar's left. |
| Left and right | Use the avatar's anatomical sides. In the front debug view, the orange hand on the viewer's left is the avatar's right hand. Cyan marks the avatar's left hand. |
| Rotation | Start from the T-pose. Use degrees around the parent bone's local XYZ axes and follow the right-hand rule. To lower the arms, use positive Z for the right arm and negative Z for the left. |
| Legs | Use negative X to lift the thigh forward and positive X to bend the knee. Check the side view for backward bends. |
| Grounding | Use `auto` to place the lowest vertex on the ground. For a jump, switch to `none` and set the Y component of `hipsOffset`. |
| Camera | Aim the front camera from +Z toward the target. At a fixed distance, a longer equivalent focal length enlarges the subject in the frame. Use `rollDeg` to rotate around the camera's local Z axis. |

## Render the final images

Once the crop matches the composition and the pose looks natural with readable hands and feet, run `node dist/cli.js render draft.json --out out/final` with the same model and camera settings as the preview. Save the pose file and record the model version. Deliver the images from `out/final` as control images. Reserve the four-view sheet for inspection.
