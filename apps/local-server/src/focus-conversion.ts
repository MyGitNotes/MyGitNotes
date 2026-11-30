import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import YAML from 'yaml';
import { convertFocusPage, FOCUS_DOCUMENT, FOCUS_PAGE_FILE, FocusConversionError, isCompilationPath, NewerVersionError, type NotebookConfig, readWorkspaceDocument, SourceError } from '@mygitnotes/core';
import { getCurrentBranch } from '@mygitnotes/git';
import { localFileCatalog } from './file-manager.js';
import { repositoryOrDefault } from './request-workspace.js';
import { fail } from './route-errors.js';
import { readBoundedFile, regularPath, revisionOf } from './workspace-files.js';
import { serializeWorkspaceMutation } from './workspace-mutation.js';

/** The `id` of every compilation file in the worktree's notebooks, an unreadable file's left out: ids are unique per repository. */
function compilationIds(root: string, notebooks: NotebookConfig[]): string[] {
  const ids: string[] = [];
  for (const file of localFileCatalog(root, notebooks).files.keys()) {
    if (!isCompilationPath(file)) continue;
    try {
      const id = (YAML.parse(fs.readFileSync(path.join(root, file), 'utf8')) as { id?: unknown; } | null)?.id;
      if (typeof id === 'string') ids.push(id);
    } catch {
      // A file that does not parse names no id.
    }
  }
  return ids;
}

/** Refuses a target that exists, or whose folder cannot be made because a file stands where a folder of its path would be. */
function checkTarget(root: string, file: string) {
  const full = regularPath(root, file);
  if (fs.existsSync(full)) throw new SourceError(`${file} already exists. Nothing was converted.`, 409);
  let cursor = root;
  for (const part of path.posix.dirname(file).split('/')) {
    cursor = path.join(cursor, part);
    if (fs.existsSync(cursor) && !fs.statSync(cursor).isDirectory()) throw new SourceError(`${file} cannot be written. Nothing was converted.`, 409);
  }
  return full;
}

/**
 * `POST /api/focus-page/convert` (spec 2026-11-29-focus-compilation, Converting named Focuses): in a local worktree on
 * main, writes every named Focus of `.github-notes-focus.yaml` as a named Focus file (`convertFocusPage`) and deletes the
 * Focus file, all uncommitted for Changes. Every target is checked first and nothing is written when any write would
 * fail; a write that fails after all takes back what it wrote. `revision` is the Focus file's as last read.
 * Online, the browser stages the same files as drafts and the deletion, so a remote repository is refused here.
 */
export function createFocusConversionRouter(): Router {
  const router = Router();
  router.post('/', async (req, res) => {
    try {
      const revision = req.body?.revision;
      if (typeof revision !== 'string' || !revision || Object.keys(req.body).some(key => !['revision', 'repository'].includes(key))) throw new SourceError('Invalid Focus conversion.', 400);
      const { id, handle, config } = await repositoryOrDefault(res, req.body.repository);
      if (handle.kind !== 'local') throw new SourceError('Online, the conversion is staged in the browser and committed from Changes.', 400);
      const { root } = handle;
      const notebooks = config?.notebooks ?? [];
      await serializeWorkspaceMutation(root, async () => {
        if (await getCurrentBranch(root) !== 'main') throw new SourceError('Switch to main to convert the named Focuses.', 403);
        const raw = await readBoundedFile(root, FOCUS_PAGE_FILE, FOCUS_DOCUMENT.maxBytes, 'Focus configuration');
        if (raw === null) throw new SourceError('This repository has no named Focuses to convert.', 404);
        if (revisionOf(raw) !== revision) throw new SourceError('The Focus configuration changed. Reload it before converting.', 409);
        let page;
        try {
          page = readWorkspaceDocument(FOCUS_DOCUMENT, raw);
        } catch (error) {
          throw new SourceError(error instanceof NewerVersionError ? error.message : 'Invalid Focus YAML. Fix the file before converting.', 422);
        }
        let conversion;
        try {
          conversion = convertFocusPage({ page, notebooks, pathTaken: file => fs.existsSync(path.join(root, file)), takenIds: compilationIds(root, notebooks) });
        } catch (error) {
          throw error instanceof FocusConversionError ? new SourceError(error.message, 422) : error;
        }
        const focusFile = regularPath(root, FOCUS_PAGE_FILE);
        const targets = conversion.files.map(file => ({ ...file, full: checkTarget(root, file.path) }));
        const written: string[] = [], made: string[] = [];
        try {
          for (const target of targets) {
            const folder = await fsp.mkdir(path.dirname(target.full), { recursive: true });
            if (folder) made.push(folder);
            await fsp.writeFile(target.full, target.text, { flag: 'wx' });
            written.push(target.full);
          }
          await fsp.unlink(focusFile);
        } catch (error) {
          for (const file of written) await fsp.rm(file, { force: true });
          for (const folder of made.reverse()) await fsp.rm(folder, { recursive: true, force: true });
          throw error;
        }
        res.json({ files: conversion.files.map(file => ({ focusId: file.focusId, id: file.file.id, path: file.path })), removed: conversion.remove, repository: id });
      });
    } catch (error) {
      fail(res, error);
    }
  });
  return router;
}
