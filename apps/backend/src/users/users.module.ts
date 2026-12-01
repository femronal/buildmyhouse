import { Module } from '@nestjs/common';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AdminAccessModule } from '../admin-access/admin-access.module';

@Module({
  imports: [AuthModule, NotificationsModule, AdminAccessModule],
  controllers: [UsersController],
  providers: [UsersService],
})
export class UsersModule {}
