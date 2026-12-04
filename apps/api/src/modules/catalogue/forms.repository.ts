import mongoose, { Types } from 'mongoose';
import { ServiceModel, ServiceFormModel } from './models.js';

export class MongooseServiceFormsRepository {
  async list(serviceId: string) {
    const rows = await ServiceFormModel.find({ serviceId: new Types.ObjectId(serviceId) })
      .sort({ version: -1 })
      .lean()
      .exec();
    return rows.map((row) => ({
      id: String(row._id),
      serviceId: String(row.serviceId),
      version: row.version,
      schema: row.schema,
      published: row.published,
      publishedAt: row.publishedAt ?? null,
    }));
  }

  async appendVersion(serviceId: string, schema: Record<string, unknown>, published: boolean) {
    const session = await mongoose.startSession();
    let created: { _id: Types.ObjectId; version: number; publishedAt?: Date } | undefined;
    try {
      await session.withTransaction(async () => {
        const service = await ServiceModel.findOne({
          _id: serviceId,
          archivedAt: { $exists: false },
        })
          .session(session)
          .lean()
          .exec();
        if (!service) throw new Error('SERVICE_NOT_FOUND');
        const latest = await ServiceFormModel.findOne({ serviceId: new Types.ObjectId(serviceId) })
          .sort({ version: -1 })
          .select('version')
          .session(session)
          .lean()
          .exec();
        const version = (latest?.version ?? 0) + 1;
        const [row] = await ServiceFormModel.create(
          [
            {
              serviceId: new Types.ObjectId(serviceId),
              version,
              schema,
              published,
              ...(published ? { publishedAt: new Date() } : {}),
            },
          ],
          { session },
        );
        created = {
          _id: row!._id,
          version: row!.version,
          ...(row!.publishedAt ? { publishedAt: row!.publishedAt } : {}),
        };
      });
    } finally {
      await session.endSession();
    }
    if (!created) throw new Error('FORM_VERSION_NOT_CREATED');
    return {
      id: String(created._id),
      serviceId,
      version: created.version,
      schema,
      published,
      publishedAt: created.publishedAt ?? null,
    };
  }
}
