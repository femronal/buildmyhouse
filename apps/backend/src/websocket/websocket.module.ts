import { Module, forwardRef } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { WebSocketGateway } from './websocket.gateway';
import { WebSocketService } from './websocket.service';
import { JwtAuthService } from '../auth/jwt-auth.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { ChatRemindersModule } from '../chat-reminders/chat-reminders.module';

@Module({
  imports: [
    NotificationsModule,
    forwardRef(() => ChatRemindersModule),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => {
        const secret = configService.get<string>('JWT_SECRET');
        if (!secret || !secret.trim()) {
          throw new Error('JWT_SECRET is required. Set it in your .env file.');
        }
        return {
          secret,
          signOptions: { expiresIn: '7d' },
        };
      },
      inject: [ConfigService],
    }),
  ],
  providers: [WebSocketGateway, WebSocketService, JwtAuthService],
  exports: [WebSocketGateway, WebSocketService],
})
export class WebSocketModule {}



