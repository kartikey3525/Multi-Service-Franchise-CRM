import { Types } from 'mongoose';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { Actor } from '../identity/actor.js';
import { UserModel, RoleModel, UserRoleModel } from '../identity/models.js';
import { PartnerModel, PartnerUserModel } from '../partners/models.js';
import { EmailOutboxModel } from '../notifications/models.js';
import type { TopupFileSigner } from './topup.service.js';
import { TopupRequestModel } from './models.js';
import { MongooseLedgerRepository } from './ledger.repository.js';

export interface FinanceAssignmentGate {
  enabledFor(actor: Actor): Promise<boolean>;
}

export interface TopupReviewFileSigner extends TopupFileSigner {
  signGet(key: string): Promise<string>;
}

/** OA-06 gate: only the reviewed finance assignee may review wallet requests. */
export class MongooseFinanceAssignmentGate implements FinanceAssignmentGate {
  async enabledFor(actor: Actor): Promise<boolean> {
    if (actor.kind !== 'admin' || !Types.ObjectId.isValid(actor.userId)) return false;
    const database = TopupRequestModel.db.db;
    if (!database) return false;
    const assignment = await database.collection('settings').findOne({ key: 'finance_assignment' });
    if (
      assignment?.needsReview !== false ||
      !(assignment.approvedAt instanceof Date) ||
      String(assignment.assignedUserId ?? '') !== actor.userId
    )
      return false;
    const userId = new Types.ObjectId(actor.userId);
    const [user, financeRole] = await Promise.all([
      UserModel.exists({ _id: userId, kind: 'admin', status: 'active' }),
      RoleModel.findOne({ key: 'finance', kind: 'admin' }).select('_id').lean().exec(),
    ]);
    return Boolean(
      user && financeRole && (await UserRoleModel.exists({ userId, roleId: financeRole._id })),
    );
  }
}

export class AdminTopupReviewService {
  constructor(
    private readonly files: TopupReviewFileSigner,
    private readonly gate: FinanceAssignmentGate = new MongooseFinanceAssignmentGate(),
    private readonly ledger = new MongooseLedgerRepository(),
    private readonly audit?: AuditRepository,
    private readonly portalUrl = 'http://localhost:8080/partner/wallet',
  ) {}

  async list(actor: Actor) {
    await this.assertEnabled(actor);
    const requests = await TopupRequestModel.find({ status: 'pending', proofStatus: 'uploaded' })
      .sort({ createdAt: 1, _id: 1 })
      .lean()
      .exec();
    return Promise.all(
      requests.map(async ({ proofFileKey, ...request }) => {
        if (!(await this.files.objectExists(proofFileKey))) return null;
        return {
          ...request,
          proofUrl: await this.files.signGet(proofFileKey),
          proofUrlExpiresInSeconds: 120,
        };
      }),
    ).then((rows) => rows.filter((row) => row !== null));
  }

  async review(actor: Actor, requestId: string, decision: 'approve' | 'reject', reason?: string) {
    await this.assertEnabled(actor);
    if (!Types.ObjectId.isValid(requestId)) throw new Error('TOPUP_REQUEST_NOT_FOUND');
    const cleanReason = reason?.trim();
    if (decision === 'reject' && (!cleanReason || cleanReason.length > 500))
      throw new Error('REJECTION_REASON_REQUIRED');
    const session = await TopupRequestModel.startSession();
    let result:
      | {
          status: 'approved' | 'rejected';
          replayed: boolean;
          ledgerEntryId?: string;
          amountPaise?: number;
        }
      | undefined;
    try {
      await session.withTransaction(async () => {
        const request = await TopupRequestModel.findById(requestId).session(session).lean().exec();
        if (!request) throw new Error('TOPUP_REQUEST_NOT_FOUND');
        const targetStatus = decision === 'approve' ? 'approved' : 'rejected';
        if (request.status === targetStatus) {
          result = {
            status: targetStatus,
            replayed: true,
            ...(request.ledgerEntryId ? { ledgerEntryId: String(request.ledgerEntryId) } : {}),
          };
          return;
        }
        if (request.status !== 'pending' || request.proofStatus !== 'uploaded')
          throw new Error('TOPUP_REQUEST_NOT_REVIEWABLE');
        if (!(await this.files.objectExists(request.proofFileKey)))
          throw new Error('TOPUP_PROOF_NOT_FOUND');
        const partnerUser = await PartnerUserModel.findOne({
          partnerId: request.partnerId,
          role: 'owner',
        })
          .session(session)
          .lean()
          .exec();
        const partner = await PartnerModel.findById(request.partnerId)
          .select('status')
          .session(session)
          .lean()
          .exec();
        const recipient = partnerUser
          ? await UserModel.findOne({ _id: partnerUser.userId, kind: 'partner', status: 'active' })
              .select('email')
              .session(session)
              .lean()
              .exec()
          : null;
        if (
          !partner ||
          (decision === 'approve' && partner.status !== 'active') ||
          !recipient?.email
        )
          throw new Error('TOPUP_PARTNER_NOT_ACTIVE');

        let ledgerEntryId: string | undefined;
        if (decision === 'approve') {
          const wallet = await this.ledger.createWallet(actor, String(request.partnerId), session);
          const posted = await this.ledger.post(
            actor,
            {
              walletId: String(wallet._id),
              type: 'topup',
              amountPaise: request.amountPaise,
              referenceType: 'topup_request',
              referenceId: String(request._id),
              idempotencyKey: `topup-request:${String(request._id)}`,
              memo: 'Approved partner top-up request',
            },
            session,
          );
          ledgerEntryId = String(posted.entry._id);
        }
        const changed = await TopupRequestModel.updateOne(
          { _id: request._id, status: 'pending', proofStatus: 'uploaded' },
          {
            $set: {
              status: targetStatus,
              reviewedBy: new Types.ObjectId(actor.userId),
              ...(cleanReason ? { reason: cleanReason } : {}),
              ...(ledgerEntryId ? { ledgerEntryId: new Types.ObjectId(ledgerEntryId) } : {}),
            },
          },
          { session, runValidators: true },
        ).exec();
        if (changed.modifiedCount !== 1) throw new Error('TOPUP_REVIEW_CONFLICT');
        await EmailOutboxModel.create(
          [
            {
              to: recipient.email,
              templateKey:
                decision === 'approve' ? 'wallet_topup_approved' : 'wallet_topup_rejected',
              data: { portalUrl: this.portalUrl },
              status: 'pending',
              attempts: 0,
            },
          ],
          { session },
        );
        result = {
          status: targetStatus,
          replayed: false,
          amountPaise: request.amountPaise,
          ...(ledgerEntryId ? { ledgerEntryId } : {}),
        };
      });
      if (!result) throw new Error('TOPUP_REVIEW_FAILED');
      if (!result.replayed && this.audit) {
        await this.audit.append({
          actorUserId: new Types.ObjectId(actor.userId),
          action: `wallet.topup.${result.status}`,
          entity: 'topup_request',
          entityId: requestId,
          after: {
            requestId,
            status: result.status,
            ...(result.amountPaise === undefined ? {} : { amountPaise: result.amountPaise }),
            ...(result.ledgerEntryId ? { ledgerEntryId: result.ledgerEntryId } : {}),
          },
        });
      }
      return result;
    } finally {
      await session.endSession();
    }
  }

  private async assertEnabled(actor: Actor) {
    if (!(await this.gate.enabledFor(actor))) throw new Error('TOPUP_REVIEW_DISABLED');
  }
}
