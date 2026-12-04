import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import argon2 from 'argon2';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import type { UserKind } from './models.js';
import { decryptField, encryptField } from './field-encryption.js';
import { createOtpAuthUrl, createRecoveryCodes, createTotpSecret, verifyTotp } from './totp.js';
import type { PasswordResetService } from '../notifications/email.service.js';
import { registerApiRoute } from './permissions.js';
import { createActor, type ActorRepository } from './actor.js';
import type { PermissionResolver } from './permissions.js';

const loginSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(1).max(1_024),
  totpCode: z
    .string()
    .regex(/^\d{6}$/u)
    .optional(),
  recoveryCode: z
    .string()
    .regex(/^[a-f0-9]{5}(?:-[a-f0-9]{5}){3}$/iu)
    .optional(),
});
const codeSchema = z.object({ code: z.string().regex(/^\d{6}$/u) });
const forgotSchema = z.object({
  email: z.string().trim().email().max(320),
  kind: z.enum(['admin', 'partner']),
});
const resetSchema = z.object({
  token: z.string().min(32).max(128),
  password: z.string().min(12).max(1_024),
});

export type LoginUser = Readonly<{
  id: string;
  email: string;
  name: string;
  kind: UserKind;
  status: 'active' | 'suspended' | 'disabled';
  passwordHash: string;
  failedLogins: number;
  lockedUntil?: Date | null;
  totpEnabled: boolean;
  totpSecretEnc?: string;
  recoveryCodeHashes: string[];
  authVersion: number;
}>;

export interface LoginUserRepository {
  findByEmailAndKind(email: string, kind: UserKind): Promise<LoginUser | null>;
  findById(userId: string): Promise<LoginUser | null>;
  recordFailure(userId: string, attempts: number, lockedUntil: Date): Promise<void>;
  recordSuccess(userId: string, at: Date): Promise<void>;
  setTotpSecret(userId: string, secret: string, kind: UserKind): Promise<void>;
  enableTotp(userId: string, hashes: string[], kind: UserKind): Promise<void>;
  consumeRecoveryCode(userId: string, hash: string): Promise<boolean>;
  updatePassword(userId: string, passwordHash: string): Promise<void>;
}

export interface SessionRedis {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, options: { EX: number }): Promise<unknown>;
  del(key: string): Promise<number>;
}

export type AuthConfig = Readonly<{
  NODE_ENV: string;
  ADMIN_SESSION_TTL_SECONDS: number;
  PARTNER_SESSION_TTL_SECONDS: number;
  AUTH_LOCKOUT_ATTEMPTS: number;
  AUTH_LOCKOUT_MINUTES: number;
  APP_BASE_URL: string;
  FIELD_ENCRYPTION_KEY: string;
}>;

type SessionData = Readonly<{
  userId: string;
  kind: UserKind;
  csrfToken: string;
  authVersion?: number;
  setupRequired?: boolean;
  totpVerified?: boolean;
}>;
type ActiveSession = SessionData &
  Readonly<{ cookieName: string; redisKey: string; token: string }>;

const cookieNames: Record<UserKind, string> = {
  admin: 'crm_admin_session',
  partner: 'crm_partner_session',
};

function sessionTtl(config: AuthConfig, kind: UserKind): number {
  return kind === 'admin' ? config.ADMIN_SESSION_TTL_SECONDS : config.PARTNER_SESSION_TTL_SECONDS;
}

function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.cookie;
  if (!header) return undefined;
  for (const item of header.split(';')) {
    const separator = item.indexOf('=');
    if (separator < 0) continue;
    if (item.slice(0, separator).trim() === name) return item.slice(separator + 1).trim();
  }
  return undefined;
}

function sessionKey(token: string, kind: UserKind): string {
  const digest = createHash('sha256').update(token).digest('hex');
  return `crm:session:${kind}:${digest}`;
}

function fail(response: Response, status: number, code: string, message: string): void {
  response.status(status).json({ code, message });
}

