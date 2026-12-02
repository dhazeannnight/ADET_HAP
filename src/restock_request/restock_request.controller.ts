import { Controller, Get, Post, Put, Body, Param, UseGuards, Request } from '@nestjs/common';
import { RestockRequestService } from './restock_request.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { StaffGuard } from '../auth/staff.guard';
import { ManagerGuard } from '../auth/manager.guard';

@Controller('restock_request')
export class RestockRequestController {
  constructor(private svc: RestockRequestService) {}

  // staff: send a request (employee comes from the token)
  @UseGuards(JwtAuthGuard, StaffGuard)
  @Post()
  create(@Request() req: any, @Body() body: any) {
    return this.svc.create(req.user.userId, body);
  }

  // staff: only my own requests (must stay above ':id')
  @UseGuards(JwtAuthGuard, StaffGuard)
  @Get('mine')
  mine(@Request() req: any) {
    return this.svc.getMine(req.user.userId);
  }

  // manager: all requests
  @UseGuards(JwtAuthGuard, ManagerGuard)
  @Get()
  getAll() {
    return this.svc.getAll();
  }

  // manager: approve / decline / mark ordered
  @UseGuards(JwtAuthGuard, ManagerGuard)
  @Put(':id')
  decide(@Param('id') id: string, @Body() body: any) {
    return this.svc.decide(+id, body);
  }
}