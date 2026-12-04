import { scopeToActor, type Actor } from '../identity/actor.js';
import { LeadModel, ReminderModel } from './models.js';
import { leadStages } from './models.js';

function localWeekBounds(now: Date) {
  const local = new Date(now.getTime() + 330 * 60_000);
  const day = local.getUTCDay();
  const daysSinceMonday = (day + 6) % 7;
  const monday = new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - daysSinceMonday),
  );
  const nextMonday = new Date(monday.getTime() + 7 * 86_400_000);
  return {
    from: new Date(monday.getTime() - 330 * 60_000),
    through: new Date(nextMonday.getTime() - 330 * 60_000),
  };
}

function scoped(filter: Record<string, unknown>, actor: Actor) {
  return scopeToActor(filter, actor) as never;
}

export class MongooseCrmDashboardRepository {
  async summary(actor: Actor | undefined, now = new Date()) {
    if (!actor || actor.kind !== 'partner' || !actor.partnerId)
      throw new Error('PARTNER_ACTOR_REQUIRED');
    const { from, through } = localWeekBounds(now);
    const [leadFunnel, dueReminders, dueFollowUps] = await Promise.all([
      Promise.all(
        leadStages.map(async (stage) => ({
          stage,
          count: await LeadModel.countDocuments(scoped({ stage }, actor)).exec(),
        })),
      ),
      ReminderModel.countDocuments(
        scoped({ dueOn: { $gte: from, $lt: through }, doneAt: { $exists: false } }, actor),
      ).exec(),
      LeadModel.countDocuments(
        scoped(
          { nextFollowupAt: { $gte: from, $lt: through }, stage: { $nin: ['won', 'lost'] } },
          actor,
        ),
      ).exec(),
    ]);
    return {
      leadFunnel,
      dueThisWeek: {
        reminderCount: dueReminders,
        followUpCount: dueFollowUps,
        total: dueReminders + dueFollowUps,
        from: from.toISOString(),
        through: through.toISOString(),
      },
    };
  }
}
