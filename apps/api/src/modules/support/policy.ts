import { z } from 'zod';

export const objectId = z.string().regex(/^[a-f0-9]{24}$/u);
export const ticketStatuses = ['open', 'in_progress', 'resolved'] as const;
const category = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_-]{0,49}$/u),
  slaMinutes: z.number().int().min(1).max(525600),
});
const schema = z.object({
  approved: z.literal(true),
  needsReview: z.literal(false),
  approvedAt: z.date(),
  approvedBy: z.coerce.string().pipe(objectId),
  agents: z.array(z.coerce.string().pipe(objectId)).min(1).max(100),
  categories: z.array(category).min(1).max(50),
  email: z.boolean(),
});

export function supportPolicy(value: unknown, now: Date) {
  const { success, data } = schema.safeParse(value);
  if (
    !success ||
    data.approvedAt > now ||
    new Set(data.categories.map(({ key }) => key)).size !== data.categories.length
  )
    return null;
  return data;
}
