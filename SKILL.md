---
name: anime-pose-reference
description: >-
  Pose a 3D VRM mannequin and render anatomy references with the anime-pose CLI on
  Linux, then trace them into SVG. Use this skill before drawing a human or anime
  character as SVG, whenever limbs, hands, proportions, or foreshortening need to be
  right, even if the user does not ask for a reference. Also use it to create or
  validate pose JSON, mirror a pose, import a VRoid Studio `.vroidpose`, adjust joints
  or camera settings, inspect a pose from four angles, or render matching color,
  silhouette, depth, normal, skeleton, and body-part images.
license: AGPL-3.0-or-later
compatibility: Requires Linux, Node.js 24 or later, npm, and Chromium. The first build needs network access.
---

# Pose a VRM avatar and render drawing references

Use the rendered mannequin as the source of anatomy when drawing a figure. To draw a character as SVG, pose the mannequin, check it from four angles, render the references, and trace them. Do not estimate limb positions from memory.

## Set up before the first command

Run every command from the directory that contains this `SKILL.md`. Installing or updating the skill copies only the source files, so if `dist/cli.js` or `node_modules` is missing, build the CLI first:

```bash
npm ci
npm run build
node dist/cli.js doctor
```

If `doctor` reports that no browser is available, run `npx playwright install chromium` and try again. For other setup options, see the [installation guide](docs/getting-started.md).

Updating the skill erases this directory. Store pose files and rendered images in the user's project, and pass absolute paths for them. In the examples below, replace `draft.json` and `out/...` with those paths. An `extends` value that names a built-in pose works from any location.

## Choose a model

Use the built-in mannequin by default. To switch avatars, add `--model /path/to/avatar.vrm` to both `preview` and `render`. Use a trusted local VRM file with embedded resources.

For repeated previews, run `node dist/cli.js worker --idle 300` in a separate terminal. Wait for the worker to print JSON before continuing.

## Create or mirror a pose

- **Adapt a preset.** Run `node dist/cli.js list` and choose the closest pose. Save the example below as `draft.json`. Set `extends` to the chosen preset ID and override just the fields that need to change. Presets whose IDs start with `vroid-` keep their original VRoid Studio angles, and most exceed the default joint limits, so `validate` warnings inherited from them are expected. About half also store explicit finger bones. To change a hand that has them, override those bones rather than `handPreset`.
- **Mirror a pose.** Run `node dist/cli.js mirror wave-casual -o draft.json`. To mirror an existing file, replace `wave-casual` with its path and choose a different output filename.
- **Import a VRoid Studio pose.** Run `node dist/cli.js import pose.vroidpose -o draft.json`. The command never overwrites a file. A hand with a weight between 0 and 1 is written as explicit finger bones, and `Good` at weight 1 as explicit thumb bones, so override those bones rather than `handPreset`. See [importing poses](docs/pose/import.md) for the gesture mapping.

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
- Edits to a built-in pose are saved as a new file under `out/.studio/poses/`. Copy that file into the user's project, because a skill update erases it. To avoid this, preview a pose file in the user's project that extends the built-in pose before the user starts editing. If the user says they saved but the original file is unchanged, read the newest `run.json` under `out/.studio/runs/` whose `source` is `studio`, then continue with its `poseFile`.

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

Once the crop matches the composition and the pose looks natural with readable hands and feet, render with the same model and camera settings as the preview:

```bash
node dist/cli.js render draft.json --svg-reference --hand-detail --skeleton-occlusion --out out/final
```

Omit the three flags when only the raster control images are needed. Save the pose file and record the model version. Reserve the four-view sheet for inspection.

Read `files` in the JSON response to see what this run wrote, because older files may remain in the directory. `skippedHands` lists any hand without a close-up and the reason.

## Trace the references into an SVG

Trace from `skeleton-overlay.png` by default. It shows the skeleton on top of the color image, so joints and contours can be read together. Use the other files to support it.

| File | Use it for |
| --- | --- |
| `skeleton-overlay.png` | Primary reference. Place joints and trace outlines from this image. |
| `color.png` | Check outlines and surface shapes that the skeleton lines cover. |
| `skeleton.svg` | Read joint centers and limb directions as pixel coordinates. |
| `hand-left.png`, `hand-right.png` | Trace the fingers at four times the original size. |
| `hand-left.svg`, `hand-right.svg` | Read finger joints in the matching close-up. |
| `silhouette.png`, `part_id.png` | Check the outer contour and where body parts meet. |
| `depth.png`, `normal.png` | Decide which part is in front and how surfaces turn. |

1. Set the drawing's `viewBox` to the pixel size of `color.png`. `skeleton.svg` uses the same coordinates, with the origin at the top left, X to the right, and Y down.
2. Open `skeleton-overlay.png` first, then place the head, torso, and limbs along the joints. For exact coordinates, use `skeleton.svg`. Select a joint by ID, such as `joint-leftHand`, or every segment of a bone by attribute, such as `[data-edge="edge-leftLowerArm-leftHand"]`. Left and right follow the avatar.
3. Trace contours from `skeleton-overlay.png`, and check `color.png` where a skeleton line hides an edge. The skeleton marks joint centers inside the body, so do not use its lines as outlines.
4. Order the shapes by what is in front. Solid skeleton lines are `visible`, dashed lines are `occluded`, and translucent lines are `unknown`. Resolve `unknown` segments by checking the color and depth images.
5. Trace each hand over its close-up, then map it back. A point `(u, v)` in the close-up is `(x0 + u / 4, y0 + v / 4)` in the full image, where `x0` and `y0` are `data-x` and `data-y` on the root of the hand SVG. For a whole group, use `transform="translate(x0 y0) scale(0.25)"` with the numbers filled in.
6. Add hair, clothing, and facial features on top of the traced body. The built-in mannequin has no hair or clothing. If they change the silhouette, render a suitable avatar with `--model`.
7. Rasterize the finished SVG at the size of `color.png` and compare the two. Fix limbs that drift from the reference, then remove any embedded reference image or skeleton layer before delivery.

If the pose itself looks wrong while tracing, go back to the pose file and render again. Correcting it only in the SVG breaks the match with the references.

For details, see the documentation on the [skeleton layer](docs/output/skeleton-svg.md), [hand close-ups](docs/output/hand-detail.md), and [occlusion states](docs/output/occlusion.md).
