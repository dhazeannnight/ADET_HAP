import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

@Injectable()
export class ManagerGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    const role = String(ctx.switchToHttp().getRequest().user?.role ?? '').toLowerCase();
    if (role !== 'manager' && role !== 'admin') throw new ForbiddenException('Managers only.');
    return true;
  }
}