import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  handleFirebaseSso,
  handleListSessions,
  handleLogin,
  handleLogout,
  handleMe,
  handleRefresh,
  handleRevokeSession,
} from '../controllers/auth.controller.ts';
import { verifyJWT } from '../middleware/auth.middleware.ts';

const authRouter = Router();

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    code: 'RATE_LIMIT_EXCEEDED',
    error: 'Too many authentication requests. Please wait a few minutes and try again.',
  },
});

authRouter.post('/login', authRateLimiter, handleLogin);
authRouter.post('/firebase-sso', authRateLimiter, handleFirebaseSso);
authRouter.post('/refresh', authRateLimiter, handleRefresh);
authRouter.post('/logout', handleLogout);
authRouter.get('/me', verifyJWT, handleMe);
authRouter.get('/sessions', verifyJWT, handleListSessions);
authRouter.delete('/sessions/:sessionId', verifyJWT, handleRevokeSession);

export { authRouter };
