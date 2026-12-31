import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { WebSocketModule } from './websocket/websocket.module';
import { ProjectsModule } from './projects/projects.module';
import { ChatModule } from './chat/chat.module';
import { MarketplaceModule } from './marketplace/marketplace.module';
import { PaymentsModule } from './payments/payments.module';
import { AuthModule } from './auth/auth.module';
import { OpenAIModule } from './openai/openai.module';
import { PlansModule } from './plans/plans.module';
import { ContractorsModule } from './contractors/contractors.module';
import { DesignsModule } from './designs/designs.module';
import { HousesModule } from './houses/houses.module';
import { LandsModule } from './lands/lands.module';
import { RentalsModule } from './rentals/rentals.module';
import { UploadModule } from './upload/upload.module';
import { UsersModule } from './users/users.module';
import { PushTokensModule } from './push-tokens/push-tokens.module';
import { NotificationsModule } from './notifications/notifications.module';
import { AdminModule } from './admin/admin.module';
import { EmailModule } from './email/email.module';
import { ArticlesModule } from './articles/articles.module';
import { ResourceSectionsModule } from './resource-sections/resource-sections.module';
import { ServicePagesModule } from './service-pages/service-pages.module';
import { ProjectAccessModule } from './project-access/project-access.module';
import { PriceIntelligenceModule } from './price-intelligence/price-intelligence.module';
import { HrModule } from './hr/hr.module';
import { AdminAccessModule } from './admin-access/admin-access.module';
import { ListingFeedbackModule } from './listing-feedback/listing-feedback.module';
import { VendorsModule } from './vendors/vendors.module';
import { WaitlistModule } from './waitlist/waitlist.module';
import { ProfessionalsModule } from './professionals/professionals.module';
import { ArtisansModule } from './artisans/artisans.module';
import { StartRequestsModule } from './start-requests/start-requests.module';
import { PartnershipsModule } from './partnerships/partnerships.module';
import { ReferralsModule } from './referrals/referrals.module';
import { FundingModule } from './funding/funding.module';
import { JobChatModule } from './job-chat/job-chat.module';
import { ProjectChatModule } from './project-chat/project-chat.module';
import { InboxModule } from './inbox/inbox.module';
import { NextStepModule } from './next-step/next-step.module';
import { MessagingChannelsModule } from './messaging-channels/messaging-channels.module';
import { VerificationCodeModule } from './verification-code/verification-code.module';
import { ChatRemindersModule } from './chat-reminders/chat-reminders.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    ThrottlerModule.forRoot([
      {
        name: 'short',
        ttl: 60000,  // 1 minute
        limit: 100,  // 100 requests per minute for general API
      },
    ]),
    ScheduleModule.forRoot(),
    EmailModule,
    AuthModule,
    WebSocketModule,
    ProjectsModule,
    ChatModule,
    MarketplaceModule,
    PaymentsModule,
    OpenAIModule,
    PlansModule,
    ContractorsModule,
    DesignsModule,
    HousesModule,
    LandsModule,
    RentalsModule,
    UploadModule,
    UsersModule,
    PushTokensModule,
    NotificationsModule,
    AdminModule,
    ArticlesModule,
    ResourceSectionsModule,
    ServicePagesModule,
    ProjectAccessModule,
    PriceIntelligenceModule,
    HrModule,
    AdminAccessModule,
    ListingFeedbackModule,
    VendorsModule,
    WaitlistModule,
    ProfessionalsModule,
    ArtisansModule,
    StartRequestsModule,
    ReferralsModule,
    PartnershipsModule,
    FundingModule,
    JobChatModule,
    ProjectChatModule,
    InboxModule,
    NextStepModule,
    MessagingChannelsModule,
    VerificationCodeModule,
    ChatRemindersModule,
  ],
  controllers: [],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}

