import { z } from 'zod';

// Only `flight` is calculable in the MVP; other travel modes follow in later features.
export const ACTIVITY_TYPES = ['flight'] as const;
export const ActivityTypeSchema = z.enum(ACTIVITY_TYPES);
export type ActivityType = z.infer<typeof ActivityTypeSchema>;
