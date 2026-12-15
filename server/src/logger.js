import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

fs.mkdirSync(config.logDir, { recursive: true });

function writeLine(file, line) {
  try {
    fs.appendFileSync(path.join(config.logDir, file), line + '\n');
  } catch {
    // logging must never break the request
  }
}

export function logError(where, err) {
  const detail = err && err.stack ? err.stack : String(err);
  writeLine('error.log', `[${new Date().toISOString()}] ${where}: ${detail}`);
}

export function createStream(file) {
  return {
    write(msg) {
      writeLine(file, String(msg).replace(/\n$/, ''));
    },
  };
}
