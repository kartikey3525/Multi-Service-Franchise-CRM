import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import {
  LeadActivityModel,
  LeadModel,
  leadStages,
  ReminderModel,
  ReminderNotificationModel,
} from './models.js';

describe('CRM model contracts', () => {
  it('scopes leads to a partner, defaults new, and limits stages to the documented pipeline', async () => {
    const lead = new LeadModel({
      partnerId: new Types.ObjectId(),
      source: 'SYNTHETIC-test',
      name: 'SYNTHETIC-lead',
      mobile: '+910000000701',
    });
    await expect(lead.validate()).resolves.toBeUndefined();
    expect(lead.stage).toBe('new');
    expect(leadStages).toEqual(['new', 'contacted', 'qualified', 'won', 'lost']);
    lead.stage = 'unknown' as (typeof leadStages)[number];
    await expect(lead.validate()).rejects.toThrow(/stage/u);
    expect(LeadModel.schema.indexes().map(([, options]) => options.name)).toEqual(
      expect.arrayContaining([
        'leads_partner_created',
        'leads_partner_stage',
        'leads_partner_owner_stage',
        'leads_partner_followup',
      ]),
    );
  });

  it('indexes lead activities and idempotent due reminders by partner scope', () => {
    expect(LeadActivityModel.schema.path('leadId').isRequired).toBe(true);
    expect(LeadActivityModel.schema.path('byUserId').isRequired).toBe(true);
    expect(LeadActivityModel.schema.indexes().map(([, options]) => options.name)).toContain(
      'lead_activities_partner_lead_timeline',
    );
    expect(ReminderModel.schema.path('dueOn').isRequired).toBe(true);
    expect(ReminderModel.schema.indexes().map(([, options]) => options.name)).toEqual(
      expect.arrayContaining([
        'reminders_customer_kind_due_unique',
        'reminders_due_pending',
        'reminders_partner_due',
      ]),
    );
    expect(ReminderNotificationModel.schema.indexes().map(([, options]) => options.name)).toContain(
      'crm_reminder_notifications_user_reminder_unique',
    );
    expect(ReminderModel.schema.path('notifiedAt')).toBeDefined();
  });
});
