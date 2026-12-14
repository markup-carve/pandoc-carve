import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import type { PandocDoc, PandocNode } from './pandoc.js';
import { isCarrierFormat, nativeNodes } from './native.js';

export interface WriterOptions {
  offline?: boolean;
  /** Absolute directory containing images used by an offline document. */
  resourceRoot?: string;
  /** Supply image bytes without allowing Pandoc to resolve the target. */
  resolveImage?: (source: string) => { bytes: Uint8Array; mimeType: string } | undefined;
}

const mime: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.tif': 'image/tiff', '.tiff': 'image/tiff',
};

function localImage(source: string, root: string): { bytes: Uint8Array; mimeType: string } {
  let decoded: string;
  try { decoded = decodeURIComponent(source); }
  catch { throw new Error(`offline image target has invalid encoding: ${source}`); }
  if (path.isAbsolute(decoded) || decoded.includes('\\') || decoded.includes('?') || decoded.includes('#')) throw new Error(`offline image target is not a contained path: ${source}`);
  const realRoot = realpathSync(root);
  const target = realpathSync(path.resolve(realRoot, decoded));
  const relative = path.relative(realRoot, target);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error(`offline image target is outside resource root: ${source}`);
  const mimeType = mime[path.extname(target).toLowerCase()];
  if (!mimeType) throw new Error(`offline image has unsupported media type: ${source}`);
  return { bytes: readFileSync(target), mimeType };
}

/** Prepare all nested Pandoc nodes for a writer and resolve images before Pandoc starts. */
export function preparePandocForWriter(doc: PandocDoc, format: string, options: WriterOptions = {}): PandocDoc {
  if (options.resourceRoot !== undefined && !path.isAbsolute(options.resourceRoot)) throw new Error('resourceRoot must be an absolute path');
  const native = isCarrierFormat(format) ? doc : nativeNodes(doc, format);
  return options.offline || options.resolveImage ? embedImages(native, options) as PandocDoc : native;
}

function embedImages(value: unknown, options: WriterOptions): unknown {
  if (Array.isArray(value)) return value.map(item => embedImages(item, options));
  if (!value || typeof value !== 'object') return value;
  const node = value as PandocNode;
  if (node.t === 'Image' && Array.isArray(node.c)) {
    const parts = node.c as [unknown, unknown, [string, string]];
    const source = parts[2][0];
    if (/^data:image\/[a-z0-9.+-]+;base64,(?:[a-z0-9+/]{4})*(?:[a-z0-9+/]{2}==|[a-z0-9+/]{3}=)?$/iu.test(source)) {
      return { t: 'Image', c: [parts[0], embedImages(parts[1], options), parts[2]] };
    }
    const resolved = options.resolveImage?.(source) ?? (options.offline && options.resourceRoot ? localImage(source, options.resourceRoot) : undefined);
    if (!resolved) {
      if (!options.offline) return { t: 'Image', c: [parts[0], embedImages(parts[1], options), parts[2]] };
      throw new Error(`offline image has no resolver: ${source}`);
    }
    if (!/^image\/[a-z0-9.+-]+$/iu.test(resolved.mimeType)) throw new Error(`invalid image media type: ${resolved.mimeType}`);
    return { t: 'Image', c: [parts[0], embedImages(parts[1], options), [`data:${resolved.mimeType};base64,${Buffer.from(resolved.bytes).toString('base64')}`, parts[2][1]]] };
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, embedImages(item, options)]));
}
