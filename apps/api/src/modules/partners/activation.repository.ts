import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { scopeToActor, type Actor } from '../identity/actor.js';
import { UserModel, RoleModel, UserRoleModel } from '../identity/models.js';
import { EmailOutboxModel } from '../notifications/models.js';
import {
  PartnerApplicationModel,
  PartnerModel,
  PartnerSeatModel,
  PartnerUserModel,
} from './models.js';
import { PartnerActivationModel } from './activation.models.js';
import { InvoiceModel, PlanModel } from '../billing/models.js';
import { MongooseLedgerRepository } from '../wallet/ledger.repository.js';
import { MongooseInvoiceSettingsProvider } from '../billing/invoice-settings.repository.js';

export interface ActivationGate {
  enabled(): Promise<boolean>;
}

/** All three owner-action approvals and the explicit activation switch must exist. */
export class MongooseActivationGate implements ActivationGate {
  async enabled(): Promise<boolean> {
    const companyAndTerms = await new MongooseInvoiceSettingsProvider().getInvoiceCompanySettings();
    if (!companyAndTerms) return false;
    const database = mongoose.connection.db;
    if (!database) return false;
    const [activation, finance] = await Promise.all([
      database.collection('settings').findOne({ key: 'partner_activation' }),
      database.collection('settings').findOne({ key: 'finance_assignment' }),
    ]);
    if (!(
      activation?.enabled === true &&
      activation?.needsReview === false &&
      activation?.approvedAt instanceof Date &&
      finance?.needsReview === false &&
      finance?.approvedAt instanceof Date &&
      Types.ObjectId.isValid(String(finance?.assignedUserId ?? ''))
    ))
      return false;
    const assignedUserId = new Types.ObjectId(String(finance.assignedUserId));
    const [user, financeRole] = await Promise.all([
      UserModel.exists({ _id: assignedUserId, kind: 'admin', status: 'active' }),
      RoleModel.findOne({ key: 'finance', kind: 'admin' }).select('_id').lean().exec(),
    ]);
    if (!user || !financeRole) return false;
    return Boolean(await UserRoleModel.exists({ userId: assignedUserId, roleId: financeRole._id }));
  }
}

export type ActivationResult = Readonly<{
  kind: 'disabled' | 'activated' | 'replay' | 'ineligible';
  partnerId?: string;
  walletId?: string;
  createdSeats?: number;
}>;

/** Transactional activation boundary. No route exposes this service. */
export class MongoosePartnerActivationRepository {
  constructor(
    private readonly ledger = new MongooseLedgerRepository(),
    private readonly gate: ActivationGate = new MongooseActivationGate(),
  ) {}

