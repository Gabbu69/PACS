import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { createReadStream, lstatSync } from 'node:fs';
import { copyFile, mkdir, readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import type { ImportMetadata, ImportResult, SectionReviewInput } from '../../shared/api.js';
import type { CorpusKind, SectionKind } from '../../shared/domain.js';
import { bumpCorpusRevision, markDerivedRevision, writeAuditEvent } from '../audit.js';
import type { DatabaseManager } from '../db/index.js';
import { withTransaction } from '../db/index.js';
import { AppError } from '../errors.js';
import { refreshFtsThesis } from '../search/fts.js';
import { runSimilarityMining, type SimilarityMiningRun } from '../mining/similarity.js';
import {
  getReviewWorkspace,
  getThesisDetail,
  normalizeLabel,
  recordInitialRevision,
  updateThesisReview,
  verifyThesis,
} from '../theses.js';

export interface ExtractedPdfPage {
  pageNumber: number;
  text: string;
}

export interface ExtractedPdf {
  title: string | null;
  pages: ExtractedPdfPage[];
  warning?: string;
}

export interface ImportThesisPdfOptions {
  manager: DatabaseManager;
  sourcePath: string;
  originalName?: string;
  mimeType?: string;
  metadata?: ImportMetadata;
  permissionAttested: boolean;
  onDuplicate?: 'error' | 'return';
  autoVerifySynthetic?: boolean;
}

export interface DemoCorpusRecord extends ImportMetadata {
  fileName: string;
}

export interface SetupDemoCorpusOptions {
  fixtureDir: string;
  records?: DemoCorpusRecord[];
}

export interface SetupDemoCorpusResult {
  imported: number;
  existing: number;
  thesisIds: string[];
  warnings: string[];
  mining: SimilarityMiningRun;
}

function safeOriginalName(input: string): string {
  if (
    !input ||
    input.includes('\u0000') ||
    input.includes('/') ||
    input.includes('\\') ||
    path.basename(input) !== input
  ) {
    throw new AppError(400, 'UNSAFE_FILENAME', 'The uploaded filename must not contain a path.', {
      field: 'file',
    });
  }
  if (path.extname(input).toLocaleLowerCase('en-US') !== '.pdf') {
    throw new AppError(415, 'PDF_REQUIRED', 'Only .pdf files are accepted.', { field: 'file' });
  }
  const sanitized = [...input]
    .map((character) => (character.charCodeAt(0) < 32 || '<>:"|?*'.includes(character) ? '_' : character))
    .join('')
    .trim();
  if (!sanitized) throw new AppError(400, 'UNSAFE_FILENAME', 'The uploaded filename is invalid.');
  return sanitized.slice(0, 240);
}

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

async function assertPdfMagic(filePath: string): Promise<void> {
  const handle = await import('node:fs/promises').then(({ open }) => open(filePath, 'r'));
  try {
    const bytes = Buffer.alloc(5);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    if (bytesRead !== 5 || bytes.toString('ascii') !== '%PDF-') {
      throw new AppError(415, 'INVALID_PDF', 'The file does not have a valid PDF signature.', { field: 'file' });
    }
  } finally {
    await handle.close();
  }
}

export async function extractPdfText(filePath: string): Promise<ExtractedPdf> {
  try {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const buffer = await readFile(filePath);
    const pdfModulePath = createRequire(import.meta.url).resolve('pdfjs-dist/legacy/build/pdf.mjs');
    const standardFontDataUrl = `${path.resolve(path.dirname(pdfModulePath), '../../standard_fonts').replaceAll('\\', '/')}/`;
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(buffer),
      disableFontFace: true,
      useWorkerFetch: false,
      standardFontDataUrl,
    });
    const document = await loadingTask.promise;
    const metadata = await document.getMetadata().catch(() => null);
    const info = metadata?.info as Record<string, unknown> | undefined;
    const title = typeof info?.Title === 'string' && info.Title.trim() ? info.Title.trim() : null;
    const pages: ExtractedPdfPage[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => ('str' in item && typeof item.str === 'string' ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      pages.push({ pageNumber, text });
      page.cleanup();
    }
    await loadingTask.destroy();
    return { title, pages };
  } catch (error) {
    const errorName = error instanceof Error ? error.name : '';
    const errorMessage = error instanceof Error ? error.message : String(error);
    if (errorName === 'PasswordException' || /password|encrypted/i.test(errorMessage)) {
      throw new AppError(415, 'ENCRYPTED_PDF', 'Encrypted or password-protected PDFs are not supported.');
    }
    return {
      title: null,
      pages: [],
      warning: `PDF text extraction failed; the source remains available for manual review. ${
        errorMessage
      }`,
    };
  }
}

