"use strict";
// Hardened JSON-file note storage for desknotes.
const fs = require("node:fs");
const path = require("node:path");

const ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const MAX_TITLE = 200;
const MAX_CONTENT = 20000;

function validateId(id) {
  if (typeof id !== "string" || !ID_PATTERN.test(id)) {
    throw new Error("invalid note id");
  }
  return id;
}

function validateNote(note) {
  if (!note || typeof note !== "object") throw new Error("invalid note");
  const id = validateId(note.id);
  if (typeof note.title !== "string" || note.title.length > MAX_TITLE) {
    throw new Error("invalid note title");
  }
  if (typeof note.content !== "string" || note.content.length > MAX_CONTENT) {
    throw new Error("invalid note content");
  }
  return { id, title: note.title, content: note.content };
}

class NotesStore {
  constructor(dir) {
    this.dir = dir;
    this.indexFile = path.join(dir, "notes.json");
  }

  loadIndex() {
    try {
      const data = JSON.parse(fs.readFileSync(this.indexFile, "utf8"));
      return Array.isArray(data) ? data.filter((item) => typeof item === "string") : [];
    } catch (err) {
      return [];
    }
  }

  saveIndex(ids) {
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = this.indexFile + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(ids), "utf8");
    fs.renameSync(tmp, this.indexFile);
  }

  notePath(id) {
    return path.join(this.dir, validateId(id) + ".json");
  }

  list() {
    return this.loadIndex().slice().sort().map((id) => this.read(id));
  }

  read(id) {
    const raw = fs.readFileSync(this.notePath(id), "utf8");
    return JSON.parse(raw);
  }

  save(note) {
    const clean = validateNote(note);
    const target = this.notePath(clean.id);
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = target + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(clean), "utf8");
    fs.renameSync(tmp, target);
    const ids = this.loadIndex();
    if (!ids.includes(clean.id)) {
      ids.push(clean.id);
      this.saveIndex(ids);
    }
    return clean;
  }

  remove(id) {
    const target = this.notePath(id);
    const existed = fs.existsSync(target);
    fs.rmSync(target, { force: true });
    this.saveIndex(this.loadIndex().filter((item) => item !== id));
    return existed;
  }
}

module.exports = { NotesStore, validateId, validateNote };
