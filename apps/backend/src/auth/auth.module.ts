import { Module, forwardRef } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthService } from './jwt-auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { OptionalJwtAuthGuard } from './optional-jwt-auth.guard';
import { RolesGuard } from './rbac.guard';
import { GoogleStrategy } from './strategies/google.strategy';
import { WebSocketModule } from '../websocket/websocket.module';
import { S3UploadService } from '../upload/s3-upload.service';
import { ImageCompressionService } from '../upload/image-compression.service';
import { PrismaModule } from '../prisma/prisma.module';
import { AdminAccessModule } from '../admin-access/admin-access.module';
import { VerificationCodeModule } from '../verification-code/verification-code.module';

@Module({
  imports: [
    PassportModule,
    PrismaModule,
    forwardRef(() => WebSocketModule),
    forwardRef(() => AdminAccessModule),
    VerificationCodeModule,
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
  controllers: [AuthController],
  providers: [
    AuthService,
    JwtAuthService,
    JwtAuthGuard,
    OptionalJwtAuthGuard,
    RolesGuard,
    GoogleStrategy,
    S3UploadService,
    ImageCompressionService,
  ],
  exports: [AuthService, JwtAuthService, JwtAuthGuard, OptionalJwtAuthGuard, RolesGuard],
})
export class AuthModule {}
