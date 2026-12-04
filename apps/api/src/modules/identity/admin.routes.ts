import { Router, type RequestHandler } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { runAuditedMutation } from '../audit/audit.service.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { Actor } from './actor.js';
import type { UserKind } from './models.js';
import type { PermissionResolver } from './permissions.js';
import { registerPermissionRoute } from './permissions.js';
import { RoleModel, UserModel, UserRoleModel } from './models.js';

const idSchema = z.string().regex(/^[a-f\d]{24}$/iu);
const updateSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    mobile: z.string().trim().max(32).nullable().optional(),
    status: z.enum(['active', 'suspended', 'disabled']).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);
const rolesSchema = z.object({ roleIds: z.array(idSchema).max(16) }).strict();

export function createAdminIdentityRouter(
  permissions: PermissionResolver,
  audit: AuditRepository,
): Router {
  const router = Router();
  const listUsers: RequestHandler = async (request, response, next) => {
    try {
      const page = Math.max(1, Number(request.query.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(request.query.pageSize) || 20));
      const requestedKind = request.query.kind;
      const kind: UserKind | undefined =
        requestedKind === 'admin' || requestedKind === 'partner' ? requestedKind : undefined;
      const filter: { kind?: UserKind } = kind ? { kind } : {};
      const [users, total] = await Promise.all([
        UserModel.find(filter)
          .select('email name mobile kind status totpEnabled lastLoginAt createdAt')
          .sort({ createdAt: -1, _id: 1 })
          .skip((page - 1) * pageSize)
          .limit(pageSize)
          .lean()
          .exec(),
        UserModel.countDocuments(filter).exec(),
      ]);
      const assignments = await UserRoleModel.find({
        userId: { $in: users.map((user) => user._id) },
      })
        .lean()
        .exec();
      response.json({
        items: users.map((user) => ({
          id: String(user._id),
          email: user.email,
          name: user.name,
          mobile: user.mobile ?? null,
          kind: user.kind,
          status: user.status,
          totpEnabled: user.totpEnabled,
          lastLoginAt: user.lastLoginAt ?? null,
          roleIds: assignments
            .filter((assignment) => assignment.userId.equals(user._id))
            .map((assignment) => String(assignment.roleId)),
        })),
        page,
        pageSize,
        total,
      });
    } catch (error) {
      next(error);
    }
  };
  registerPermissionRoute(router, 'get', '/admin/users', 'users.view', permissions, listUsers);

  const listRoles: RequestHandler = async (_request, response, next) => {
    try {
      const roles = await RoleModel.find({})
        .select('key name kind permissions')
        .sort({ kind: 1, name: 1 })
        .lean()
        .exec();
      response.json({ items: roles.map((role) => ({ id: String(role._id), ...role })) });
    } catch (error) {
      next(error);
    }
  };
  registerPermissionRoute(router, 'get', '/admin/roles', 'users.view', permissions, listRoles);

  const updateUser: RequestHandler = async (request, response, next) => {
    try {
      const parsedId = idSchema.safeParse(request.params.id);
      const parsed = updateSchema.safeParse(request.body);
      if (!parsedId.success || !parsed.success) {
        response.status(400).json({ code: 'INVALID_REQUEST', message: 'User update is invalid' });
        return;
      }
      const before = await UserModel.findById(parsedId.data)
        .select('name mobile kind status totpEnabled')
        .lean()
        .exec();
      if (!before) {
        response.status(404).json({ code: 'NOT_FOUND', message: 'User not found' });
        return;
      }
      const actor = response.locals.actor as Actor | undefined;
      if (!actor) {
        response
          .status(401)
          .json({ code: 'UNAUTHENTICATED', message: 'A valid session is required' });
        return;
      }
      if (
        String(before._id) === actor?.userId &&
        parsed.data.status &&
        parsed.data.status !== 'active'
      ) {
        response.status(409).json({
          code: 'SELF_DEACTIVATION_FORBIDDEN',
          message: 'Cannot deactivate the current admin',
        });
        return;
      }
      const updated = await runAuditedMutation(
        audit,
        {
          actor,
          action: 'identity.user.updated',
          entity: 'user',
          entityId: String(before._id),
          before: { status: before.status, totpEnabled: before.totpEnabled },
          ...(request.ip ? { ip: request.ip } : {}),
          ...(request.get('user-agent') ? { userAgent: request.get('user-agent')! } : {}),
        },
        async () => {
          const value = await UserModel.findByIdAndUpdate(
            parsedId.data,
            { $set: parsed.data },
            { new: true, runValidators: true },
          )
            .select('email name mobile kind status totpEnabled lastLoginAt')
            .lean()
            .exec();
          return {
            result: value,
            ...(value ? { after: { status: value.status, totpEnabled: value.totpEnabled } } : {}),
          };
        },
      );
      if (!updated) {
        response.status(404).json({ code: 'NOT_FOUND', message: 'User not found' });
        return;
      }
      response.json({
        id: String(updated._id),
        email: updated.email,
        name: updated.name,
        mobile: updated.mobile ?? null,
        kind: updated.kind,
        status: updated.status,
        totpEnabled: updated.totpEnabled,
        lastLoginAt: updated.lastLoginAt ?? null,
      });
    } catch (error) {
      next(error);
    }
  };
  registerPermissionRoute(
    router,
    'patch',
    '/admin/users/:id',
    'users.manage',
    permissions,
    updateUser,
  );

  const assignRoles: RequestHandler = async (request, response, next) => {
    try {
      const parsedId = idSchema.safeParse(request.params.id);
      const parsed = rolesSchema.safeParse(request.body);
      if (!parsedId.success || !parsed.success) {
        response
          .status(400)
          .json({ code: 'INVALID_REQUEST', message: 'Role assignment is invalid' });
        return;
      }
      const userId = new Types.ObjectId(parsedId.data);
      const user = await UserModel.findById(userId).select('kind').lean().exec();
      if (!user) {
        response.status(404).json({ code: 'NOT_FOUND', message: 'User not found' });
        return;
      }
      const roleIds = [...new Set(parsed.data.roleIds)];
      const roles = await RoleModel.find({
        _id: { $in: roleIds.map((id) => new Types.ObjectId(id)) },
        kind: user.kind,
      })
        .select('_id')
        .lean()
        .exec();
      if (roles.length !== roleIds.length) {
        response.status(400).json({
          code: 'INVALID_ROLE_ASSIGNMENT',
          message: 'Roles must exist and match user kind',
        });
        return;
      }
      const beforeAssignments = await UserRoleModel.find({ userId }).select('roleId').lean().exec();
      const before = beforeAssignments.map((assignment) => String(assignment.roleId));
      await runAuditedMutation(
        audit,
        {
          actor: response.locals.actor as Actor,
          action: 'identity.user.roles_changed',
          entity: 'user',
          entityId: parsedId.data,
          before: { roleIds: before },
          ...(request.ip ? { ip: request.ip } : {}),
          ...(request.get('user-agent') ? { userAgent: request.get('user-agent')! } : {}),
        },
        async () => {
          await UserRoleModel.deleteMany({ userId }).exec();
          if (roleIds.length)
            await UserRoleModel.insertMany(
              roleIds.map((roleId) => ({ userId, roleId: new Types.ObjectId(roleId) })),
            );
          return { result: undefined, after: { roleIds } };
        },
      );
      response.json({ userId: parsedId.data, roleIds });
    } catch (error) {
      next(error);
    }
  };
  registerPermissionRoute(
    router,
    'put',
    '/admin/users/:id/roles',
    'roles.manage',
    permissions,
    assignRoles,
  );
  return router;
}
