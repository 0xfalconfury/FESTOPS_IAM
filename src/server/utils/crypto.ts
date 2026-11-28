import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';

const BCRYPT_ROUNDS = 12;
const ACCESS_TOKEN_TTL = '15m';
export const REFRESH_TOKEN_TTL_DAYS = 7;

function getAccessSecret(): string {
  return (
    process.env.JWT_ACCESS_SECRET ||
    `festops-access-${process.env.SQL_PASSWORD || 'local-dev-secret-2026'}`
  );
}

export interface AccessTokenPayload {
  sub: string;
  email: string;
  roles: string[];
  permissions: string[];
  type: 'access';
}

export interface PortalAccessTokenPayload {
  sub: string;
  email: string;
  userType: 'PARTICIPANT' | 'VOLUNTEER' | 'JUDGE';
  type: 'portal_access';
}

export async function hashPassword(plainPassword: string): Promise<string> {
  return bcrypt.hash(plainPassword, BCRYPT_ROUNDS);
}

export async function verifyPassword(
  plainPassword: string,
  passwordHash: string
): Promise<boolean> {
  return bcrypt.compare(plainPassword, passwordHash);
}

export function generateOpaqueRefreshToken(): string {
  return crypto.randomBytes(48).toString('base64url');
}

export function hashRefreshToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function signAccessToken(payload: Omit<AccessTokenPayload, 'type'>): string {
  return jwt.sign(
    {
      ...payload,
      type: 'access',
    },
    getAccessSecret(),
    {
      expiresIn: ACCESS_TOKEN_TTL,
      issuer: 'festops-iam',
      audience: 'festops-admin-portal',
    }
  );
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, getAccessSecret(), {
    issuer: 'festops-iam',
    audience: 'festops-admin-portal',
  }) as AccessTokenPayload;

  if (!decoded || decoded.type !== 'access' || !decoded.sub) {
    throw new Error('Invalid access token payload');
  }
  return decoded;
}

export function signPortalAccessToken(payload: Omit<PortalAccessTokenPayload, 'type'>): string {
  return jwt.sign(
    {
      ...payload,
      type: 'portal_access',
    },
    getAccessSecret(),
    {
      expiresIn: ACCESS_TOKEN_TTL,
      issuer: 'festops-iam',
      audience: 'festops-participant-portal',
    }
  );
}

export function verifyPortalAccessToken(token: string): PortalAccessTokenPayload {
  const decoded = jwt.verify(token, getAccessSecret(), {
    issuer: 'festops-iam',
    audience: 'festops-participant-portal',
  }) as PortalAccessTokenPayload;

  if (!decoded || decoded.type !== 'portal_access' || !decoded.sub) {
    throw new Error('Invalid portal access token payload');
  }
  return decoded;
}
