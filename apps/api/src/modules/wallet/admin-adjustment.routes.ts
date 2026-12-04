import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { AdminWalletAdjustmentService } from './adjustment.service.js';

const adjustmentSchema = z
  .object({
    amountPaise: z
      .number()
      .int()
      .safe()
      .refine((amount) => amount !== 0),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export function createAdminWalletAdjustmentRouter(
  service: AdminWalletAdjustmentService,
  permissions: PermissionResolver,
): Router {
  const router = Router();
  const adjust: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'admin')
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Admin session required.',
        });
      const parsed = adjustmentSchema.safeParse(request.body);
      const idempotencyKey = request.header('Idempotency-Key');
      if (
        !parsed.success ||
        !idempotencyKey ||
        idempotencyKey.length < 16 ||
        idempotencyKey.length > 200
      )
        return response.status(400).json({
          code: 'INVALID_WALLET_ADJUSTMENT',
          message: 'A non-zero amount, reason, and idempotency key are required.',
        });
      response.json(
        await service.adjust(actor, {
          partnerId: typeof request.params.partnerId === 'string' ? request.params.partnerId : '',
          ...parsed.data,
          idempotencyKey,
        }),
      );
    } catch (error) {
      if (error instanceof Error) {
        const mapped: Record<string, [number, string]> = {
          FORBIDDEN: [403, 'Finance role is required.'],
          INVALID_WALLET_ADJUSTMENT: [400, 'Adjustment details are invalid.'],
          WALLET_ADJUSTMENTS_DISABLED: [409, 'Wallet adjustments are not enabled.'],
          WALLET_NOT_FOUND: [404, 'Wallet was not found.'],
          INSUFFICIENT_AVAILABLE_BALANCE: [409, 'Adjustment exceeds available balance.'],
          IDEMPOTENCY_KEY_REUSED: [409, 'Idempotency key was used with different details.'],
        };
        const item = mapped[error.message];
        if (item) return response.status(item[0]).json({ code: error.message, message: item[1] });
      }
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/admin/wallet/:partnerId/adjustments',
    'wallet.adjust',
    permissions,
    adjust,
  );
  return router;
}
