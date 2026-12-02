import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

@Injectable()
export class StaffGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    const role = String(ctx.switchToHttp().getRequest().user?.role ?? '').toLowerCase();
    if (!role || role === 'user') throw new ForbiddenException('Staff access only.');
    return true;
  }
}