import { z } from "zod";
import { UtcTimestamp } from "./common.js";

export const AlertStatus = z.enum(["firing", "resolved"]);
export type AlertStatus = z.infer<typeof AlertStatus>;

export const AlertLabel = z.record(z.string(), z.string());
export type AlertLabel = z.infer<typeof AlertLabel>;

export const AlertAnnotation = z.record(z.string(), z.string());
export type AlertAnnotation = z.infer<typeof AlertAnnotation>;

export const AlertItem = z.object({
  status: AlertStatus,
  fingerprint: z.string().min(1).max(64),
  labels: AlertLabel,
  annotations: AlertAnnotation.optional().default({}),
  startsAt: UtcTimestamp,
  endsAt: UtcTimestamp.optional(),
  generatorURL: z.string().url().optional(),
});
export type AlertItem = z.infer<typeof AlertItem>;

export const AlertmanagerPayload = z.object({
  receiver: z.string(),
  status: z.enum(["firing", "resolved"]),
  alerts: z.array(AlertItem).min(1).max(50),
  groupLabels: AlertLabel.optional().default({}),
  commonLabels: AlertLabel.optional().default({}),
  commonAnnotations: AlertAnnotation.optional().default({}),
  externalURL: z.string().optional(),
  version: z.string().optional(),
  groupKey: z.string().optional(),
});
export type AlertmanagerPayload = z.infer<typeof AlertmanagerPayload>;

/** Normalized alert identity used for deduplication */
export const AlertEpisodeKey = z.object({
  projectId: z.string().uuid(),
  environment: z.string().min(1).max(64),
  fingerprint: z.string().min(1).max(64),
  startsAtUtc: UtcTimestamp,
});
export type AlertEpisodeKey = z.infer<typeof AlertEpisodeKey>;
