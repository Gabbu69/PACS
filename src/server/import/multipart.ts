import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import Busboy from 'busboy';
import type { Request } from 'express';
import type { ImportMetadata } from '../../shared/api.js';
import type { PacsConfig } from '../config.js';
import { AppError } from '../errors.js';

export interface MultipartPdfUpload {
  temporaryPath: string;
  originalName: string;
  mimeType: string;
  permissionAttested: boolean;
  metadata: ImportMetadata;
}

function booleanField(value: string | undefined): boolean {
  return value !== undefined && ['1', 'true', 'yes', 'on'].includes(value.trim().toLocaleLowerCase('en-US'));
}

function parseMetadata(fields: Record<string, string>): ImportMetadata {
  let metadata: ImportMetadata = {};
  if (fields.metadata) {
    try {
      const parsed = JSON.parse(fields.metadata) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      metadata = parsed as ImportMetadata;
    } catch (error) {
      throw new AppError(400, 'INVALID_METADATA_JSON', 'The metadata field must be a JSON object.', {
        field: 'metadata',
        cause: error,
      });
    }
  }
  const textFields: Array<[keyof ImportMetadata, string]> = [
    ['title', 'title'],
    ['program', 'program'],
    ['academicUnit', 'academicUnit'],
    ['topic', 'topic'],
    ['researchMethod', 'researchMethod'],
    ['technologies', 'technologies'],
  ];
  for (const [key, field] of textFields) if (fields[field] !== undefined) Object.assign(metadata, { [key]: fields[field] });
  if (fields.year !== undefined) {
    const year = Number(fields.year);
    if (!Number.isInteger(year)) throw new AppError(400, 'INVALID_YEAR', 'year must be a whole number.', { field: 'year' });
    metadata.year = year;
  }
  if (fields.corpusKind === 'real' || fields.corpusKind === 'synthetic') metadata.corpusKind = fields.corpusKind;
  if (fields.authors) metadata.authors = fields.authors.split(';').map((value) => value.trim()).filter(Boolean);
  if (fields.keywords) metadata.keywords = fields.keywords.split(/[;,]/).map((value) => value.trim()).filter(Boolean);
  return metadata;
}

export async function receiveMultipartPdf(request: Request, config: PacsConfig): Promise<MultipartPdfUpload> {
  if (!request.headers['content-type']?.toLocaleLowerCase('en-US').startsWith('multipart/form-data')) {
    throw new AppError(415, 'MULTIPART_REQUIRED', 'Use multipart/form-data with a file field named file.');
  }
  const incomingDirectory = path.join(config.storageDir, '.incoming');
  await mkdir(incomingDirectory, { recursive: true });
  const temporaryPath = path.join(incomingDirectory, `${randomUUID()}.upload`);
  const fields: Record<string, string> = {};
  let originalName = '';
  let mimeType = '';
  let sawFile = false;
  let tooLarge = false;
  let fileFinished: Promise<void> = Promise.resolve();

  try {
    await new Promise<void>((resolve, reject) => {
      let parser: ReturnType<typeof Busboy>;
      try {
        parser = Busboy({
          headers: request.headers,
          limits: { files: 1, fileSize: config.maxUploadBytes, fields: 30, fieldSize: 1_000_000 },
        });
      } catch (error) {
        reject(new AppError(400, 'INVALID_MULTIPART', 'Malformed multipart request.', { cause: error }));
        return;
      }
      parser.on('file', (fieldName, file, info) => {
        if (fieldName !== 'file' || sawFile) {
          file.resume();
          return;
        }
        sawFile = true;
        originalName = info.filename;
        mimeType = info.mimeType;
        const output = createWriteStream(temporaryPath, { flags: 'wx' });
        fileFinished = new Promise<void>((fileResolve, fileReject) => {
          output.on('finish', fileResolve);
          output.on('error', fileReject);
          file.on('error', fileReject);
        });
        file.on('limit', () => {
          tooLarge = true;
        });
        file.pipe(output);
      });
      parser.on('field', (name, value) => {
        fields[name] = value;
      });
      parser.on('filesLimit', () => reject(new AppError(400, 'ONE_FILE_ONLY', 'Upload exactly one PDF.')));
      parser.on('error', (error) => reject(new AppError(400, 'INVALID_MULTIPART', 'Malformed multipart request.', { cause: error })));
      parser.on('close', () => {
        fileFinished.then(resolve, reject);
      });
      request.pipe(parser);
    });
    if (!sawFile) throw new AppError(400, 'FILE_REQUIRED', 'A PDF file field is required.', { field: 'file' });
    if (tooLarge) throw new AppError(413, 'UPLOAD_TOO_LARGE', `PDF exceeds the ${config.maxUploadBytes}-byte limit.`, { field: 'file' });
    return {
      temporaryPath,
      originalName,
      mimeType,
      permissionAttested: booleanField(fields.permissionAttested),
      metadata: parseMetadata(fields),
    };
  } catch (error) {
    await unlink(temporaryPath).catch(() => undefined);
    throw error;
  }
}
