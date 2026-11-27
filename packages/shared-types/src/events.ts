import { z } from 'zod';
import { MissionSchema, MissionStepSchema } from './mission.js';
import { ApprovalRequestSchema } from './permission.js';

export const OrbStateSchema = z.enum([
  'idle',
  'listening',
  'transcribing',
  'understanding',
  'planning',
  'awaiting_approval',
  'executing',
  'verifying',
  'completed',
  'failed',
  'offline'
]);
export type OrbState = z.infer<typeof OrbStateSchema>;

export const WsEventNames = {
  MISSION_CREATED: 'mission.created',
  MISSION_UPDATED: 'mission.updated',
  MISSION_PROGRESS: 'mission.progress',
  MISSION_APPROVAL_REQUIRED: 'mission.approval_required',
  MISSION_APPROVAL_RESOLVED: 'mission.approval_resolved',
  MISSION_COMPLETED: 'mission.completed',
  MISSION_FAILED: 'mission.failed',
  MISSION_CANCELLED: 'mission.cancelled',
  AGENT_STATUS: 'agent.status_changed',
  ORB_STATE: 'orb.state_changed',
  DEVICE_CONNECTED: 'device.connected',
  AUDIT_EMITTED: 'audit.emitted',
  VOICE_CONFIG_UPDATED: 'voice.config_updated',
  VOICE_PLAYBACK_STOPPED: 'voice.playback_stopped'
} as const;

export const WsMessageSchema = z.object({
  event: z.string(),
  timestamp: z.string().datetime(),
  payload: z.any()
});
export type WsMessage = z.infer<typeof WsMessageSchema>;
