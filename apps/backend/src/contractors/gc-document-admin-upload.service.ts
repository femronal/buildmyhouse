import { BadRequestException, Injectable, Logger, PayloadTooLargeException } from '@nestjs/common';
import { ImageCompressionService } from '../upload/image-compression.service';
import { S3UploadService } from '../upload/s3-upload.service';
import { MAX_DOC_BYTES, MAX_IMAGE_BYTES, classifyUpload } from '../upload/upload-types';
import { ContractorsService } from './contractors.service';

@Injectable()
export class GCDocumentAdminUploadService {
  private readonly logger = new Logger(GCDocumentAdminUploadService.name);

  constructor(
    private readonly s3UploadService: S3UploadService,
    private readonly imageCompressionService: ImageCompressionService,
    private readonly contractorsService: ContractorsService,
  ) {}

  async upload(
    userId: string,
    documentType: string,
    file: Express.Multer.File,
    body: { uploadSource?: string; uploadSourceNote?: string; receivedOn?: string; expiryYear?: string },
    adminId: string,
  ) {
    await this.contractorsService.assertAdminCanAttach(userId, documentType);
    const kind = classifyUpload(file);
    if (kind !== 'image' && kind !== 'document') {
      throw new BadRequestException('Upload a photo or a PDF/Word document.');
    }
    if (kind === 'image' && file.size > MAX_IMAGE_BYTES) {
      throw new PayloadTooLargeException('This photo is too large (max 25MB). Please choose a smaller photo.');
    }
    if (kind === 'document' && file.size > MAX_DOC_BYTES) {
      throw new PayloadTooLargeException('This document is too large (max 50MB).');
    }

    let buffer = file.buffer;
    let contentType = file.mimetype || 'application/octet-stream';
    let originalName = file.originalname;
    if (kind === 'image') {
      const converted = await this.imageCompressionService.convertHeicToJpeg({
        buffer: file.buffer,
        contentType: file.mimetype,
        originalName: file.originalname,
      });
      try {
        const prepared = await this.imageCompressionService.preparePublicPhoto(converted.buffer);
        buffer = prepared.full;
        contentType = 'image/webp';
        const base = (converted.originalName || file.originalname || 'photo').replace(/\.[^.]+$/, '') || 'photo';
        originalName = `${base}.webp`;
      } catch (error) {
        this.logger.warn(`Verification photo was stored as uploaded: ${error instanceof Error ? error.message : error}`);
        buffer = file.buffer;
        contentType = file.mimetype || contentType;
        originalName = file.originalname;
      }
    }

    const uploaded = await this.s3UploadService.uploadBuffer({
      buffer,
      folder: 'files',
      contentType,
      originalName,
    });
    return this.contractorsService.adminAttachVerificationDocument(
      userId,
      documentType,
      {
        fileUrl: uploaded.url,
        uploadSource: body.uploadSource || '',
        uploadSourceNote: body.uploadSourceNote,
        receivedOn: body.receivedOn,
        expiryYear: body.expiryYear,
      },
      adminId,
    );
  }
}
