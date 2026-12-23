"use strict";
// Simple JSON-file note storage for desknotes.
const fs = require("node:fs");
const path = require("node:path");

class NotesStore {
  constructor(dir) {
    this.dir = dir;
    this.indexFile = path.join(dir, "notes.json");
  }

  loadIndex() {
    try {
      const raw = fs.readFileSync(this.indexFile, "utf8");
      const data = JSON.parse(raw);
      return Array.isArray(data) ? data : [];
    } catch (err) {
      return [];
    }
  }

  saveIndex(ids) {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.indexFile, JSON.stringify(ids), "utf8");
  }

  notePath(id) {
    return path.join(this.dir, id + ".json");
  }

  list() {
    return this.loadIndex().map((id) => this.read(id));
  }

  read(id) {
    const raw = fs.readFileSync(this.notePath(id), "utf8");
    return JSON.parse(raw);
  }

  save(note) {
    const id = note && note.id;
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.notePath(id), JSON.stringify(note), "utf8");
    const ids = this.loadIndex();
    if (!ids.includes(id)) {
      ids.push(id);
      this.saveIndex(ids);
    }
    return note;
  }

  remove(id) {
    fs.rmSync(this.notePath(id), { force: true });
    this.saveIndex(this.loadIndex().filter((item) => item !== id));
    return true;
  }

  readFile(filePath) {
    return fs.readFileSync(filePath, "utf8");
  }
}

module.exports = { NotesStore };