function textBetween(text: string, start: string, end?: string): string | null {
  const upperText = text.toLocaleUpperCase('en-US');
  const startIndex = upperText.lastIndexOf(start.toLocaleUpperCase('en-US'));
  if (startIndex < 0) return null;
  const contentStart = startIndex + start.length;
  const endIndex = end
    ? upperText.indexOf(end.toLocaleUpperCase('en-US'), contentStart)
    : -1;
  const value = text.slice(contentStart, endIndex >= 0 ? endIndex : undefined).trim();
  return value || null;
}

export function inferSyntheticDemoMetadata(extracted: ExtractedPdf, fileName: string): ImportMetadata {
  const [page1 = '', page2 = '', page3 = ''] = extracted.pages.map((page) => page.text);
  const combined = extracted.pages.map((page) => page.text).join(' ');
  const keywordsText = textBetween(page3, 'VERIFIED DEMO KEYWORDS', 'CORPUS NOTICE') ?? '';
  const sections: Array<{ kind: SectionKind; content: string | null; page: number }> = [
    { kind: 'abstract', content: textBetween(page1, 'ABSTRACT', 'STATEMENT OF THE PROBLEM'), page: 1 },
    { kind: 'research_problem', content: textBetween(page1, 'STATEMENT OF THE PROBLEM', 'OBJECTIVES'), page: 1 },
    {
      kind: 'objectives',
      content: textBetween(page1, 'OBJECTIVES', 'SYNTHETIC DEMO - NOT INSTITUTIONAL RESEARCH'),
      page: 1,
    },
    { kind: 'methodology', content: textBetween(page2, 'METHODOLOGY', 'FINDINGS'), page: 2 },
    { kind: 'findings', content: textBetween(page2, 'FINDINGS', 'EVIDENCE BOUNDARY'), page: 2 },
    { kind: 'limitations', content: textBetween(page3, 'LIMITATIONS', 'RECOMMENDATIONS'), page: 3 },
    { kind: 'recommendations', content: textBetween(page3, 'RECOMMENDATIONS', 'VERIFIED DEMO KEYWORDS'), page: 3 },
  ];
  const sectionInputs: SectionReviewInput[] = sections
    .filter((section): section is typeof section & { content: string } => Boolean(section.content))
    .map((section) => ({
      kind: section.kind,
      content: section.content,
      provenance: 'extracted',
      sourcePageStart: section.page,
      sourcePageEnd: section.page,
      reviewState: 'verified',
    }));
  const missingKinds = sections.filter((section) => !section.content).map((section) => section.kind);
  const contaminated = sectionInputs.filter((section) =>
    /PACS SYNTHETIC CORPUS|SYNTHETIC DEMO - NOT INSTITUTIONAL RESEARCH|PACS evaluation fixture/iu.test(
      section.content,
    ),
  );
  const limitations = sectionInputs.find((section) => section.kind === 'limitations')?.content ?? '';
  const recommendations = sectionInputs.find((section) => section.kind === 'recommendations')?.content ?? '';
  if (
    missingKinds.length > 0 ||
    contaminated.length > 0 ||
    limitations.length < 20 ||
    recommendations.length < 20
  ) {
    throw new AppError(
      422,
      'DEMO_SECTION_EXTRACTION_INVALID',
      'Synthetic fixture section evidence is missing, too short, or contains page-header/footer text.',
    );
  }
  const sectionValue = (kind: SectionKind): string | null =>
    sectionInputs.find((section) => section.kind === kind)?.content ?? null;
  return {
    title: extracted.title ?? fileName.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' '),
    year: Number.parseInt(combined.match(/\b(20\d{2})\b/)?.[1] ?? '', 10) || null,
    program: combined.match(/\bBS Computer Science\b/i)?.[0] ?? 'BS Computer Science',
    authors: combined.match(/Demo Author \d{2}/i)?.[0] ? [combined.match(/Demo Author \d{2}/i)![0]] : [],
    keywords: keywordsText.split(/[;,]/).map((value) => value.trim()).filter(Boolean),
    corpusKind: 'synthetic',
    abstract: sectionValue('abstract'),
    researchProblem: sectionValue('research_problem'),
    objectives: sectionValue('objectives'),
    methodology: sectionValue('methodology'),
    findings: sectionValue('findings'),
    limitations: sectionValue('limitations'),
    recommendations: sectionValue('recommendations'),
    sections: sectionInputs,
  };
}

