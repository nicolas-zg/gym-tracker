const DB = {
  _db: null,

  async open() {
    if (this._db) return this._db;
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('gym-tracker-v1', 1);
      req.onupgradeneeded = e => {
        const db = e.target.result;
        db.createObjectStore('exercises', { keyPath: 'id' });
        db.createObjectStore('presets', { keyPath: 'id' });
        const sessions = db.createObjectStore('sessions', { keyPath: 'id' });
        sessions.createIndex('date', 'date');
        sessions.createIndex('presetId', 'presetId');
        const meals = db.createObjectStore('meals', { keyPath: 'id' });
        meals.createIndex('date', 'date');
        db.createObjectStore('settings', { keyPath: 'id' });
      };
      req.onsuccess = e => { this._db = e.target.result; resolve(this._db); };
      req.onerror = () => reject(req.error);
    });
  },

  async get(store, id) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const req = db.transaction(store, 'readonly').objectStore(store).get(id);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
  },

  async put(store, value) {
    const db = await this.open();
    const plain = JSON.parse(JSON.stringify(value)); // strip Alpine reactive proxies before structured clone
    return new Promise((resolve, reject) => {
      const req = db.transaction(store, 'readwrite').objectStore(store).put(plain);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },

  async delete(store, id) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const req = db.transaction(store, 'readwrite').objectStore(store).delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  },

  async getAll(store) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const req = db.transaction(store, 'readonly').objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },

  async getByDateRange(store, start, end) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const range = IDBKeyRange.bound(start, end);
      const req = db.transaction(store, 'readonly').objectStore(store).index('date').getAll(range);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },

  genId(prefix) {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  },

  async exportAll() {
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      exercises: await this.getAll('exercises'),
      presets:   await this.getAll('presets'),
      sessions:  await this.getAll('sessions'),
      meals:     await this.getAll('meals'),
      settings:  await this.getAll('settings'),
    };
  },

  async importAll(data) {
    for (const store of ['exercises', 'presets', 'sessions', 'meals', 'settings']) {
      const db = await this.open();
      await new Promise((res, rej) => {
        const tx = db.transaction(store, 'readwrite');
        const req = tx.objectStore(store).clear();
        req.onsuccess = res;
        tx.onerror = () => rej(tx.error);
      });
      for (const record of (data[store] || [])) await this.put(store, record);
    }
  },

  async seed() {
    if (!await this.get('settings', 'prefs')) {
      await this.put('settings', { id: 'prefs', unit: 'kg', theme: 'dark' });
    }
  },
};
