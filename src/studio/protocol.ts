// Types shared by the studio server and the web page. Keep this file free of runtime code.
import type { Limits, Pose } from '../pose.js';
import type { RunRecord } from '../runs.js';

export type PublicRun = Pick<RunRecord, 'id' | 'createdAt' | 'source' | 'mode' | 'poseId' | 'image'>;
export type Current = {
  runId: string;
  poseId: string;
  path: string;
  version: string; // file on disk now
  sheet: { runId: string; version: string } | null; // newest four-view sheet
  model: string; // basename only
  pose: Pose; // readSource().pose, before clamping and preset expansion
  presetBones: Pose['bones']; // expand({ ...pose, bones: {} })
  limits: Limits; // loadLimits(run.limitsFile ?? undefined)
  clamp: boolean;
  modelKey: string | null; // changes whenever the model file changes, null when unreadable
};
export type StudioState = {
  instance: string; // random ID chosen at server startup
  revision: number;
  runs: PublicRun[]; // newest first
  current: Current | null;
  error: string | null;
};