function metadataStrings(metadata: ImportMetadata): Array<[string, string]> {
  const values: Array<[string, unknown]> = [
    ['title', metadata.title],
    ['year', metadata.year],
    ['program', metadata.program],
    ['academic_unit', metadata.academicUnit],
    ['topic', metadata.topic],
    ['research_method', metadata.researchMethod],
    ['technologies', metadata.technologies],
  ];
  return values
    .filter((entry): entry is [string, string | number] => entry[1] !== null && entry[1] !== undefined && String(entry[1]).trim() !== '')
    .map(([field, value]) => [field, String(value)]);
}

function insertLabels(
  manager: DatabaseManager,
  thesisId: string,
  authors: string[],
  keywords: string[],
  verified: boolean,
): void {
  const database = manager.operational;
  let order = 0;
  for (const rawName of authors) {
    const name = rawName.normalize('NFKC').trim().replace(/\s+/g, ' ');
    const normalized = normalizeLabel(name);
    if (!normalized) continue;
    const existing = database.prepare('SELECT id FROM authors WHERE normalized_name = ?').get(normalized) as
      | { id: string }
      | undefined;
    const id = existing?.id ?? randomUUID();
    if (!existing) database.prepare('INSERT INTO authors(id, display_name, normalized_name) VALUES (?, ?, ?)').run(id, name, normalized);
    order += 1;
    database
      .prepare(
        `INSERT OR IGNORE INTO thesis_authors(
          thesis_id, author_id, author_order, provenance, review_state
        ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(thesisId, id, order, verified ? 'extracted' : 'manual', verified ? 'verified' : 'needs_review');
  }
  for (const rawLabel of keywords) {
    const label = rawLabel.normalize('NFKC').trim().replace(/\s+/g, ' ');
    const normalized = normalizeLabel(label);
    if (!normalized) continue;
    const existing = database.prepare('SELECT id FROM keywords WHERE normalized_label = ?').get(normalized) as
      | { id: string }
      | undefined;
    const id = existing?.id ?? randomUUID();
    if (!existing) database.prepare('INSERT INTO keywords(id, label, normalized_label) VALUES (?, ?, ?)').run(id, label, normalized);
    database
      .prepare(
        `INSERT OR IGNORE INTO thesis_keywords(
          thesis_id, keyword_id, provenance, review_state
        ) VALUES (?, ?, ?, ?)`,
      )
      .run(thesisId, id, verified ? 'extracted' : 'manual', verified ? 'verified' : 'needs_review');
  }
}

function insertConcepts(manager: DatabaseManager, thesisId: string, metadata: ImportMetadata, verified: boolean): void {
  const entries: Array<{ type: 'topic' | 'method' | 'technology'; label: string }> = [];
  if (metadata.topic?.trim()) entries.push({ type: 'topic', label: metadata.topic.trim() });
  if (metadata.researchMethod?.trim()) entries.push({ type: 'method', label: metadata.researchMethod.trim() });
  for (const technology of metadata.technologies?.split(/[;,]/).map((value) => value.trim()).filter(Boolean) ?? []) {
    entries.push({ type: 'technology', label: technology });
  }
  for (const entry of entries) {
    const normalized = normalizeLabel(entry.label);
    const existing = manager.operational
      .prepare('SELECT id FROM concepts WHERE concept_type = ? AND normalized_label = ?')
      .get(entry.type, normalized) as { id: string } | undefined;
    const id = existing?.id ?? randomUUID();
    if (!existing) {
      manager.operational
        .prepare('INSERT INTO concepts(id, label, normalized_label, concept_type) VALUES (?, ?, ?, ?)')
        .run(id, entry.label, normalized, entry.type);
    }
    manager.operational
      .prepare(
        `INSERT OR REPLACE INTO thesis_concepts(
          thesis_id, concept_id, provenance, review_state
        ) VALUES (?, ?, 'manual', ?)`,
      )
      .run(thesisId, id, verified ? 'verified' : 'needs_review');
  }
}

export async function importThesisPdf(options: ImportThesisPdfOptions): Promise<ImportResult> {
  const { manager } = options;
  const mimeType = options.mimeType ?? 'application/pdf';
  if (mimeType.toLocaleLowerCase('en-US').split(';', 1)[0] !== 'application/pdf') {
    throw new AppError(415, 'PDF_REQUIRED', 'Only application/pdf uploads are accepted.', { field: 'file' });
  }
  if (!options.permissionAttested) {
    throw new AppError(422, 'PERMISSION_REQUIRED', 'Confirm permission to store and review this thesis.', {
      field: 'permissionAttested',
    });
  }
  const stat = lstatSync(options.sourcePath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new AppError(400, 'INVALID_SOURCE_FILE', 'Source must be a regular, non-symlink file.');
  if (stat.size <= 0 || stat.size > manager.config.maxUploadBytes) {
    throw new AppError(413, 'UPLOAD_TOO_LARGE', `PDF must be between 1 byte and ${manager.config.maxUploadBytes} bytes.`);
  }
  const originalName = safeOriginalName(options.originalName ?? path.basename(options.sourcePath));
  await assertPdfMagic(options.sourcePath);
  const sha256 = await sha256File(options.sourcePath);
  const duplicate = manager.operational
    .prepare('SELECT thesis_id FROM source_files WHERE sha256 = ?')
    .get(sha256) as { thesis_id: string } | undefined;
  if (duplicate) {
    if (options.onDuplicate === 'return') {
      const thesis = getThesisDetail(manager.operational, duplicate.thesis_id);
      const counts = manager.operational
        .prepare(
          `SELECT count(*) AS pages,
                  sum(CASE WHEN length(trim(extracted_text)) > 0 THEN 1 ELSE 0 END) AS searchable
           FROM source_pages WHERE thesis_id = ?`,
        )
        .get(duplicate.thesis_id) as { pages: number; searchable: number | null };
      return {
        thesis,
        extractedPageCount: counts.pages,
        searchablePageCount: counts.searchable ?? 0,
        warnings: ['This PDF was already imported; the existing record was returned.'],
      };
    }
    throw new AppError(409, 'DUPLICATE_PDF', 'This exact PDF has already been imported.');
  }

  const extracted = await extractPdfText(options.sourcePath);
  let metadata: ImportMetadata = { ...(options.metadata ?? {}) };
  if (options.autoVerifySynthetic && metadata.corpusKind !== 'real') {
    metadata = { ...inferSyntheticDemoMetadata(extracted, originalName), ...metadata, corpusKind: 'synthetic' };
  }
  const corpusKind: CorpusKind = metadata.corpusKind ?? 'real';
  if (options.autoVerifySynthetic && corpusKind !== 'synthetic') {
    throw new AppError(400, 'DEMO_CORPUS_REQUIRED', 'Automatic verification is limited to synthetic demo fixtures.');
  }
  const thesisId = randomUUID();
  const sourceFileId = randomUUID();
  const folder = metadata.year && Number.isInteger(metadata.year) ? String(metadata.year) : 'unfiled';
  const destinationDirectory = path.resolve(manager.config.storageDir, 'theses', folder);
  const thesesRoot = path.resolve(manager.config.storageDir, 'theses');
  if (destinationDirectory !== thesesRoot && !destinationDirectory.startsWith(`${thesesRoot}${path.sep}`)) {
    throw new AppError(400, 'UNSAFE_STORAGE_PATH', 'Resolved storage path is outside the thesis store.');
  }
  await mkdir(destinationDirectory, { recursive: true });
  const destination = path.join(destinationDirectory, `${thesisId}.pdf`);
  await copyFile(options.sourcePath, destination);
  const storedRelativePath = path.relative(manager.config.storageDir, destination).split(path.sep).join('/');
  const now = new Date().toISOString();
  const autoVerified = Boolean(options.autoVerifySynthetic);
  const sections = metadata.sections ?? [];
  const warnings = extracted.warning ? [extracted.warning] : [];
  try {
    withTransaction(manager.operational, () => {
      manager.operational
        .prepare(
          `INSERT INTO theses(
            id, title, year, program, academic_unit, topic, research_method, technologies,
            abstract, research_problem, objectives, methodology, findings, limitations,
            recommendations, status, review_state, corpus_kind, revision, created_at, updated_at,
            verified_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        )
        .run(
          thesisId,
          metadata.title ?? extracted.title ?? null,
          metadata.year ?? null,
          metadata.program ?? null,
          metadata.academicUnit ?? null,
          metadata.topic ?? null,
          metadata.researchMethod ?? null,
          metadata.technologies ?? null,
          metadata.abstract ?? null,
          metadata.researchProblem ?? null,
          metadata.objectives ?? null,
          metadata.methodology ?? null,
          metadata.findings ?? null,
          metadata.limitations ?? null,
          metadata.recommendations ?? null,
          autoVerified ? 'verified' : 'draft',
          autoVerified ? 'verified' : Object.keys(metadata).length ? 'needs_review' : 'unreviewed',
          corpusKind,
          now,
          now,
          autoVerified ? now : null,
        );
      const searchablePages = extracted.pages.filter((page) => page.text.trim()).length;
      const extractionState = extracted.warning ? 'failed' : searchablePages > 0 ? 'searchable' : 'no_text';
      manager.operational
        .prepare(
          `INSERT INTO source_files(
            id, thesis_id, original_name, stored_relative_path, mime_type, size_bytes, sha256,
            permission_attested, extraction_state, extraction_error, imported_at
          ) VALUES (?, ?, ?, ?, 'application/pdf', ?, ?, 1, ?, ?, ?)`,
        )
        .run(
          sourceFileId,
          thesisId,
          originalName,
          storedRelativePath,
          stat.size,
          sha256,
          extractionState,
          extracted.warning ?? null,
          now,
        );
      for (const page of extracted.pages) {
        manager.operational
          .prepare(
            `INSERT INTO source_pages(
              id, source_file_id, thesis_id, page_number, extracted_text, provenance,
              review_state, verified_at
            ) VALUES (?, ?, ?, ?, ?, 'extracted', ?, ?)`,
          )
          .run(
            randomUUID(),
            sourceFileId,
            thesisId,
            page.pageNumber,
            page.text,
            autoVerified && page.text ? 'verified' : 'unreviewed',
            autoVerified && page.text ? now : null,
          );
      }
      for (const section of sections) {
        if (!section.content.trim()) continue;
        manager.operational
          .prepare(
            `INSERT INTO research_sections(
              id, thesis_id, kind, content, provenance, source_page_start, source_page_end,
              review_state, created_at, updated_at, verified_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            randomUUID(),
            thesisId,
            section.kind,
            section.content.trim(),
            section.provenance ?? 'manual',
            section.sourcePageStart ?? null,
            section.sourcePageEnd ?? null,
            autoVerified ? 'verified' : 'needs_review',
            now,
            now,
            autoVerified ? now : null,
          );
      }
      insertLabels(manager, thesisId, metadata.authors ?? [], metadata.keywords ?? [], autoVerified);
      insertConcepts(manager, thesisId, metadata, autoVerified);
      for (const [field, value] of metadataStrings(metadata)) {
        manager.operational
          .prepare(
            `INSERT INTO metadata_evidence(
              id, thesis_id, field_name, value_text, provenance, source_page_number,
              review_state, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
          )
          .run(
            randomUUID(),
            thesisId,
            field,
            value,
            options.autoVerifySynthetic ? 'extracted' : 'manual',
            autoVerified ? 'verified' : 'needs_review',
            now,
            now,
          );
      }
      recordInitialRevision(manager.operational, thesisId);
      if (autoVerified) {
        manager.operational
          .prepare(
            `INSERT INTO verification_events(
              id, thesis_id, thesis_revision, action, reviewer, note, snapshot_json, created_at
            ) VALUES (?, ?, 1, 'verified', 'PACS demo setup', ?, ?, ?)`,
          )
          .run(
            randomUUID(),
            thesisId,
            'Synthetic fixture permission attested; extracted evidence auto-verified for demo use only.',
            JSON.stringify(getThesisDetail(manager.operational, thesisId)),
            now,
          );
      }
      const sourceRevision = bumpCorpusRevision(manager.operational);
      writeAuditEvent(manager.operational, {
        eventType: autoVerified ? 'demo.imported' : 'thesis.imported',
        entityType: 'thesis',
        entityId: thesisId,
        corpusRevision: sourceRevision,
        details: { sha256, corpusKind, permissionAttested: true, autoVerified },
      });
      if (autoVerified) {
        refreshFtsThesis(manager.operational, thesisId);
        markDerivedRevision(manager.operational, 'fts_revision', sourceRevision);
      }
    });
  } catch (error) {
    await unlink(destination).catch(() => undefined);
    throw error;
  }

  return {
    thesis: getThesisDetail(manager.operational, thesisId),
    extractedPageCount: extracted.pages.length,
    searchablePageCount: extracted.pages.filter((page) => page.text.trim()).length,
    warnings,
  };
}