function csrfMatches(provided: string | undefined, expected: string): boolean {
  if (!provided) return false;
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function loadSession(
  request: Request,
  redis: SessionRedis,
  kind?: UserKind,
): Promise<ActiveSession | null> {
  const candidates = kind ? [kind] : (['admin', 'partner'] as const);
  for (const candidate of candidates) {
    const cookieName = cookieNames[candidate];
    const token = readCookie(request, cookieName);
    if (!token) continue;
    const redisKey = sessionKey(token, candidate);
    const serialized = await redis.get(redisKey);
    if (!serialized) continue;
    const session = JSON.parse(serialized) as SessionData;
    if (session.kind !== candidate || !session.userId || !session.csrfToken) continue;
    return { ...session, cookieName, redisKey, token };
  }
  return null;
}

export function createAuthRouter(
  users: LoginUserRepository,
  redis: SessionRedis,
  config: AuthConfig,
  passwordResets?: PasswordResetService,
  permissions?: PermissionResolver,
): Router {
  const router = Router();

  async function login(request: Request, response: Response, kind: UserKind): Promise<void> {
    const origin = request.get('origin');
    if (origin && origin !== new URL(config.APP_BASE_URL).origin) {
      fail(response, 403, 'ORIGIN_FORBIDDEN', 'Request origin is not allowed');
      return;
    }

    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      fail(response, 400, 'INVALID_REQUEST', 'Email and password are required');
      return;
    }

    const user = await users.findByEmailAndKind(parsed.data.email.toLowerCase(), kind);
    const now = new Date();
    if (
      !user ||
      user.status !== 'active' ||
      (user.lockedUntil && user.lockedUntil.getTime() > now.getTime())
    ) {
      fail(response, 401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
      return;
    }

    let passwordMatches = false;
    try {
      passwordMatches = await argon2.verify(user.passwordHash, parsed.data.password);
    } catch {
      passwordMatches = false;
    }

    if (!passwordMatches) {
      const lockedUntil = new Date(now.getTime() + config.AUTH_LOCKOUT_MINUTES * 60_000);
      await users.recordFailure(user.id, config.AUTH_LOCKOUT_ATTEMPTS, lockedUntil);
      fail(response, 401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
      return;
    }

    let setupRequired = false;
    if (user.totpEnabled) {
      let secondFactorMatches = false;
      if (parsed.data.totpCode && user.totpSecretEnc) {
        try {
          secondFactorMatches = verifyTotp(
            decryptField(user.totpSecretEnc, config.FIELD_ENCRYPTION_KEY),
            parsed.data.totpCode,
          );
        } catch {
          secondFactorMatches = false;
        }
      } else if (parsed.data.recoveryCode) {
        for (const codeHash of user.recoveryCodeHashes) {
          if (await argon2.verify(codeHash, parsed.data.recoveryCode).catch(() => false)) {
            secondFactorMatches = await users.consumeRecoveryCode(user.id, codeHash);
            break;
          }
        }
      }
      if (!secondFactorMatches) {
        const lockedUntil = new Date(now.getTime() + config.AUTH_LOCKOUT_MINUTES * 60_000);
        await users.recordFailure(user.id, config.AUTH_LOCKOUT_ATTEMPTS, lockedUntil);
        fail(
          response,
          401,
          parsed.data.totpCode || parsed.data.recoveryCode
            ? 'INVALID_SECOND_FACTOR'
            : 'TOTP_REQUIRED',
          'A valid authenticator or recovery code is required',
        );
        return;
      }
    } else if (kind === 'admin') {
      setupRequired = true;
    }

    await users.recordSuccess(user.id, now);
    const token = randomBytes(32).toString('base64url');
    const csrfToken = randomBytes(32).toString('base64url');
    const redisKey = sessionKey(token, kind);
    await redis.set(
      redisKey,
      JSON.stringify({
        userId: user.id,
        kind,
        csrfToken,
        authVersion: user.authVersion ?? 0,
        ...(kind === 'admin' ? { setupRequired, totpVerified: !setupRequired } : {}),
      }),
      {
        EX: sessionTtl(config, kind),
      },
    );

    response.cookie(cookieNames[kind], token, {
      httpOnly: true,
      secure: config.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/',
      maxAge: sessionTtl(config, kind) * 1_000,
    });
    response.json({
      user: { id: user.id, email: user.email, name: user.name, kind: user.kind },
      csrfToken,
      ...(kind === 'admin' ? { setupRequired } : {}),
    });
  }

  registerApiRoute(
    router,
    'post',
    '/admin/login',
    { kind: 'public' },
    async (request, response, next) => {
      try {
        await login(request, response, 'admin');
      } catch (error) {
        next(error);
      }
    },
  );
  registerApiRoute(
    router,
    'post',
    '/partner/login',
    { kind: 'public' },
    async (request, response, next) => {
      try {
        await login(request, response, 'partner');
      } catch (error) {
        next(error);
      }
    },
  );

  registerApiRoute(router, 'get', '/me', { kind: 'session' }, async (request, response, next) => {
    try {
      const session = await loadSession(request, redis);
      if (!session) return fail(response, 401, 'UNAUTHENTICATED', 'A valid session is required');
      const user = await users.findById(session.userId);
      if (!user || user.kind !== session.kind) {
        return fail(response, 401, 'UNAUTHENTICATED', 'A valid session is required');
      }
      response.json({
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          kind: user.kind,
          totpEnabled: user.totpEnabled,
        },
        csrfToken: session.csrfToken,
        permissions: permissions
          ? [...(await permissions.permissionsForUser(user.id, user.kind))]
          : [],
        ...(session.kind === 'admin' ? { setupRequired: Boolean(session.setupRequired) } : {}),
      });
    } catch (error) {
      next(error);
    }
  });

  registerApiRoute(
    router,
    'post',
    '/password/forgot',
    { kind: 'public' },
    async (request, response, next) => {
      try {
        const parsed = forgotSchema.safeParse(request.body);
        if (!parsed.success)
          return fail(
            response,
            400,
            'INVALID_REQUEST',
            'A valid email and account type are required',
          );
        await passwordResets?.request(parsed.data.email, parsed.data.kind);
        response
          .status(202)
          .json({ message: 'If the account exists, a reset email will be sent.' });
      } catch (error) {
        next(error);
      }
    },
  );

  registerApiRoute(
    router,
    'post',
    '/password/reset',
    { kind: 'public' },
    async (request, response, next) => {
      try {
        const parsed = resetSchema.safeParse(request.body);
        if (!parsed.success)
          return fail(
            response,
            400,
            'INVALID_REQUEST',
            'A valid token and password of at least 12 characters are required',
          );
        if (
          !passwordResets ||
          !(await passwordResets.reset(parsed.data.token, parsed.data.password))
        ) {
          return fail(response, 400, 'RESET_TOKEN_INVALID', 'The reset link is invalid or expired');
        }
        response.status(204).end();
      } catch (error) {
        next(error);
      }
    },
  );

  registerApiRoute(
    router,
    'post',
    '/admin/2fa/setup',
    { kind: 'session' },
    async (request, response, next) => {
      try {
        const session = await loadSession(request, redis, 'admin');
        if (!session)
          return fail(response, 401, 'UNAUTHENTICATED', 'A valid admin session is required');
        if (!session.setupRequired)
          return fail(
            response,
            409,
            'TOTP_ALREADY_ENABLED',
            'Authenticator setup is not available',
          );
        const user = await users.findById(session.userId);
        if (!user || user.kind !== 'admin')
          return fail(response, 401, 'UNAUTHENTICATED', 'A valid admin session is required');
        const secret = createTotpSecret();
        await users.setTotpSecret(
          user.id,
          encryptField(secret, config.FIELD_ENCRYPTION_KEY),
          'admin',
        );
        response.json({ secret, otpauthUrl: createOtpAuthUrl(secret, user.email) });
      } catch (error) {
        next(error);
      }
    },
  );

  registerApiRoute(
    router,
    'post',
    '/admin/2fa/verify',
    { kind: 'session' },
    async (request, response, next) => {
      try {
        const session = await loadSession(request, redis, 'admin');
        if (!session)
          return fail(response, 401, 'UNAUTHENTICATED', 'A valid admin session is required');
        if (!session.setupRequired)
          return fail(
            response,
            409,
            'TOTP_ALREADY_ENABLED',
            'Authenticator setup is not available',
          );
        const parsed = codeSchema.safeParse(request.body);
        if (!parsed.success)
          return fail(response, 400, 'INVALID_REQUEST', 'A six digit code is required');
        const user = await users.findById(session.userId);
        if (!user?.totpSecretEnc)
          return fail(response, 409, 'TOTP_SETUP_REQUIRED', 'Start authenticator setup first');
        let valid = false;
        try {
          valid = verifyTotp(
            decryptField(user.totpSecretEnc, config.FIELD_ENCRYPTION_KEY),
            parsed.data.code,
          );
        } catch {
          valid = false;
        }
        if (!valid) return fail(response, 401, 'INVALID_TOTP', 'Authenticator code is incorrect');
        const recoveryCodes = createRecoveryCodes();
        await users.enableTotp(
          user.id,
          await Promise.all(
            recoveryCodes.map((code) => argon2.hash(code, { type: argon2.argon2id })),
          ),
          'admin',
        );
        await redis.set(
          session.redisKey,
          JSON.stringify({
            userId: session.userId,
            kind: 'admin',
            csrfToken: session.csrfToken,
            setupRequired: false,
            totpVerified: true,
          }),
          { EX: sessionTtl(config, 'admin') },
        );
        response.json({ recoveryCodes });
      } catch (error) {
        next(error);
      }
    },
  );

  registerApiRoute(
    router,
    'post',
    '/partner/2fa/setup',
    { kind: 'session' },
    async (request, response, next) => {
      try {
        const session = await loadSession(request, redis, 'partner');
        if (!session)
          return fail(response, 401, 'UNAUTHENTICATED', 'A valid partner session is required');
        const user = await users.findById(session.userId);
        if (!user || user.kind !== 'partner')
          return fail(response, 401, 'UNAUTHENTICATED', 'A valid partner session is required');
        if (user.totpEnabled)
          return fail(response, 409, 'TOTP_ALREADY_ENABLED', 'Authenticator is already enabled');
        const secret = createTotpSecret();
        await users.setTotpSecret(
          user.id,
          encryptField(secret, config.FIELD_ENCRYPTION_KEY),
          'partner',
        );
        response.json({ secret, otpauthUrl: createOtpAuthUrl(secret, user.email) });
      } catch (error) {
        next(error);
      }
    },
  );

  registerApiRoute(
    router,
    'post',
    '/partner/2fa/verify',
    { kind: 'session' },
    async (request, response, next) => {
      try {
        const session = await loadSession(request, redis, 'partner');
        if (!session)
          return fail(response, 401, 'UNAUTHENTICATED', 'A valid partner session is required');
        const parsed = codeSchema.safeParse(request.body);
        if (!parsed.success)
          return fail(response, 400, 'INVALID_REQUEST', 'A six digit code is required');
        const user = await users.findById(session.userId);
        if (!user || user.kind !== 'partner')
          return fail(response, 401, 'UNAUTHENTICATED', 'A valid partner session is required');
        if (user.totpEnabled)
          return fail(response, 409, 'TOTP_ALREADY_ENABLED', 'Authenticator is already enabled');
        if (!user.totpSecretEnc)
          return fail(response, 409, 'TOTP_SETUP_REQUIRED', 'Start authenticator setup first');
        const valid = verifyTotp(
          decryptField(user.totpSecretEnc, config.FIELD_ENCRYPTION_KEY),
          parsed.data.code,
        );
        if (!valid) return fail(response, 401, 'INVALID_TOTP', 'Authenticator code is incorrect');
        const recoveryCodes = createRecoveryCodes();
        await users.enableTotp(
          user.id,
          await Promise.all(
            recoveryCodes.map((code) => argon2.hash(code, { type: argon2.argon2id })),
          ),
          'partner',
        );
        response.json({ recoveryCodes });
      } catch (error) {
        next(error);
      }
    },
  );

  registerApiRoute(
    router,
    'post',
    '/logout',
    { kind: 'session' },
    async (request, response, next) => {
      try {
        const session = await loadSession(request, redis);
        if (!session) {
          fail(response, 401, 'UNAUTHENTICATED', 'A valid session is required');
          return;
        }
        if (!csrfMatches(request.get('x-csrf-token'), session.csrfToken)) {
          fail(response, 403, 'CSRF_INVALID', 'A valid CSRF token is required');
          return;
        }
        await redis.del(session.redisKey);
        response.clearCookie(session.cookieName, {
          httpOnly: true,
          secure: config.NODE_ENV === 'production',
          sameSite: 'strict',
          path: '/',
        });
        response.status(204).end();
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}

export function createCsrfProtection(redis: SessionRedis): RequestHandler {
  return (request, response, next) => {
    if (request.path.startsWith('/public/')) {
      next();
      return;
    }
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      next();
      return;
    }
    if (
      request.method === 'POST' &&
      [
        '/auth/admin/login',
        '/auth/partner/login',
        '/auth/password/forgot',
        '/auth/password/reset',
      ].includes(request.path)
    ) {
      next();
      return;
    }

    void loadSession(request, redis)
      .then((session) => {
        if (!session) {
          fail(response, 401, 'UNAUTHENTICATED', 'A valid session is required');
          return;
        }
        if (!csrfMatches(request.get('x-csrf-token'), session.csrfToken)) {
          fail(response, 403, 'CSRF_INVALID', 'A valid CSRF token is required');
          return;
        }
        next();
      })
      .catch(next);
  };
}

export function createAuthenticationProtection(
  redis: SessionRedis,
  actors?: ActorRepository,
): RequestHandler {
  return (request, response, next) => {
    if (request.path.startsWith('/public/')) return next();
    if (request.method === 'GET' && request.path === '/plans') return next();
    if (
      request.method === 'POST' &&
      [
        '/auth/admin/login',
        '/auth/partner/login',
        '/auth/password/forgot',
        '/auth/password/reset',
      ].includes(request.path)
    )
      return next();
    void loadSession(request, redis)
      .then((session) => {
        if (!session) return fail(response, 401, 'UNAUTHENTICATED', 'A valid session is required');
        if (
          session.kind === 'admin' &&
          session.setupRequired &&
          !['/auth/admin/2fa/setup', '/auth/admin/2fa/verify'].includes(request.path)
        ) {
          return fail(response, 403, 'TOTP_SETUP_REQUIRED', 'Authenticator setup is required');
        }
        return (
          actors
            ? actors.findActor(session.userId, session.kind, session.authVersion ?? 0)
            : Promise.resolve(createActor({ userId: session.userId, kind: session.kind }))
        ).then((actor) => {
          if (!actor) {
            fail(response, 401, 'UNAUTHENTICATED', 'A valid session is required');
            return;
          }
          response.locals.actor = actor;
          next();
        });
      })
      .catch(next);
  };
}