  async activatePaidInvoice(actor: Actor, invoiceId: string): Promise<ActivationResult> {
    if (!(await this.gate.enabled())) return { kind: 'disabled' };
    if (!Types.ObjectId.isValid(invoiceId)) return { kind: 'ineligible' };
    const session = await InvoiceModel.startSession();
    try {
      let result: ActivationResult = { kind: 'ineligible' };
      await session.withTransaction(async () => {
        const invoice = await InvoiceModel.findOne(
          actorFilter({ _id: new Types.ObjectId(invoiceId), kind: 'plan', status: 'paid' }, actor),
        )
          .session(session)
          .lean()
          .exec();
        if (!invoice?.partnerId) return;
        const existing = await PartnerActivationModel.findOne({ invoiceId: invoice._id })
          .session(session)
          .lean()
          .exec();
        if (existing) {
          result = {
            kind: 'replay',
            partnerId: String(existing.partnerId),
            walletId: String(existing.walletId),
          };
          return;
        }
        const partnerFilter = actorFilter(
          { _id: invoice.partnerId, status: 'pending_payment', needsReview: false },
          actor,
        );
        const partner = await PartnerModel.findOne(partnerFilter).session(session).lean().exec();
        if (!partner?.planId) return;
        const [application, plan] = await Promise.all([
          PartnerApplicationModel.findOne(
            actorFilter({ partnerId: partner._id, status: 'approved' }, actor),
          )
            .session(session)
            .lean()
            .exec(),
          PlanModel.findOne({
            _id: partner.planId,
            active: true,
            needsReview: false,
            archivedAt: { $exists: false },
          })
            .session(session)
            .lean()
            .exec(),
        ]);
        if (
          !application?.email ||
          !application.applicantName ||
          !application.planId ||
          String(application.planId) !== String(partner.planId) ||
          !Number.isSafeInteger(application.quotedPricePaise) ||
          invoice.subtotalPaise !== application.quotedPricePaise ||
          !plan ||
          plan.tier !== partner.tier ||
          !Number.isSafeInteger(plan.idQuota) ||
          (plan.idQuota ?? -1) < 0
        )
          return;
        const parent = partner.parentId
          ? await PartnerModel.findOne(actorFilter({ _id: partner.parentId }, actor))
              .session(session)
              .lean()
              .exec()
          : null;
        if (
          (partner.parentId && (!parent || parent.status !== 'active' || parent.needsReview)) ||
          partner.path !== `${parent?.path ?? '/'}${partner.code}/`
        )
          return;
        const wallet = await this.ledger.createWallet(actor, String(partner._id), session);
        const systemPasswordHash = await argon2.hash(randomBytes(48).toString('base64url'), {
          type: argon2.argon2id,
        });
        const [user] = await UserModel.create(
          [
            {
              email: application.email,
              name: application.applicantName,
              mobile: application.mobile,
              passwordHash: systemPasswordHash,
              kind: 'partner',
              status: 'active',
              totpEnabled: false,
              authVersion: 0,
              failedLogins: 0,
            },
          ],
          { session },
        );
        if (!user) throw new Error('ACTIVATION_USER_CREATE_FAILED');
        const [role] = await RoleModel.find({ key: partner.tier, kind: 'partner' })
          .limit(1)
          .session(session)
          .lean()
          .exec();
        if (!role) throw new Error('ACTIVATION_ROLE_UNAVAILABLE');
        await PartnerUserModel.create(
          [{ partnerId: partner._id, userId: user._id, role: 'owner', staffPermissions: [] }],
          { session },
        );
        await UserRoleModel.create([{ userId: user._id, roleId: role._id }], { session });
        const [activation] = await PartnerActivationModel.create(
          [
            {
              invoiceId: invoice._id,
              partnerId: partner._id,
              walletId: wallet._id,
              ownerUserId: user._id,
            },
          ],
          { session },
        );
        if (!activation) throw new Error('ACTIVATION_RECORD_CREATE_FAILED');
        const childTier =
          partner.tier === 'master_distributor'
            ? 'distributor'
            : partner.tier === 'distributor'
              ? 'retailer'
              : null;
        let seats = 0;
        if (childTier) {
          const quota = plan.idQuota ?? 0;
          for (let offset = 0; offset < quota; offset += 500) {
            const batch = Array.from({ length: Math.min(500, quota - offset) }, (_, index) => ({
              ownerPartnerId: partner._id,
              status: 'available',
              path: partner.path,
              tier: childTier,
              quotaSnapshot: quota,
              activationId: activation._id,
              quotaSlot: offset + index,
            }));
            if (batch.length) await PartnerSeatModel.insertMany(batch, { session });
            seats += batch.length;
          }
        }
        const updated = await PartnerModel.updateOne(
          actorFilter({ _id: partner._id, status: 'pending_payment', needsReview: false }, actor),
          { $set: { status: 'active', activatedAt: new Date(), seatsReserved: 0 } },
          { session, runValidators: true },
        ).exec();
        if (updated.modifiedCount !== 1) throw new Error('ACTIVATION_PARTNER_WRITE_CONFLICT');
        const safeData = { loginUrl: 'https://local.example.test/partner/login' };
        await EmailOutboxModel.insertMany(
          [
            { to: application.email, templateKey: 'partner_activation_welcome', data: safeData },
            { to: application.email, templateKey: 'partner_activation_login', data: safeData },
          ],
          { session, ordered: true },
        );
        result = {
          kind: 'activated',
          partnerId: String(partner._id),
          walletId: String(wallet._id),
          createdSeats: seats,
        };
      });
      return result;
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 11000) {
        const existing = await PartnerActivationModel.findOne({
          invoiceId: new Types.ObjectId(invoiceId),
        })
          .lean()
          .exec();
        if (existing)
          return {
            kind: 'replay',
            partnerId: String(existing.partnerId),
            walletId: String(existing.walletId),
          };
      }
      throw error;
    } finally {
      await session.endSession();
    }
  }

  async processPaidPlanInvoices(actor: Actor, limit = 50): Promise<number> {
    if (!(await this.gate.enabled())) return 0;
    const candidates = await InvoiceModel.find(
      actorFilter({ kind: 'plan', status: 'paid', partnerId: { $exists: true } }, actor),
    )
      .select('_id')
      .sort({ createdAt: 1, _id: 1 })
      .limit(limit)
      .lean()
      .exec();
    let activated = 0;
    for (const candidate of candidates) {
      const result = await this.activatePaidInvoice(actor, String(candidate._id));
      if (result.kind === 'activated') activated += 1;
    }
    return activated;
  }
}

function actorFilter(filter: Record<string, unknown>, actor: Actor): never {
  return scopeToActor(filter, actor) as never;
}