async function refreshExistingSyntheticFixture(
  manager: DatabaseManager,
  thesisId: string,
  filePath: string,
  fileName: string,
  metadataOverride?: ImportMetadata,
): Promise<boolean> {
  const extracted = await extractPdfText(filePath);
  if (extracted.warning || extracted.pages.length === 0) {
    throw new AppError(422, 'DEMO_REFRESH_FAILED', extracted.warning ?? 'Synthetic fixture has no searchable pages.');
  }
  const metadata = {
    ...inferSyntheticDemoMetadata(extracted, fileName),
    ...(metadataOverride ?? {}),
    corpusKind: 'synthetic' as const,
  };
  const current = getThesisDetail(manager.operational, thesisId);
  const currentSections = new Map(current.sections.map((section) => [section.kind, section]));
  const desiredSections = (metadata.sections ?? []).map((section) => ({
    ...section,
    id: currentSections.get(section.kind)?.id,
    provenance: 'extracted' as const,
  }));
  const sectionChanged = desiredSections.some((section) => {
    const existing = currentSections.get(section.kind);
    return (
      !existing ||
      existing.content !== section.content ||
      existing.sourcePageStart !== (section.sourcePageStart ?? null) ||
      existing.sourcePageEnd !== (section.sourcePageEnd ?? null)
    );
  });
  const scalarChanged =
    current.title !== (metadata.title ?? null) ||
    current.year !== (metadata.year ?? null) ||
    current.program !== (metadata.program ?? null) ||
    current.abstract !== (metadata.abstract ?? null) ||
    current.researchProblem !== (metadata.researchProblem ?? null) ||
    current.objectives !== (metadata.objectives ?? null) ||
    current.methodology !== (metadata.methodology ?? null) ||
    current.findings !== (metadata.findings ?? null) ||
    current.limitations !== (metadata.limitations ?? null) ||
    current.recommendations !== (metadata.recommendations ?? null);
  if (!sectionChanged && !scalarChanged) return false;

  const updated = updateThesisReview(manager.operational, thesisId, {
    expectedRevision: current.revision,
    title: metadata.title,
    year: metadata.year,
    program: metadata.program,
    abstract: metadata.abstract,
    researchProblem: metadata.researchProblem,
    objectives: metadata.objectives,
    methodology: metadata.methodology,
    findings: metadata.findings,
    limitations: metadata.limitations,
    recommendations: metadata.recommendations,
    sections: desiredSections,
    note: 'Refreshed deterministic synthetic fixture extraction.',
  });
  const review = getReviewWorkspace(manager.operational, thesisId);
  verifyThesis(
    manager.operational,
    thesisId,
    {
      expectedRevision: updated.revision,
      reviewer: 'PACS demo setup',
      note: 'Synthetic fixture refreshed and re-verified from its local source PDF.',
      sectionIds: review.thesis.sections.map((section) => section.id),
      approvedPageNumbers: review.pages
        .filter((page) => page.extractedText.trim().length > 0)
        .map((page) => page.pageNumber),
    },
    refreshFtsThesis,
  );
  return true;
}

