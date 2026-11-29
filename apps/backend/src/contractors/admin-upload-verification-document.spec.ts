import { ContractorsService } from './contractors.service';

function buildService() {
  const certs: any[] = [];
  const history: any[] = [];
  const answers: any[] = [];
  const matches = (row: any, where: any = {}) => {
    if (where.id && row.id !== where.id) return false;
    if (where.contractorId && row.contractorId !== where.contractorId) return false;
    if (where.documentType && row.documentType !== where.documentType) return false;
    return true;
  };
  const prisma: any = {
    contractor: {
      findFirst: jest.fn(async () => ({ id: 'c1', type: 'general_contractor', userId: 'gc-1' })),
      update: jest.fn(),
    },
    user: { findUnique: jest.fn(), findMany: jest.fn(async () => []), update: jest.fn() },
    contractorCertification: {
      findMany: jest.fn(async ({ where }: any = {}) => certs.filter((row) => matches(row, where))),
      findFirst: jest.fn(async ({ where }: any = {}) => certs.find((row) => matches(row, where)) || null),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: `cert-${certs.length + 1}`, reviewStatus: 'unchecked', createdAt: new Date(), ...data };
        certs.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const row = certs.find((item) => item.id === where.id);
        Object.assign(row, data);
        return row;
      }),
      delete: jest.fn(),
      deleteMany: jest.fn(async ({ where }: any) => {
        for (let index = certs.length - 1; index >= 0; index -= 1) {
          if (matches(certs[index], where)) certs.splice(index, 1);
        }
      }),
    },
    contractorCertificationHistory: {
      create: jest.fn(async ({ data }: any) => {
        history.push(data);
        return data;
      }),
    },
    contractorDocumentAnswer: {
      upsert: jest.fn(async ({ create }: any) => {
        answers.push(create);
        return create;
      }),
      findMany: jest.fn(async () => answers),
    },
    $transaction: (fn: (tx: any) => Promise<any>) => fn(prisma),
  };
  const wsService = { sendNotification: jest.fn() };
  const service = new ContractorsService(
    wsService as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
  );
  (service as any).prisma = prisma;
  jest.spyOn(service as any, 'getContractorByUserIdOrThrow').mockResolvedValue({
    id: 'c1',
    type: 'general_contractor',
    userId: 'gc-1',
  });
  return { service, prisma, certs, history, wsService };
}

