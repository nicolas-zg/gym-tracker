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

    const DEFAULT_EXERCISES = [
      // Bodyweight
      ['pushup', 'Push-up', 'Chest', 'Bodyweight'],
      ['pullup', 'Pull-up', 'Back', 'Bodyweight'],
      ['chinup', 'Chin-up', 'Back', 'Bodyweight'],
      ['dip', 'Dip', 'Arms', 'Bodyweight'],
      ['bwsquat', 'Bodyweight Squat', 'Legs', 'Bodyweight'],
      ['lunge', 'Lunge', 'Legs', 'Bodyweight'],
      ['plank', 'Plank', 'Core', 'Bodyweight'],
      ['situp', 'Sit-up', 'Core', 'Bodyweight'],
      ['burpee', 'Burpee', 'Full Body', 'Bodyweight'],
      ['mountainclimber', 'Mountain Climber', 'Core', 'Bodyweight'],
      ['jumprope', 'Jump Rope', 'Cardio', 'Bodyweight'],
      // Free weights
      ['benchpress', 'Barbell Bench Press', 'Chest', 'Free Weights'],
      ['backsquat', 'Barbell Back Squat', 'Legs', 'Free Weights'],
      ['deadlift', 'Deadlift', 'Full Body', 'Free Weights'],
      ['rdl', 'Romanian Deadlift', 'Legs', 'Free Weights'],
      ['ohp', 'Overhead Press', 'Shoulders', 'Free Weights'],
      ['barbellrow', 'Barbell Row', 'Back', 'Free Weights'],
      ['dbcurl', 'Dumbbell Curl', 'Arms', 'Free Weights'],
      ['dbshoulderpress', 'Dumbbell Shoulder Press', 'Shoulders', 'Free Weights'],
      ['dblunge', 'Dumbbell Lunge', 'Legs', 'Free Weights'],
      ['inclinedbpress', 'Incline Dumbbell Press', 'Chest', 'Free Weights'],
      ['hipthrust', 'Barbell Hip Thrust', 'Legs', 'Free Weights'],
      ['kbswing', 'Kettlebell Swing', 'Full Body', 'Free Weights'],
      // Machines
      ['latpulldown', 'Lat Pulldown', 'Back', 'Machine'],
      ['seatedcablerow', 'Seated Cable Row', 'Back', 'Machine'],
      ['legpress', 'Leg Press', 'Legs', 'Machine'],
      ['legextension', 'Leg Extension', 'Legs', 'Machine'],
      ['legcurl', 'Leg Curl', 'Legs', 'Machine'],
      ['chestpressmachine', 'Chest Press Machine', 'Chest', 'Machine'],
      ['shoulderpressmachine', 'Shoulder Press Machine', 'Shoulders', 'Machine'],
      ['pecdeck', 'Pec Deck', 'Chest', 'Machine'],
      ['cablecrossover', 'Cable Crossover', 'Chest', 'Machine'],
      ['assistedpullup', 'Assisted Pull-up Machine', 'Back', 'Machine'],
      ['assisteddip', 'Assisted Dip Machine', 'Arms', 'Machine'],
      ['smithsquat', 'Smith Machine Squat', 'Legs', 'Machine'],
      ['hipabductor', 'Hip Abductor Machine', 'Legs', 'Machine'],
      ['hipadductor', 'Hip Adductor Machine', 'Legs', 'Machine'],
      ['rotarytorso', 'Rotary Torso Machine', 'Core', 'Machine'],
      ['triceppushdown', 'Cable Tricep Pushdown', 'Arms', 'Machine'],
      ['cablecurl', 'Cable Bicep Curl', 'Arms', 'Machine'],
      // Cardio machines
      ['treadmill', 'Treadmill', 'Cardio', 'Machine'],
      ['stairmaster', 'StairMaster', 'Cardio', 'Machine'],
      ['elliptical', 'Elliptical', 'Cardio', 'Machine'],
      ['rowingmachine', 'Rowing Machine', 'Cardio', 'Machine'],
      ['statbike', 'Stationary Bike', 'Cardio', 'Machine'],
      ['assaultbike', 'Assault Bike', 'Cardio', 'Machine'],
    ];

    const existingNames = new Set((await this.getAll('exercises')).map(e => e.name.toLowerCase()));
    for (const [slug, name, muscleGroup, equipment] of DEFAULT_EXERCISES) {
      if (existingNames.has(name.toLowerCase())) continue;
      await this.put('exercises', { id: `ex_${slug}`, name, muscleGroup, equipment, notes: '' });
    }
  },
};
