import { Router, type Router as ExpressRouter, type RequestHandler } from 'express';
import { z } from 'zod';
import { registerApiRoute, type PermissionResolver } from '../identity/permissions.js';
import { type Actor } from '../identity/actor.js';
import { MongooseRemindersRepository } from '../crm/reminders.repository.js';
import type { TicketsRepository } from '../support/tickets.repository.js';
import { MongooseOrderNotificationRepository } from './order-notifications.js';
import { emailTypes, readEmailPreferences, writeEmailPreference } from './preferences.js';

const objectId = z.string().regex(/^[0-9a-f]{24}$/u);
const ordersRead = z.object({ source: z.literal('orders'), id: objectId });
const remindersRead = z.object({ source: z.literal('reminders'), id: objectId });
const supportRead = z.object({
  source: z.literal('support'),
  id: z.string().regex(/^support:[a-f0-9]{64}$/u),
});
const readRequest = z
  .object({
    items: z
      .array(z.discriminatedUnion('source', [ordersRead, remindersRead, supportRead]))
      .max(50),
  })
  .strict();
const preference = z.object({ enabled: z.boolean() }).strict();

export function createNotificationCentreRouter(
  permissions: PermissionResolver,
  support: Pick<TicketsRepository, 'inbox' | 'markInboxRead'>,
): ExpressRouter {
  const router = Router();
  const orders = new MongooseOrderNotificationRepository();
  const reminders = new MongooseRemindersRepository();
  function add(
    method: 'get' | 'post' | 'put',
    path: string,
    handle: (
      actor: Actor,
      request: Parameters<RequestHandler>[0],
      response: Parameters<RequestHandler>[1],
    ) => Promise<unknown>,
  ) {
    registerApiRoute(
      router,
      method,
      '/notification-centre' + path,
      { kind: 'session' },
      async (req, res, next) => {
        res.setHeader('Cache-Control', 'private, no-store');
        const actor = res.locals.actor as Actor | undefined;
        if (
          !actor ||
          !objectId.safeParse(actor.userId).success ||
          (actor.kind === 'partner' && !actor.partnerId)
        )
          return res.status(401).json({ code: 'UNAUTHENTICATED' });
        try {
          return await handle(actor, req, res);
        } catch (error) {
          return next(error);
        }
      },
    );
  }
  async function sources(actor: Actor) {
    const granted = await permissions.permissionsForUser(actor.userId, actor.kind);
    return {
      orders: granted.has('orders.view'),
      reminders: actor.kind === 'partner' && granted.has('customers.view'),
      support: granted.has('support.view'),
    };
  }
  async function inbox(actor: Actor, countOnly: boolean) {
    const allowed = await sources(actor);
    const [orderCount, reminderCount, supportInbox] = await Promise.all([
      allowed.orders ? orders.unreadCount(actor) : 0,
      allowed.reminders ? reminders.unreadCount(actor) : 0,
      allowed.support ? support.inbox(actor, countOnly) : { items: [], unread: 0 },
    ]);
    const unread = orderCount + reminderCount + supportInbox.unread;
    if (countOnly) return { unread };
    const [orderItems, reminderItems] = await Promise.all([
      allowed.orders ? orders.list(actor, 50, true) : [],
      allowed.reminders ? reminders.notifications(actor, true) : [],
    ]);
    const items = [
      ...orderItems.map((item) => ({ ...item, source: 'orders' })),
      ...reminderItems.map(({ id, readAt, createdAt, href }) => ({
        id,
        readAt,
        createdAt,
        href,
        source: 'reminders',
      })),
      ...supportInbox.items.map((item) => ({
        id: item._id,
        readAt: item.readAt ?? null,
        createdAt: item.createdAt,
        source: 'support',
        href: `/${actor.kind}/tickets`,
      })),
    ].sort(
      (left, right) =>
        Number(Boolean(left.readAt)) - Number(Boolean(right.readAt)) ||
        +new Date(right.createdAt) - +new Date(left.createdAt) ||
        left.id.localeCompare(right.id),
    );
    return { unread, items: items.slice(0, 50) };
  }

  add('get', '', async (actor, _req, res) => res.json(await inbox(actor, false)));
  add('get', '/unread', async (actor, _req, res) => res.json(await inbox(actor, true)));
  add('post', '/read', async (actor, req, res) => {
    const parsed = readRequest.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ code: 'INVALID_NOTIFICATION_IDS' });
    const allowed = await sources(actor);
    const ids = (source: keyof typeof allowed) =>
      parsed.data.items.filter((item) => item.source === source).map((item) => item.id);
    if (allowed.orders) await orders.markRead(actor, ids('orders'));
    if (allowed.reminders) await reminders.markNotificationsRead(actor, ids('reminders'));
    if (allowed.support && ids('support').length)
      await support.markInboxRead(actor, ids('support'));
    return res.status(204).end();
  });
  add('get', '/preferences', async (actor, _req, res) =>
    res.json(await readEmailPreferences(actor)),
  );
  add('put', '/preferences/:type', async (actor, req, res) => {
    const type = z.enum(emailTypes).safeParse(req.params.type);
    const parsed = preference.safeParse(req.body);
    if (!type.success || !parsed.success)
      return res.status(400).json({ code: 'INVALID_NOTIFICATION_PREFERENCE' });
    await writeEmailPreference(actor, type.data, parsed.data.enabled);
    return res.status(204).end();
  });
  return router;
}
