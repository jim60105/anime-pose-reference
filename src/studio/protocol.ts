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
/** Body of POST /save and POST /preview; `bones` holds complete three-axis angles. */
export type EditRequest = { runId: string; version: string; bones: Pose['bones'] };
export type SaveReply = {
  path: string; // absolute path of the file written, a new file for built-in poses
  previewError: string | null; // set when the save succeeded but the re-shoot or its record failed
  state: StudioState;
};
export type ConflictReply = { error: string; current: Current }; // 409: the file changed meanwhile
export type ErrorReply = { error: string };
