import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { RestockRequestService } from './restock_request.service';
import { RestockRequestController } from './restock_request.controller';
import { DatabaseModule } from '../database/database.module';

@Module({
  imports: [DatabaseModule, PassportModule.register({ defaultStrategy: 'jwt' })],
  controllers: [RestockRequestController],
  providers: [RestockRequestService],
})
export class RestockRequestModule {}