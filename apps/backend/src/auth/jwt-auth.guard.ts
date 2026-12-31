import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtAuthService, JWTPayload } from './jwt-auth.service';
import { PrismaService } from '../prisma/prisma.service';
import { deviceSessionStillOpen } from '../verification-code/chat-code';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtAuthService: JwtAuthService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const token = this.extractTokenFromHeader(request);

    if (!token) {
      throw new UnauthorizedException('No token provided');
    }

    try {
      const payload: JWTPayload = await this.jwtAuthService.verifyToken(token);

      // Attach user payload to request for use in controllers / session guards
      if (payload.sid) {
        const device = await this.prisma.jobInviteDevice.findUnique({ where: { sessionId: payload.sid } });
        const access = device ? null : await this.prisma.projectAccessDevice.findUnique({ where: { sessionId: payload.sid } });
        const session = device || access;
        if (!deviceSessionStillOpen(session, payload.sub)) throw new UnauthorizedException('Invalid or expired token');
      }

      request.user = {
        sub: payload.sub, // userId, or referrer id when kind is partner
        email: payload.email,
        role: payload.role,
        aav: payload.aav,
        kind: payload.kind,
        referrerId: payload.referrerId,
        sid: payload.sid,
      };

      return true;
    } catch (error) {
      throw new UnauthorizedException('Invalid or expired token');
    }
  }

  private extractTokenFromHeader(request: any): string | null {
    const authHeader = request.headers?.authorization;
    if (!authHeader) {
      return null;
    }

    // Handle "Bearer <token>" format
    const parts = authHeader.split(' ');
    if (parts.length === 2 && parts[0] === 'Bearer') {
      return parts[1];
    }

    // Fallback: return the whole header if not in Bearer format
    return authHeader;
  }
}
