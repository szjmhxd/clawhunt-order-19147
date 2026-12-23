"use strict";
// JSON-file note storage for desknotes with input validation and atomic writes.
const fs = require("node:fs");
const path = require("node:path");

// Valid note ids must match this pattern to prevent path traversal.
const ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const MAX_TITLE_LENGTH = 200;
const MAX_CONTENT_LENGTH = 20000;

function validateId(id) {
  if (typeof id !== "string" || !ID_PATTERN.test(id)) {
    throw new Error(`Invalid note id: ${JSON.stringify(id)}`);
  }
  return id;
}

class NotesStore {
  constructor(dir) {
    if (typeof dir !== "string" || dir.length === 0) {
      throw new Error("NotesStore requires a directory");
    }
    this.dir = dir;
    this.indexFile = path.join(dir, "notes.json");
  }

  loadIndex() {
    try {
      const raw = fs.readFileSync(this.indexFile, "utf8");
      const data = JSON.parse(raw);
      return Array.isArray(data) ? data.filter((id) => typeof id === "string") : [];
    } catch (err) {
      return [];
    }
  }

  // Atomic write: write to a temp file in the same directory, then rename.
  writeFileAtomic(filePath, data) {
    const tmpPath = path.join(
      path.dirname(filePath),
      `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`
    );
    fs.writeFileSync(tmpPath, data, "utf8");
    try {
      fs.renameSync(tmpPath, filePath);
    } catch (err) {
      try {
        fs.rmSync(tmpPath, { force: true });
      } catch (cleanupErr) {
        // Ignore cleanup failures.
      }
      throw err;
    }
  }

  saveIndex(ids) {
    fs.mkdirSync(this.dir, { recursive: true });
    this.writeFileAtomic(this.indexFile, JSON.stringify(ids));
  }

  notePath(id) {
    validateId(id);
    return path.join(this.dir, id + ".json");
  }

  list() {
    return this.loadIndex()
      .slice()
      .sort()
      .map((id) => this.read(id));
  }

  read(id) {
    validateId(id);
    const raw = fs.readFileSync(this.notePath(id), "utf8");
    return JSON.parse(raw);
  }

  save(note) {
    if (note === null || typeof note !== "object" || Array.isArray(note)) {
      throw new Error("note must be an object");
    }
    validateId(note.id);
    if (typeof note.title !== "string" || note.title.length > MAX_TITLE_LENGTH) {
      throw new Error("note.title must be a string of length <= 200");
    }
    if (typeof note.content !== "string" || note.content.length > MAX_CONTENT_LENGTH) {
      throw new Error("note.content must be a string of length <= 20000");
    }
    const normalized = { id: note.id, title: note.title, content: note.content };
    fs.mkdirSync(this.dir, { recursive: true });
    this.writeFileAtomic(this.notePath(note.id), JSON.stringify(normalized));
    const ids = this.loadIndex();
    if (!ids.includes(note.id)) {
      ids.push(note.id);
      this.saveIndex(ids);
    }
    return normalized;
  }

  remove(id) {
    validateId(id);
    const filePath = this.notePath(id);
    const existed = fs.existsSync(filePath);
    fs.rmSync(filePath, { force: true });
    const ids = this.loadIndex();
    if (ids.includes(id)) {
      this.saveIndex(ids.filter((item) => item !== id));
    }
    return existed;
  }
}

module.exports = { NotesStore };
