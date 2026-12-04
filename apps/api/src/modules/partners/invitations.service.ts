import type { Actor } from '../identity/actor.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import { runAuditedMutation } from '../audit/audit.service.js';
import { MongoosePartnerInvitationsRepository } from './invitations.repository.js';

export class PartnerInvitationsService {
  constructor(
    private readonly repository: MongoosePartnerInvitationsRepository,
    private readonly audit: AuditRepository,
  ) {}

  async invite(actor: Actor, email: string, idempotencyKey: string) {
    const result = await this.repository.invite(actor, email.toLowerCase(), idempotencyKey);
    if (!result.created) return result;
    return runAuditedMutation(
      this.audit,
      {
        actor,
        action: 'partner.invitation.created',
        entity: 'partner_seat',
        entityId: result.id,
      },
      async () => ({
        result,
        after: { status: result.status, tier: result.tier, expiresAt: result.expiresAt },
      }),
    );
  }
}
