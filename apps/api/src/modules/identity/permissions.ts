import type { Application, RequestHandler, Router } from 'express';
import type { PermissionKey } from '@crm/shared';
import type { Actor } from './actor.js';

export type RouteAccess =
  | Readonly<{ kind: 'public' }>
  | Readonly<{ kind: 'session' }>
  | Readonly<{ kind: 'permission'; permission: PermissionKey }>;

type RouteLayer = {
  handle?: { stack?: RouteLayer[] };
  route?: {
    path: string;
    methods: Record<string, boolean>;
    crmAccess?: RouteAccess;
  };
};
type RouterSurface = Router | Application;

function routeStack(surface: RouterSurface): RouteLayer[] {
  const value = surface as unknown as { stack?: RouteLayer[]; router?: { stack?: RouteLayer[] } };
  const stack = value.stack ?? value.router?.stack;
  if (!stack) throw new Error('Express route stack is unavailable');
  return stack;
}

export type RouteDeclaration = Readonly<{
  method: string;
  path: string;
  access?: RouteAccess;
}>;

export function registerApiRoute(
  router: RouterSurface,
  method: 'get' | 'post' | 'patch' | 'put' | 'delete',
  path: string,
  access: RouteAccess,
  ...handlers: RequestHandler[]
): void {
  if (access.kind === 'permission') {
    throw new Error('Use registerPermissionRoute to bind a permission route to its guard');
  }
  registerRoute(router, method, path, access, handlers);
}

export function registerPermissionRoute(
  router: RouterSurface,
  method: 'get' | 'post' | 'patch' | 'put' | 'delete',
  path: string,
  permission: PermissionKey,
  resolver: PermissionResolver,
  ...handlers: RequestHandler[]
): void {
  registerRoute(router, method, path, { kind: 'permission', permission }, [
    RequirePermission(permission, resolver),
    ...handlers,
  ]);
}

function registerRoute(
  router: RouterSurface,
  method: 'get' | 'post' | 'patch' | 'put' | 'delete',
  path: string,
  access: RouteAccess,
  handlers: RequestHandler[],
): void {
  const registrar = router as unknown as Record<
    'get' | 'post' | 'patch' | 'put' | 'delete',
    (routePath: string, ...routeHandlers: RequestHandler[]) => unknown
  >;
  registrar[method](path, ...handlers);

  const layer = routeStack(router).at(-1);
  if (!layer?.route)
    throw new Error(`Route registration failed for ${method.toUpperCase()} ${path}`);
  layer.route.crmAccess = access;
}

export function listRouteDeclarations(router: RouterSurface): RouteDeclaration[] {
  const visited = new Set<RouteLayer[]>();
  const collect = (stack: RouteLayer[]): RouteDeclaration[] => {
    if (visited.has(stack)) return [];
    visited.add(stack);
    return stack.flatMap((layer) => {
      const own = layer.route
        ? Object.entries(layer.route.methods)
            .filter(([, enabled]) => enabled)
            .map(([method]) => ({
              method: method.toUpperCase(),
              path: layer.route!.path,
              ...(layer.route!.crmAccess ? { access: layer.route!.crmAccess } : {}),
            }))
        : [];
      const nested = layer.handle?.stack ? collect(layer.handle.stack) : [];
      return [...own, ...nested];
    });
  };
  return collect(routeStack(router));
}

export interface PermissionResolver {
  permissionsForUser(
    userId: string,
    kind: 'admin' | 'partner',
  ): Promise<ReadonlySet<PermissionKey>>;
}

export function RequirePermission(
  permission: PermissionKey,
  resolver: PermissionResolver,
): RequestHandler {
  return (request, response, next) => {
    const actor = response.locals.actor as Actor | undefined;
    if (!actor?.userId || !actor.kind) {
      response
        .status(401)
        .json({ code: 'UNAUTHENTICATED', message: 'A valid session is required' });
      return;
    }
    void resolver
      .permissionsForUser(actor.userId, actor.kind)
      .then((permissions) => {
        if (!permissions.has(permission)) {
          response.status(403).json({ code: 'FORBIDDEN', message: 'Permission denied' });
          return;
        }
        next();
      })
      .catch(next);
  };
}
