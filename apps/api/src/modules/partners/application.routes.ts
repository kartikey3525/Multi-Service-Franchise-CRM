import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { registerApiRoute } from '../identity/permissions.js';
import { PartnerApplicationService } from './application.repository.js';

const locationSchema = z.object({
  state: z.string().trim().min(1).max(80),
  pin: z
    .string()
    .trim()
    .regex(/^\d{6}$/u),
  invitationToken: z.string().min(32).max(128).optional(),
});
const submitSchema = z.object({
  applicantName: z.string().trim().min(1).max(160),
  email: z.string().trim().email().max(320),
  mobile: z.string().trim().min(5).max(32),
  businessName: z.string().trim().min(1).max(200),
  city: z.string().trim().min(1).max(120),
  state: z.string().trim().min(1).max(80),
  pin: z
    .string()
    .trim()
    .regex(/^\d{6}$/u),
  documents: z
    .array(z.object({ contentType: z.string().max(100), size: z.number().int().positive() }))
    .max(5)
    .default([]),
});
const verifySchema = z.object({ token: z.string().min(32).max(128) });

export function createPublicApplicationRouter(service: PartnerApplicationService): Router {
  const router = Router();
  registerApiRoute(
    router,
    'post',
    '/public/applications/availability',
    { kind: 'public' },
    async (request, response, next) => {
      try {
        const parsed = locationSchema.safeParse(request.body);
        if (!parsed.success)
          return response
            .status(400)
            .json({ code: 'INVALID_REQUEST', message: 'Enter a valid state and six-digit PIN.' });
        return response.json({
          available: await service.availability(parsed.data.state, parsed.data.pin),
        });
      } catch (error) {
        return next(error);
      }
    },
  );
  registerApiRoute(
    router,
    'post',
    '/public/applications',
    { kind: 'public' },
    async (request, response, next) => {
      try {
        const parsed = submitSchema.safeParse(request.body);
        if (!parsed.success)
          return response.status(400).json({
            code: 'INVALID_REQUEST',
            message: 'Check the application details and document metadata.',
          });
        const result = await service.submit(parsed.data);
        return response.status(202).json(result);
      } catch (error) {
        if (error instanceof Error && error.message === 'TERRITORY_UNAVAILABLE')
          return response.status(422).json({
            code: 'TERRITORY_UNAVAILABLE',
            message: 'Applications are not currently available for this location.',
          });
        if (error instanceof Error && error.message === 'INVALID_INVITATION')
          return response
            .status(422)
            .json({ code: error.message, message: 'This invitation is invalid or expired.' });
        if (error instanceof Error && error.message === 'INVALID_DOCUMENT')
          return response.status(400).json({
            code: 'INVALID_DOCUMENT',
            message: 'Use a PDF, JPEG, or PNG no larger than 10 MB.',
          });
        return next(error);
      }
    },
  );
  const verify: RequestHandler = async (request, response, next) => {
    try {
      const parsed = verifySchema.safeParse(
        request.method === 'GET' ? request.query : request.body,
      );
      if (!parsed.success)
        return response
          .status(400)
          .json({ code: 'INVALID_TOKEN', message: 'The verification link is invalid or expired.' });
      const verified = await service.verify(parsed.data.token);
      return response.status(verified ? 200 : 400).json({
        verified,
        message: verified ? 'Email verified.' : 'The verification link is invalid or expired.',
      });
    } catch (error) {
      return next(error);
    }
  };
  registerApiRoute(router, 'get', '/public/applications/verify-email', { kind: 'public' }, verify);
  return router;
}
