import type { Job } from './backend.js';
import { check, expand, type Pose } from './pose.js';

export type JobOptions = Omit<Job, 'pose' | 'warnings'>;

/** Builds a render job the same way for the CLI and the studio: limits first, then hand presets. */
export function poseJob(pose: Pose, options: JobOptions): Job {
  const { pose: checked, warnings } = check(pose, options.clamp, options.limits);
  return { ...options, pose: { ...checked, bones: expand(checked) }, warnings };
}