export async function setupDemoCorpus(
  manager: DatabaseManager,
  options: SetupDemoCorpusOptions,
): Promise<SetupDemoCorpusResult> {
  const { readdir } = await import('node:fs/promises');
  const recordsByFile = new Map((options.records ?? []).map((record) => [record.fileName, record]));
  const fileNames = (await readdir(options.fixtureDir, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.toLocaleLowerCase('en-US').endsWith('.pdf'))
    .map((entry) => entry.name)
    .sort();
  let imported = 0;
  let existing = 0;
  const thesisIds: string[] = [];
  const warnings: string[] = [];
  for (const fileName of fileNames) {
    const beforeCount = (
      manager.operational.prepare('SELECT count(*) AS count FROM source_files').get() as { count: number }
    ).count;
    const record = recordsByFile.get(fileName);
    const result = await importThesisPdf({
      manager,
      sourcePath: path.join(options.fixtureDir, fileName),
      originalName: fileName,
      mimeType: 'application/pdf',
      permissionAttested: true,
      metadata: record ? { ...record, corpusKind: 'synthetic' } : { corpusKind: 'synthetic' },
      onDuplicate: 'return',
      autoVerifySynthetic: true,
    });
    const afterCount = (
      manager.operational.prepare('SELECT count(*) AS count FROM source_files').get() as { count: number }
    ).count;
    if (afterCount > beforeCount) imported += 1;
    else {
      existing += 1;
      await refreshExistingSyntheticFixture(
        manager,
        result.thesis.id,
        path.join(options.fixtureDir, fileName),
        fileName,
        record,
      );
    }
    thesisIds.push(result.thesis.id);
    warnings.push(...result.warnings);
  }
  manager.operational
    .prepare(
      `INSERT INTO settings(key, value_json, updated_at) VALUES ('corpusMode', '"synthetic"', ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    )
    .run(new Date().toISOString());
  const mining = runSimilarityMining(manager, 'synthetic');
  return { imported, existing, thesisIds, warnings, mining };
}

export const seedDemoCorpus = setupDemoCorpus;
