import { GCDocumentAdminUploadService } from './gc-document-admin-upload.service';
import { MAX_DOC_BYTES, MAX_IMAGE_BYTES } from '../upload/upload-types';

function build() {
  const s3 = { uploadBuffer: jest.fn(async () => ({ url: 'https://files.example/stored' })) };
  const images = {
    convertHeicToJpeg: jest.fn(async (file: any) => ({ buffer: file.buffer, contentType: file.contentType, originalName: file.originalName, converted: false })),
    preparePublicPhoto: jest.fn(async () => ({ full: Buffer.from('webp'), thumbnail: Buffer.from('thumb'), contentType: 'image/webp', extension: '.webp' })),
  };
  const contractors = {
    assertAdminCanAttach: jest.fn(async () => ({ id: 'c1' })),
    adminAttachVerificationDocument: jest.fn(async () => ({ ok: true })),
  };
  const service = new GCDocumentAdminUploadService(s3 as any, images as any, contractors as any);
  return { service, s3, images, contractors };
}

function file(overrides: Partial<Express.Multer.File>): Express.Multer.File {
  return {
    buffer: Buffer.from('file'),
    mimetype: 'application/octet-stream',
    originalname: 'file.bin',
    size: 20,
    fieldname: 'file',
    encoding: '7bit',
    stream: null as any,
    destination: '',
    filename: '',
    path: '',
    ...overrides,
  };
}

describe('GC document admin upload', () => {
  it('stores a photo as a webp in the private files folder', async () => {
    const { service, s3, images } = build();
    await service.upload('gc-1', 'cac_certificate', file({ mimetype: 'image/jpeg', originalname: 'cac.jpg' }), { uploadSource: 'Received by email' }, 'admin-1');
    expect(images.preparePublicPhoto).toHaveBeenCalled();
    expect(s3.uploadBuffer).toHaveBeenCalledWith(expect.objectContaining({
      contentType: 'image/webp',
      folder: 'files',
      originalName: 'cac.webp',
    }));
  });

  it('stores a PDF unchanged', async () => {
    const { service, s3, images } = build();
    const buffer = Buffer.from('%PDF');
    await service.upload('gc-1', 'government_id', file({ buffer, mimetype: 'application/pdf', originalname: 'nin.pdf' }), { uploadSource: 'Received by email' }, 'admin-1');
    expect(images.preparePublicPhoto).not.toHaveBeenCalled();
    expect(s3.uploadBuffer).toHaveBeenCalledWith(expect.objectContaining({
      buffer,
      contentType: 'application/pdf',
      folder: 'files',
    }));
  });

  it('rejects a video before storing it', async () => {
    const { service, s3 } = build();
    await expect(service.upload('gc-1', 'government_id', file({ mimetype: 'video/mp4', originalname: 'clip.mp4' }), { uploadSource: 'Received by email' }, 'admin-1')).rejects.toThrow(/photo or a PDF/);
    expect(s3.uploadBuffer).not.toHaveBeenCalled();
  });

  it('rejects an oversized photo and an oversized PDF', async () => {
    const { service, s3 } = build();
    await expect(service.upload('gc-1', 'government_id', file({ mimetype: 'image/jpeg', originalname: 'big.jpg', size: MAX_IMAGE_BYTES + 1 }), { uploadSource: 'Received by email' }, 'admin-1')).rejects.toThrow(/too large/);
    await expect(service.upload('gc-1', 'government_id', file({ mimetype: 'application/pdf', originalname: 'big.pdf', size: MAX_DOC_BYTES + 1 }), { uploadSource: 'Received by email' }, 'admin-1')).rejects.toThrow(/too large/);
    expect(s3.uploadBuffer).not.toHaveBeenCalled();
  });

  it('does not store a file when the slot cannot take it', async () => {
    const { service, s3, contractors } = build();
    contractors.assertAdminCanAttach.mockRejectedValue(new Error('Contractor not found'));
    await expect(service.upload('missing', 'government_id', file({ mimetype: 'application/pdf', originalname: 'nin.pdf' }), { uploadSource: 'Received by email' }, 'admin-1')).rejects.toThrow(/Contractor not found/);
    expect(s3.uploadBuffer).not.toHaveBeenCalled();
  });

  it('stores the original photo when compression fails', async () => {
    const { service, s3, images } = build();
    const buffer = Buffer.from('original-jpeg');
    images.preparePublicPhoto.mockRejectedValue(new Error('sharp down'));
    await service.upload('gc-1', 'cac_certificate', file({ buffer, mimetype: 'image/jpeg', originalname: 'cac.jpg' }), { uploadSource: 'Received by email' }, 'admin-1');
    expect(s3.uploadBuffer).toHaveBeenCalledWith(expect.objectContaining({ buffer, contentType: 'image/jpeg' }));
  });
});