describe('admin verification document upload', () => {
  it('creates an unchecked admin row and records that the file was added', async () => {
    const { service, prisma } = buildService();
    await service.adminAttachVerificationDocument('gc-1', 'government_id', {
      fileUrl: 'https://files.example/nin.pdf',
      uploadSource: 'Received by email',
    }, 'admin-1');
    const data = prisma.contractorCertification.create.mock.calls[0][0].data;
    expect(data.uploaderKind).toBe('admin');
    expect(data.uploadedByAdminId).toBe('admin-1');
    expect(data.uploadSource).toBe('Received by email');
    expect(data.reviewStatus).toBeUndefined();
    expect(prisma.contractorDocumentAnswer.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ documentType: 'government_id', answer: 'added' }),
    }));
  });

  it('copies the current file into history before replacing it', async () => {
    const { service, prisma, certs, history } = buildService();
    const createdAt = new Date('2026-11-01T00:00:00.000Z');
    certs.push({
      id: 'old-cac',
      contractorId: 'c1',
      documentType: 'cac_certificate',
      name: 'CAC Registration Certificate',
      fileUrl: 'https://files.example/old.jpg',
      reviewStatus: 'passed',
      uploaderKind: 'contractor',
      createdAt,
    });
    const order: string[] = [];
    prisma.contractorCertificationHistory.create.mockImplementation(async ({ data }: any) => {
      order.push('history');
      history.push(data);
      return data;
    });
    prisma.contractorCertification.deleteMany.mockImplementation(async () => {
      order.push('delete');
      certs.splice(0, certs.length);
    });
    await service.adminAttachVerificationDocument('gc-1', 'cac_certificate', {
      fileUrl: 'https://files.example/new.jpg',
      uploadSource: 'Received by email',
    }, 'admin-1');
    expect(history[0]).toEqual(expect.objectContaining({
      endedReason: 'replaced',
      endedByKind: 'admin',
      reviewStatus: 'passed',
      originalCreatedAt: createdAt,
    }));
    expect(order.indexOf('history')).toBeLessThan(order.indexOf('delete'));
    expect(prisma.contractorCertification.create).toHaveBeenCalled();
  });

  it('keeps history when a GC replaces a file', async () => {
    const { service, certs, history } = buildService();
    certs.push({
      id: 'old-id',
      contractorId: 'c1',
      documentType: 'government_id',
      name: 'Government-Issued ID',
      fileUrl: 'https://files.example/old.pdf',
      reviewStatus: 'unchecked',
      uploaderKind: 'contractor',
      createdAt: new Date('2026-11-02T00:00:00.000Z'),
    });
    await service.upsertGCVerificationDocument('gc-1', {
      documentType: 'government_id',
      fileUrl: 'https://files.example/new.pdf',
    } as any);
    expect(history[0]).toEqual(expect.objectContaining({ endedReason: 'replaced', endedByKind: 'contractor' }));
  });

  it('archives a verification document on delete and leaves a plain certification alone', async () => {
    const { service, prisma, certs, history } = buildService();
    certs.push({
      id: 'doc-1',
      contractorId: 'c1',
      documentType: 'government_id',
      name: 'Government-Issued ID',
      fileUrl: 'https://files.example/id.pdf',
      reviewStatus: 'unchecked',
      uploaderKind: 'admin',
      createdAt: new Date(),
    });
    await service.deleteCertification('gc-1', 'doc-1');
    expect(history[0].endedReason).toBe('deleted');
    expect(prisma.contractorCertification.delete).not.toHaveBeenCalled();

    const plain = buildService();
    plain.certs.push({
      id: 'plain-1',
      contractorId: 'c1',
      documentType: null,
      name: 'Award',
      fileUrl: 'https://files.example/award.pdf',
      createdAt: new Date(),
    });
    await plain.service.deleteCertification('gc-1', 'plain-1');
    expect(plain.history).toHaveLength(0);
    expect(plain.prisma.contractorCertification.delete).toHaveBeenCalledWith({ where: { id: 'plain-1' } });
  });

  it('rejects a missing source, a bad slot, a non-GC, a missing contractor and a future date', async () => {
    const { service, prisma } = buildService();
    await expect(service.adminAttachVerificationDocument('gc-1', 'government_id', { fileUrl: 'https://files.example/a.pdf', uploadSource: '  ' }, 'admin-1')).rejects.toThrow(/Say where this file came from/);
    await expect(service.adminAttachVerificationDocument('gc-1', 'passport', { fileUrl: 'https://files.example/a.pdf', uploadSource: 'Received by email' }, 'admin-1')).rejects.toThrow(/Invalid verification document type/);
    prisma.contractor.findFirst.mockResolvedValueOnce({ id: 'c1', type: 'artisan' });
    await expect(service.adminAttachVerificationDocument('gc-1', 'government_id', { fileUrl: 'https://files.example/a.pdf', uploadSource: 'Received by email' }, 'admin-1')).rejects.toThrow(/Only general contractors/);
    prisma.contractor.findFirst.mockResolvedValueOnce(null);
    await expect(service.adminAttachVerificationDocument('missing', 'government_id', { fileUrl: 'https://files.example/a.pdf', uploadSource: 'Received by email' }, 'admin-1')).rejects.toThrow(/Contractor not found/);
    await expect(service.adminAttachVerificationDocument('gc-1', 'government_id', {
      fileUrl: 'https://files.example/a.pdf',
      uploadSource: 'Received by email',
      receivedOn: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    }, 'admin-1')).rejects.toThrow(/cannot be in the future/);
  });

  it('does not verify the contractor or send a notification', async () => {
    const { service, prisma, wsService } = buildService();
    await service.adminAttachVerificationDocument('gc-1', 'government_id', {
      fileUrl: 'https://files.example/nin.pdf',
      uploadSource: 'Received by email',
    }, 'admin-1');
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(prisma.contractor.update).not.toHaveBeenCalled();
    expect(wsService.sendNotification).not.toHaveBeenCalled();
  });

  it('lets a review run after the admin upload', async () => {
    const { service } = buildService();
    await service.adminAttachVerificationDocument('gc-1', 'government_id', {
      fileUrl: 'https://files.example/nin.pdf',
      uploadSource: 'Received by email',
    }, 'admin-1');
    const status = await service.reviewVerificationDocument('gc-1', 'government_id', 'passed', 'admin-1');
    const slot = status.requiredDocuments.find((doc: any) => doc.type === 'government_id');
    expect(slot.reviewStatus).toBe('passed');
  });

  it('keeps the newest file when two rows share a slot', () => {
    const { service } = buildService();
    const status = (service as any).buildVerificationStatus([
      { documentType: 'government_id', fileUrl: 'new', name: 'Government-Issued ID', createdAt: new Date('2026-11-29'), reviewStatus: 'unchecked' },
      { documentType: 'government_id', fileUrl: 'old', name: 'Government-Issued ID', createdAt: new Date('2026-11-01'), reviewStatus: 'passed' },
    ], []);
    expect(status.requiredDocuments.find((doc: any) => doc.type === 'government_id').fileUrl).toBe('new');
  });
});
