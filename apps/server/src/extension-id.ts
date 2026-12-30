import { createHash } from 'node:crypto';

/** Chrome derives the ID of an extension loaded from a folder from that folder's path. */
export function extensionIdFor(folder: string, platform: NodeJS.Platform = process.platform) {
  const windows = platform === 'win32';
  const path = windows ? folder.replace(/^[a-z]:/, (drive) => drive.toUpperCase()) : folder;
  const hash = createHash('sha256').update(Buffer.from(path, windows ? 'utf16le' : 'utf8'));
  return hash
    .digest('hex')
    .slice(0, 32)
    .replace(/./g, (digit) => String.fromCharCode(97 + parseInt(digit, 16)));
}
