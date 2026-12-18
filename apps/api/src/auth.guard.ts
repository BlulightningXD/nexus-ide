import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import type { AuthTokenPayload } from '@nexus/shared-types';
import { getJwtSecret, verifyJwt } from './auth.util';

@Injectable()
export class AuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const header: string = req.headers?.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : (req.query?.token as string | undefined) ?? '';
    if (!token) {
      throw new UnauthorizedException('Authentication token required');
    }
    const payload = verifyJwt(token, getJwtSecret());
    if (!payload || payload.type !== 'access') {
      throw new UnauthorizedException('Invalid or expired authentication token');
    }
    req.user = payload;
    return true;
  }
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthTokenPayload => {
    const req = ctx.switchToHttp().getRequest();
    return req.user;
  },
);
