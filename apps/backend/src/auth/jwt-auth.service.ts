import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';

export interface JWTPayload {
  sub: string; // userId, or referrer id for a partner session
  email: string;
  role: string;
  /** Admin access version — session revoked when it diverges from User.adminAccessVersion */
  aav?: number;
  /** Set on affiliate portal sessions. These tokens are not homeowner or admin sessions. */
  kind?: 'partner';
  referrerId?: string;
  /** Job-chat invite session. Revoked when admin sends a new link. */
  sid?: string;
  iat?: number;
  exp?: number;
}

@Injectable()
export class JwtAuthService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  /**
   * Verify JWT token and extract payload
   */
  async verifyToken(token: string): Promise<JWTPayload> {
    try {
      const secret = this.configService.get<string>('JWT_SECRET');
      if (!secret) {
        throw new Error('JWT_SECRET is not configured');
      }

      const payload = await this.jwtService.verifyAsync<JWTPayload>(token, {
        secret,
      });

      return payload;
    } catch (error) {
      throw new UnauthorizedException('Invalid or expired token');
    }
  }

  /**
   * Issue a signed JWT for an authenticated user session.
   */
  async generateToken(
    userId: string,
    email: string,
    role: string,
    expiresIn = '30d',
    aav?: number,
    sessionId?: string,
  ): Promise<string> {
    const payload: JWTPayload = {
      sub: userId,
      email,
      role,
      ...(role === 'admin' && aav !== undefined ? { aav } : {}),
      ...(sessionId ? { sid: sessionId } : {}),
    };

    const secret = this.configService.get<string>('JWT_SECRET');
    if (!secret) {
      throw new Error('JWT_SECRET is not configured');
    }

    return this.jwtService.signAsync(payload, {
      secret,
      expiresIn,
    });
  }

  /**
   * Affiliate portal session. `sub` is the referrer id, not a homeowner or admin user id.
   */
  async generatePartnerToken(referrerId: string, email: string): Promise<string> {
    const secret = this.configService.get<string>('JWT_SECRET');
    if (!secret) {
      throw new Error('JWT_SECRET is not configured');
    }
    const payload: JWTPayload = {
      sub: referrerId,
      email,
      role: 'partner',
      kind: 'partner',
      referrerId,
    };
    return this.jwtService.signAsync(payload, {
      secret,
      expiresIn: '30d',
    });
  }

  /**
   * Extract token from Socket.io handshake
   */
  extractTokenFromHandshake(auth: any): string | null {
    // Try different ways tokens might be passed
    if (auth?.token) {
      return auth.token;
    }
    if (auth?.authorization) {
      // Handle "Bearer <token>" format
      const parts = auth.authorization.split(' ');
      if (parts.length === 2 && parts[0] === 'Bearer') {
        return parts[1];
      }
      return auth.authorization;
    }
    return null;
  }
}
