import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { DocumentNode, Node } from '@markup-carve/carve';

const types: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.tif': 'image/tiff', '.tiff': 'image/tiff',
};
const maxFile = 64 * 1024 * 1024;
const maxTotal = 256 * 1024 * 1024;
function sniffImage(bytes: Buffer): { mediaType: string; extension: string } | undefined {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return { mediaType: 'image/png', extension: '.png' };
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return { mediaType: 'image/jpeg', extension: '.jpg' };
  if (['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))) return { mediaType: 'image/gif', extension: '.gif' };
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return { mediaType: 'image/webp', extension: '.webp' };
  if (bytes.subarray(0, 4).equals(Buffer.from('49492a00', 'hex')) || bytes.subarray(0, 4).equals(Buffer.from('4d4d002a', 'hex'))) return { mediaType: 'image/tiff', extension: '.tif' };
  if (/^(?:\ufeff|\s|<\?xml[^>]*>)*<svg(?:\s|>)/iu.test(bytes.toString('utf8', 0, 1024))) return { mediaType: 'image/svg+xml', extension: '.svg' };
  return undefined;
}
type Resource = NonNullable<DocumentNode['resources']>[number];
type Metadata = NonNullable<DocumentNode['metadata']>;
type MetadataValue = NonNullable<Metadata['fields']>[string];
type Image = Extract<Node, { type: 'image' }>;
export interface MediaEntry { href: string; bytes: Uint8Array; mediaType: string; digest: string }
export const isBundleResource = (resource: Resource): boolean => resource.mediaType.startsWith('image/') && resource.id === resource.href && /(?:^|\/)sha256-[0-9a-f]{64}\.[a-z0-9]+$/u.test(resource.id);
export function referencedBundleIds(ast: DocumentNode): Set<string> {
  const resources = new Set(ast.resources?.filter(isBundleResource).map(item => item.id));
  const ids = new Set<string>();
  documentImages(ast, image => {
    if (image.src && image.src === image.resourceId && resources.has(image.src)) ids.add(image.src);
  });
  return ids;
}

function contained(root: string, href: string): string {
  if (!href) throw new Error(`media path is not contained: ${href}`);
  const base = realpathSync(root);
  const file = realpathSync(path.resolve(base, href));
  const relative = path.relative(base, file);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error(`media path is outside root: ${href}`);
  return file;
}

function metadataValueImages(value: MetadataValue, visit: (image: Image) => void): void {
  if (value.kind === 'inlines' || value.kind === 'blocks') images(value.value, visit);
  else if (value.kind === 'list') value.value.forEach(item => metadataValueImages(item, visit));
  else if (value.kind === 'map') Object.values(value.value).forEach(item => metadataValueImages(item, visit));
}

function metadataImages(metadata: Metadata, visit: (image: Image) => void): void {
  for (const field of ['title', 'subtitle', 'abstract'] as const) if (metadata[field]) images(metadata[field], visit);
  if (metadata.bibliography?.title) images(metadata.bibliography.title, visit);
  if (metadata.bibliography?.containerTitle) images(metadata.bibliography.containerTitle, visit);
  for (const item of [...(metadata.headers ?? []), ...(metadata.footers ?? [])]) images(item.children, visit);
  for (const value of Object.values(metadata.fields ?? {})) metadataValueImages(value, visit);
}

function images(nodes: Node[], visit: (image: Image) => void): void {
  for (const node of nodes) {
    if (node.type === 'image') visit(node);
    for (const field of ['children', 'short', 'title', 'fallback', 'longDescription', 'prefix', 'suffix', 'pairs', 'base', 'annotation', 'columns'] as const) {
      const value = (node as Node & Partial<Record<typeof field, Node[]>>)[field];
      if (Array.isArray(value)) images(value, visit);
    }
    if ('caption' in node && node.caption) images([node.caption], visit);
    if ('locator' in node && node.locator) images(node.locator.children, visit);
    if ('slots' in node && node.slots) for (const slot of Object.values(node.slots)) images(slot, visit);
    if (node.metadata) metadataImages(node.metadata, visit);
  }
}

function documentImages(ast: DocumentNode, visit: (image: Image) => void): void {
  images(ast.children, visit);
  if (ast.metadata) metadataImages(ast.metadata, visit);
}

/** Attach extracted Pandoc image bytes to an AST. The caller writes media beside its tree. */
export function attachMedia(ast: DocumentNode, extractedRoot: string, sidecarName: string, sourceRoot?: string, offline = false): { media: MediaEntry[]; warnings: string[] } {
  const media: MediaEntry[] = [];
  const warnings: string[] = [];
  const bySource = new Map<string, MediaEntry>();
  const byHref = new Map<string, MediaEntry>();
  let total = 0;
  documentImages(ast, image => {
    const source = image.src;
    if (!source) return;
    if (/^[a-z][a-z0-9+.-]*:/iu.test(source) && !path.isAbsolute(source)) {
      if (offline && !/^data:image\//iu.test(source)) warnings.push(`image ${source}: remote image cannot be bundled offline`);
      return;
    }
    let entry = bySource.get(source);
    if (!entry) {
      try {
        let lookup = source;
        if (!path.isAbsolute(source)) {
          try { lookup = decodeURIComponent(source); }
          catch { throw new Error(`media path has invalid encoding: ${source}`); }
        }
        let file: string;
        try { file = contained(extractedRoot, lookup); }
        catch (error) {
          if (!sourceRoot || (!path.isAbsolute(source) && !(error instanceof Error && 'code' in error && error.code === 'ENOENT'))) throw error;
          if (path.isAbsolute(source)) {
            try { lookup = decodeURIComponent(source); }
            catch { throw new Error(`media path has invalid encoding: ${source}`); }
          }
          file = contained(sourceRoot, lookup);
        }
        const size = statSync(file).size;
        if (size > maxFile) throw new Error('media size limit exceeded');
        const bytes = readFileSync(file);
        const extension = path.extname(lookup).toLowerCase();
        const sniffed = types[extension] ? undefined : sniffImage(bytes);
        const mediaType = types[extension] ?? sniffed?.mediaType;
        const nameExtension = types[extension] ? extension : sniffed?.extension;
        if (!mediaType || !nameExtension) throw new Error('unsupported image media type');
        const digest = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
        const name = `sha256-${digest.slice(7)}${nameExtension}`;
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
  mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
  const root = realpathSync(path.dirname(path.resolve(output)));
  for (const entry of media) {
    if (path.isAbsolute(entry.href)) throw new Error(`media href is not relative: ${entry.href}`);
    const file = path.resolve(root, entry.href);
    const relative = path.relative(root, file);
    if (relative === '..' || relative.startsWith(`..${path.sep}`)) throw new Error(`media href is outside output directory: ${entry.href}`);
    mkdirSync(path.dirname(file), { recursive: true });
    const realDirectory = realpathSync(path.dirname(file));
    const realRelative = path.relative(root, realDirectory);
    if (realRelative === '..' || realRelative.startsWith(`..${path.sep}`)) throw new Error(`media directory is outside output directory: ${entry.href}`);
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

/** Resolve only manifest-listed images and verify the bytes before Pandoc sees them. */
export function resolveBundleImage(ast: DocumentNode, source: string, root: string): { bytes: Uint8Array; mimeType: string } | undefined {
  const resource = ast.resources?.find(item => item.id === source);
  if (!resource || !isBundleResource(resource)) return undefined;
  if (path.isAbsolute(source)) throw new Error(`media path is not relative: ${source}`);
  const file = contained(root, resource.href!);
  if (statSync(file).size > maxFile) throw new Error(`media size limit exceeded: ${source}`);
  const bytes = readFileSync(file);
  const digest = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
  if (digest !== resource.digest || (resource.size !== undefined && bytes.length !== resource.size)) throw new Error(`media digest or size mismatch: ${source}`);
  return { bytes, mimeType: resource.mediaType };
}

/** Copy a tree's existing bundle to the sidecar of a new AST filename. */
export function relocateMedia(ast: DocumentNode, root: string, sidecarName: string): MediaEntry[] {
  const media: MediaEntry[] = [];
  const renamed = new Map<string, string>();
  for (const resource of ast.resources ?? []) {
    if (!isBundleResource(resource)) continue;
    const resolved = resolveBundleImage(ast, resource.id, root)!;
    const href = `${sidecarName}/${path.basename(resource.id)}`;
    media.push({ href, bytes: resolved.bytes, mediaType: resolved.mimeType, digest: resource.digest });
    renamed.set(resource.id, href);
    resource.id = href;
    resource.href = href;
  }
  documentImages(ast, image => {
    if (image.resourceId && renamed.has(image.resourceId)) image.resourceId = renamed.get(image.resourceId)!;
    if (image.src && renamed.has(image.src)) image.src = renamed.get(image.src)!;
  });
  return media;
}
