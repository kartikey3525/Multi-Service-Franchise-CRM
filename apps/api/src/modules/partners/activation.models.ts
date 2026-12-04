import mongoose, { Schema, type Model } from 'mongoose';

export type PartnerActivation = Readonly<{
  invoiceId: mongoose.Types.ObjectId;
  partnerId: mongoose.Types.ObjectId;
  walletId: mongoose.Types.ObjectId;
  ownerUserId: mongoose.Types.ObjectId;
  createdAt?: Date;
}>;

const schema = new Schema<PartnerActivation>(
  {
    invoiceId: { type: Schema.Types.ObjectId, required: true },
    partnerId: { type: Schema.Types.ObjectId, required: true },
    walletId: { type: Schema.Types.ObjectId, required: true },
    ownerUserId: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: true, versionKey: false, collection: 'partner_activations' },
);
schema.index({ invoiceId: 1 }, { unique: true, name: 'partner_activations_invoice_unique' });
schema.index({ partnerId: 1 }, { unique: true, name: 'partner_activations_partner_unique' });

export const PartnerActivationModel: Model<PartnerActivation> =
  mongoose.models.PartnerActivation ??
  mongoose.model<PartnerActivation>('PartnerActivation', schema, 'partner_activations');
