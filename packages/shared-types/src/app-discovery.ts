import { z } from 'zod';

export const AppDiscoverySourceSchema = z.enum([
  'start_menu',
  'registry',
  'path',
  'custom_directory',
  'running_process',
  'cloud_web'
]);
export type AppDiscoverySource = z.infer<typeof AppDiscoverySourceSchema>;

export const DiscoveredAppSchema = z.object({
  id: z.string(),
  name: z.string(),
  aliases: z.array(z.string()).default([]),
  executablePath: z.string(),
  publisher: z.string().optional(),
  version: z.string().optional(),
  source: AppDiscoverySourceSchema,
  icon: z.string().optional(),
  isRunning: z.boolean().default(false),
  pid: z.number().optional(),
  lastSeenAt: z.string().datetime(),
  isAuthorized: z.boolean().default(true)
});
export type DiscoveredApp = z.infer<typeof DiscoveredAppSchema>;

export const ProcessInfoSchema = z.object({
  pid: z.number(),
  name: z.string(),
  executablePath: z.string().optional(),
  mainWindowHandle: z.string().optional(),
  windowTitle: z.string().optional(),
  cpuPercent: z.number().optional(),
  memoryMb: z.number().optional(),
  startedAt: z.string().datetime().optional()
});
export type ProcessInfo = z.infer<typeof ProcessInfoSchema>;
