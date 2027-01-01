import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const request = require('supertest');
import { AdminAccessPermissionsService } from '../admin-access/admin-access-permissions.service';
import { JwtAuthService } from '../auth/jwt-auth.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/rbac.guard';
import { PermissionsGuard } from '../hr/permissions/permissions.guard';
import { PrismaService } from '../prisma/prisma.service';
import { JobChatAdminController } from '../job-chat/job-chat.admin.controller';
import { JobChatService } from '../job-chat/job-chat.service';
import { NextStepService } from '../next-step/next-step.service';
import { ChatAdminController } from './chat-admin.controller';
import { ChatAdminService } from './chat-admin.service';

describe('chat admin http', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [JobChatAdminController, ChatAdminController],
      providers: [
        Reflector,
        JwtAuthGuard,
        RolesGuard,
        PermissionsGuard,
        { provide: JobChatService, useValue: { requestVerification: jest.fn() } },
        { provide: NextStepService, useValue: {} },
        {
          provide: ChatAdminService,
          useValue: {
            jobVerification: jest.fn(async () => ({ people: [{ phoneStatus: 'Phone not verified', history: [] }], limits: {} })),
            jobReminders: jest.fn(async () => ({ items: [], limits: {} })),
            projectReminders: jest.fn(async () => ({ items: [], chats: [] })),
            sendJobCode: jest.fn(async () => ({ channel: 'whatsapp' })),
            pausePerson: jest.fn(async () => ({ remindersPaused: true })),
          },
        },
        {
          provide: JwtAuthService,
          useValue: {
            verifyToken: jest.fn(async (token: string) => {
              if (token === 'admin-ok') return { sub: 'admin-ok', email: 'ada@example.com', role: 'admin' };
              if (token === 'admin-no') return { sub: 'admin-no', email: 'no@example.com', role: 'admin' };
              if (token === 'homeowner') return { sub: 'homeowner', email: 'ho@example.com', role: 'homeowner' };
              if (token === 'contractor') return { sub: 'contractor', email: 'gc@example.com', role: 'general_contractor' };
              throw new Error('bad token');
            }),
          },
        },
        { provide: ConfigService, useValue: { get: () => '' } },
        { provide: PrismaService, useValue: { user: { findMany: jest.fn().mockResolvedValue([]) } } },
        {
          provide: AdminAccessPermissionsService,
          useValue: { userHasPermission: jest.fn(async (userId: string) => userId === 'admin-ok') },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('lets an admin with permission read verification and reminder logs', async () => {
    await request(app.getHttpServer()).get('/admin/job-chats/job-1/verification').set('Authorization', 'Bearer admin-ok').expect(200);
    await request(app.getHttpServer()).get('/admin/job-chats/job-1/reminders').set('Authorization', 'Bearer admin-ok').expect(200);
    await request(app.getHttpServer()).get('/admin/projects/proj-1/reminders').set('Authorization', 'Bearer admin-ok').expect(200);
  });

  it('blocks homeowners, contractors, and admins without permission', async () => {
    await request(app.getHttpServer()).get('/admin/job-chats/job-1/verification').expect(401);
    await request(app.getHttpServer()).get('/admin/job-chats/job-1/verification').set('Authorization', 'Bearer homeowner').expect(403);
    await request(app.getHttpServer()).get('/admin/job-chats/job-1/verification').set('Authorization', 'Bearer contractor').expect(403);
    await request(app.getHttpServer()).get('/admin/job-chats/job-1/verification').set('Authorization', 'Bearer admin-no').expect(403);
    await request(app.getHttpServer()).get('/admin/projects/proj-1/reminders').set('Authorization', 'Bearer admin-no').expect(403);
  });
});
