import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { DocumentNode, Node } from '@markup-carve/carve';

const types: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.tif': 'image/tiff', '.tiff': 'image/tiff',
};
const maxFile = 64 * 1024 * 1024;
const maxTotal = 256 * 1024 * 1024;
type Resource = NonNullable<DocumentNode['resources']>[number];
export interface MediaEntry { href: string; bytes: Uint8Array; mediaType: string; digest: string }

function contained(root: string, href: string): string {
  if (!href || href.includes('\\') || href.includes('?') || href.includes('#')) throw new Error(`media path is not contained: ${href}`);
  const base = realpathSync(root);
  const file = realpathSync(path.resolve(base, href));
  const relative = path.relative(base, file);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error(`media path is outside root: ${href}`);
  return file;
}

function images(nodes: Node[], visit: (image: Extract<Node, { type: 'image' }>) => void): void {
  for (const node of nodes) {
    if (node.type === 'image') visit(node);
    if ('children' in node && Array.isArray(node.children)) images(node.children as Node[], visit);
    if ('caption' in node && node.caption) images(node.caption.children, visit);
    if ('title' in node && Array.isArray(node.title)) images(node.title, visit);
  }
}

/** Attach extracted Pandoc image bytes to an AST. The caller writes media beside its tree. */
export function attachMedia(ast: DocumentNode, extractedRoot: string, sidecarName: string, sourceRoot?: string): { media: MediaEntry[]; warnings: string[] } {
  const media: MediaEntry[] = [];
  const warnings: string[] = [];
  const bySource = new Map<string, MediaEntry>();
  const byHref = new Map<string, MediaEntry>();
  let total = 0;
  images(ast.children, image => {
    const source = image.src;
    if (!source || /^[a-z][a-z0-9+.-]*:/iu.test(source)) return;
    let entry = bySource.get(source);
    if (!entry) {
      try {
        let file: string;
        try { file = contained(extractedRoot, source); }
        catch (error) {
          if (!sourceRoot || path.isAbsolute(source) || !(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
          file = contained(sourceRoot, source);
        }
        const mediaType = types[path.extname(file).toLowerCase()];
        if (!mediaType) throw new Error('unsupported image media type');
        const size = statSync(file).size;
        if (size > maxFile) throw new Error('media size limit exceeded');
        const bytes = readFileSync(file);
        const digest = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
        const name = `sha256-${digest.slice(7)}${path.extname(file).toLowerCase()}`;
        const href = `${sidecarName}/${name}`;
        entry = byHref.get(href);
        if (!entry) {
          if (total + bytes.length > maxTotal || media.length >= 4096) throw new Error('media bundle limit exceeded');
          entry = { href, bytes, mediaType, digest };
          total += bytes.length;
          media.push(entry);
          byHref.set(href, entry);
        }
        bySource.set(source, entry);
      } catch (error) { warnings.push(`image ${source}: ${error instanceof Error ? error.message : String(error)}`); return; }
    }
    image.src = entry.href;
    image.resourceId = entry.href;
  });
  if (media.length) ast.resources = media.map(({ href, bytes, mediaType, digest }): Resource => ({ id: href, href, mediaType, digest, size: bytes.length }));
  return { media, warnings };
}

export function writeMedia(media: MediaEntry[], output: string): void {
  if (!media.length) return;
  mkdirSync(`${output}.media`, { recursive: true });
  const root = path.dirname(path.resolve(output));
  if (realpathSync(`${output}.media`) !== path.resolve(`${output}.media`)) throw new Error('media directory is a symlink');
  for (const entry of media) {
    const file = path.join(root, entry.href);
    try {
      const current = lstatSync(file);
      if (!current.isFile()) throw new Error(`media target is not a regular file: ${file}`);
      const bytes = readFileSync(file);
      if (!Buffer.from(bytes).equals(Buffer.from(entry.bytes))) throw new Error(`media target has different bytes: ${file}`);
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') writeFileSync(file, entry.bytes, { flag: 'wx' });
      else throw error;
    }
  }
}

/** Drain extracted bytes after the sidecar is written; temporary paths are left for OS pruning. */
export function drainExtractedMedia(root: string): void {
  for (const entry of readdirSync(root, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    truncateSync(path.join(entry.parentPath, entry.name), 0);
  }
}

/** Resolve only manifest-listed images and verify the bytes before Pandoc sees them. */
export function resolveBundleImage(ast: DocumentNode, source: string, root: string): { bytes: Uint8Array; mimeType: string } | undefined {
  const resource = ast.resources?.find(item => item.id === source);
  if (!resource) return undefined;
  if (resource.href !== source) throw new Error(`media manifest href mismatch: ${source}`);
  if (path.isAbsolute(source)) throw new Error(`media path is not relative: ${source}`);
  const bytes = readFileSync(contained(root, resource.href!));
  const digest = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
  if (digest !== resource.digest || (resource.size !== undefined && bytes.length !== resource.size)) throw new Error(`media digest or size mismatch: ${source}`);
  return { bytes, mimeType: resource.mediaType };
}
