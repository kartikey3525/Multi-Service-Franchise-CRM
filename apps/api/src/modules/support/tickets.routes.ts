import { Router, type Router as ExpressRouter, type RequestHandler } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { Actor } from '../identity/actor.js';
import { registerPermissionRoute, type PermissionResolver } from '../identity/permissions.js';
import { objectId, ticketStatuses } from './policy.js';
import { TicketError, TicketsRepository } from './tickets.repository.js';

const idSchema = z.string().regex(/^[a-f0-9]{64}$/u);
const status = z.enum(ticketStatuses);
const page = z
  .string()
  .regex(/^[1-9][0-9]{0,3}$/u)
  .transform(Number)
  .optional();
const listQuery = z.object({ status: status.optional(), page }).strict();
const detailQuery = z.object({ page }).strict();
const message = z
  .object({
    body: z.string().trim().min(1).max(3000),
    files: z
      .array(
        z
          .object({
            contentType: z.enum(['application/pdf', 'image/png', 'image/jpeg']),
            size: z
              .number()
              .int()
              .min(1)
              .max(5 * 1024 * 1024),
          })
          .strict(),
      )
      .max(5)
      .default([]),
  })
  .strict();
const create = message.extend({
  subject: z.string().trim().min(1).max(160),
  category: z.string().max(50),
  orderId: objectId.optional(),
});
const update = z.object({ status, assignedTo: objectId.optional() }).strict();
const retry = z.string().regex(/^[a-zA-Z0-9_-]{16,100}$/u);
function parse<T>(schema: z.ZodType<T>, value: unknown) {
  const result = schema.safeParse(value);
  if (!result.success) throw new TicketError(400, 'INVALID_SUPPORT_REQUEST');
  return result.data;
}

export function createTicketsRouter(
  permissions: PermissionResolver,
  repository: TicketsRepository,
  audit: AuditRepository,
): ExpressRouter {
  const router = Router();
  function add(
    kind: Actor['kind'],
    method: 'get' | 'post' | 'patch',
    path: string,
    write: boolean,
    action: (actor: Actor, request: Parameters<RequestHandler>[0]) => Promise<unknown>,
  ) {
    registerPermissionRoute(
      router,
      method,
      (kind === 'admin' ? '/admin' : '') + '/tickets' + path,
      write ? 'support.manage' : 'support.view',
      permissions,
      async (request, response) => {
        response.setHeader('Cache-Control', 'private, no-store');
        const actor = response.locals.actor as Actor | undefined;
        if (actor?.kind !== kind || !objectId.safeParse(actor.userId).success) {
          return response
            .status(actor ? 403 : 401)
            .json({ code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED' });
        }
        try {
          return response.json(await action(actor, request));
        } catch (error) {
          if (error instanceof TicketError)
            return response.status(error.status).json({ code: error.code });
          return response.status(500).json({ code: 'SUPPORT_REQUEST_FAILED' });
        }
      },
    );
  }
  async function record(actor: Actor, action: string, entityId: string) {
    await audit.append({
      actorUserId: new Types.ObjectId(actor.userId),
      action,
      entity: 'ticket',
      entityId,
    });
  }
  for (const kind of ['partner', 'admin'] as const) {
    add(kind, 'get', '', false, (actor, request) => {
      const query = parse(listQuery, request.query);
      return repository.list(actor, query.status, query.page);
    });
    add(kind, 'get', '/:id', false, (actor, request) =>
      repository.detail(
        actor,
        parse(idSchema, request.params.id),
        parse(detailQuery, request.query).page,
      ),
    );
    add(kind, 'post', '/:id/messages', true, async (actor, request) => {
      const result = await repository.write(
        actor,
        parse(retry, request.header('Idempotency-Key')),
        { ...parse(message, request.body), ticketId: parse(idSchema, request.params.id) },
      );
      if (!result.replayed) await record(actor, 'support.message.added', result.id);
      return result;
    });
    add(
      kind,
      'get',
      '/:id/messages/:messageId/attachments/:attachmentId/url',
      false,
      async (actor, request) => {
        const id = parse(idSchema, request.params.id);
        const result = await repository.download(
          actor,
          id,
          parse(idSchema, request.params.messageId),
          parse(z.uuid(), request.params.attachmentId),
        );
        await record(actor, 'support.attachment.accessed', id);
        return result;
      },
    );
  }
  add('partner', 'post', '', true, async (actor, request) => {
    const result = await repository.write(
      actor,
      parse(retry, request.header('Idempotency-Key')),
      parse(create, request.body),
    );
    if (!result.replayed) await record(actor, 'support.ticket.created', result.id);
    return result;
  });
  add('admin', 'patch', '/:id', true, async (actor, request) => {
    const id = parse(idSchema, request.params.id);
    const result = await repository.update(actor, id, parse(update, request.body));
    if (!result.replayed) await record(actor, 'support.ticket.updated', id);
    return result;
  });
  return router;
}
