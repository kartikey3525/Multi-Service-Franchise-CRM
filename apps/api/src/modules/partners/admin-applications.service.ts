import { Types } from 'mongoose';
import type { Actor } from '../identity/actor.js';
import { runAuditedMutation } from '../audit/audit.service.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { EmailOutbox } from '../notifications/email.service.js';
import type { S3UploadSigner } from '../files/s3-upload-signer.js';
import {
  MongooseAdminApplicationsRepository,
  type DraftPartnerTier,
} from './admin-applications.repository.js';

type Outcome = 'approved' | 'rejected' | 'needs_info';
export class AdminApplicationsService {
  constructor(
    private readonly repository: MongooseAdminApplicationsRepository,
    private readonly audit: AuditRepository,
    private readonly outbox: EmailOutbox,
    private readonly files: Pick<S3UploadSigner, 'signGet' | 'objectExists'>,
  ) {}

  async quote(
    actor: Actor,
    applicationId: string,
    planId: string,
    pricePaise: number,
    idempotencyKeyHash: string,
  ) {
    if (actor.kind !== 'admin' || !Types.ObjectId.isValid(actor.userId))
      return { kind: 'forbidden' as const };
    const result = await this.repository.createDraftQuote(
      applicationId,
      planId,
      pricePaise,
      actor.userId,
      idempotencyKeyHash,
    );
    if (result.kind === 'created') {
      await runAuditedMutation(
        this.audit,
        {
          actor,
          action: 'partner_application.quoted',
          entity: 'partner_application',
          entityId: applicationId,
          before: { quoted: false },
        },
        async () => ({
          result: result.quote,
          after: { quoted: true, planId, pricePaise },
        }),
      );
    }
    return result;
  }

  list(status: 'submitted' | 'needs_info' | undefined, page: number, pageSize: number) {
    return this.repository.list(status, page, pageSize).then((result) => ({
      ...result,
      items: result.items.map((application) => ({
        id: String(application._id),
        applicantName: application.applicantName,
        businessName: application.businessName,
        email: application.email,
        state: application.state,
        pin: application.pin,
        status: application.status,
        emailVerifiedAt: application.emailVerifiedAt?.toISOString() ?? '',
      })),
    }));
  }

  async detail(id: string) {
    const found = await this.repository.findVerified(id);
    if (!found) return null;
    const { application, documents, invitation } = found;
    return {
      application: {
        id: String(application._id),
        applicantName: application.applicantName,
        email: application.email,
        mobile: application.mobile,
        businessName: application.businessName,
        city: application.city,
        state: application.state,
        pin: application.pin,
        status: application.status,
        emailVerifiedAt: application.emailVerifiedAt,
        decisionReason: application.decisionReason ?? null,
        quote:
          application.planId && application.quotedPricePaise !== undefined
            ? {
                planId: String(application.planId),
                pricePaise: application.quotedPricePaise,
                quotedBy: application.quoteSetBy ? String(application.quoteSetBy) : null,
                quotedAt: application.quoteSetAt ?? null,
              }
            : null,
        ...(invitation
          ? {
              invitedTier: invitation.tier,
              invitedParentId: String(invitation.ownerPartnerId),
            }
          : {}),
      },
      documents: documents.map((document) => ({
        id: String(document._id),
        status: document.status,
      })),
    };
  }

  async decide(
    actor: Actor,
    id: string,
    outcome: Outcome,
    reason?: string,
    partner?: Readonly<{ tier: DraftPartnerTier; parentId?: string }>,
  ): Promise<boolean> {
    const current = await this.repository.findVerified(id);
    if (!current || !Types.ObjectId.isValid(actor.userId)) return false;
    const templateKey =
      outcome === 'needs_info' ? 'application_request_info' : `application_${outcome}`;
    let transitioned = false;
    await runAuditedMutation(
      this.audit,
      {
        actor,
        action: `partner_application.${outcome}`,
        entity: 'partner_application',
        entityId: id,
        before: { status: current.application.status },
      },
      async () => {
        const change = await this.repository.decide(
          id,
          actor.userId,
          outcome,
          reason,
          partner,
          (session) =>
            this.outbox.enqueue(
              current.application.email,
              templateKey,
              {
                applicantName: current.application.applicantName,
                reason: reason ?? '',
                applicationReference: id,
              },
              session,
            ),
        );
        if (!change) throw new Error('APPLICATION_NOT_REVIEWABLE');
        transitioned = true;
        return {
          result: true,
          after: {
            status: change.updated.status,
            ...(change.updated.partnerId ? { partnerId: String(change.updated.partnerId) } : {}),
            ...(change.updated.decisionReason
              ? { decisionReason: change.updated.decisionReason }
              : {}),
          },
        };
      },
    );
    return transitioned;
  }

  documentUrl(id: string, documentId: string) {
    return this.repository.findDocument(id, documentId).then(async (document) => {
      if (!document || !(await this.files.objectExists(document.docFileKey))) return null;
      await this.repository.markDocumentUploaded(id, documentId);
      return this.files.signGet(document.docFileKey);
    });
  }
}
