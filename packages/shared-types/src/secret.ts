import { z } from 'zod';

export const SecretMetadataSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  targetEnvFile: z.string().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  byteLength: z.number().default(32)
});
export type SecretMetadata = z.infer<typeof SecretMetadataSchema>;

export const GenerateSecretOptionsSchema = z.object({
  name: z.string(),
  type: z.enum(['jwt', 'api_key', 'hex', 'base64', 'alphanumeric']),
  byteLength: z.number().min(16).max(256).default(32),
  saveToEnvFile: z.string().optional()
});
export type GenerateSecretOptions = z.infer<typeof GenerateSecretOptionsSchema>;
