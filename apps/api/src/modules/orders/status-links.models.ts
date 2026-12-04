import mongoose, { Schema, type Connection, type Model } from 'mongoose';

export type CustomerStatusLink = Readonly<{
  orderId: mongoose.Types.ObjectId;
  partnerId: mongoose.Types.ObjectId;
  tokenHash: string;
  sharedOutputDocumentIds: readonly mongoose.Types.ObjectId[];
  createdBy: mongoose.Types.ObjectId;
  expiresAt: Date;
  revokedAt?: Date;
  generation: number;
}>;

const schema = new Schema<CustomerStatusLink>(
  {
    orderId: { type: Schema.Types.ObjectId, required: true },
    partnerId: { type: Schema.Types.ObjectId, required: true },
    tokenHash: { type: String, required: true, match: /^[a-f\d]{64}$/u, select: false },
    sharedOutputDocumentIds: [{ type: Schema.Types.ObjectId }],
    createdBy: { type: Schema.Types.ObjectId, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: Date,
    generation: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  },
  { timestamps: true, versionKey: false, collection: 'customer_status_links' },
);

schema.index({ orderId: 1 }, { unique: true, name: 'customer_status_link_order_unique' });
schema.index({ tokenHash: 1 }, { unique: true, name: 'customer_status_link_token_hash_unique' });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'customer_status_link_expiry' });
schema.index({ partnerId: 1, createdAt: -1 }, { name: 'customer_status_link_partner_created' });

export function customerStatusLinkModelFor(connection: Connection): Model<CustomerStatusLink> {
  return (
    (connection.models.CustomerStatusLink as Model<CustomerStatusLink> | undefined) ??
    connection.model<CustomerStatusLink>('CustomerStatusLink', schema, 'customer_status_links')
  );
}

export const CustomerStatusLinkModel = customerStatusLinkModelFor(mongoose.connection);
