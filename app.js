const MUSCLE_GROUPS = ['Chest', 'Back', 'Legs', 'Shoulders', 'Arms', 'Core', 'Cardio', 'Full Body', 'Other'];
const GENERATOR_MUSCLE_GROUPS = MUSCLE_GROUPS.filter(mg => mg !== 'Other');
const EQUIPMENT_TYPES = ['Bodyweight', 'Free Weights', 'Machine'];
const MEAL_TYPES = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatDate(iso) {
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

function formatDuration(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function gymApp() {
  return {
    loading: true,
    currentView: 'today',
    settings: { unit: 'kg', theme: 'dark' },
    exercises: [],
    presets: [],
    activeSession: null,
    sessionHints: {},
    elapsed: '0:00',
    _timer: null,
    todayMeals: [],
    historySessions: [],
    historyMeals: [],
    progressExerciseId: '',

    showExerciseModal: false,
    exerciseForm: { id: null, name: '', muscleGroup: 'Other', equipment: 'Free Weights', notes: '' },
    MUSCLE_GROUPS,
    EQUIPMENT_TYPES,
    GENERATOR_MUSCLE_GROUPS,

    showPresetModal: false,
    presetForm: { id: null, name: '', exercises: [] },
    presetPickerExerciseId: '',

    showMealModal: false,
    mealForm: { id: null, date: '', type: 'Breakfast', description: '', calories: null, protein: null },
    MEAL_TYPES,

    showAddExercisePicker: false,
    addExercisePickerId: '',

    showGenerator: false,
    generatorStep: 'form',
    generatorForm: { muscleGroups: [], duration: 45 },
    generatedWorkout: null,
    generatorError: '',
    generatorAddExerciseId: '',

    async init() {
      if (navigator.storage?.persist) await navigator.storage.persist();
      await DB.seed();
      this.settings = await DB.get('settings', 'prefs');
      this._applyTheme(this.settings.theme);
      await this._loadMasterData();

      const sessions = await DB.getAll('sessions');
      this.activeSession = sessions.find(s => s.status === 'active') || null;
      if (this.activeSession) {
        this._startTimer();
        await this._loadSessionHints();
      }

      this.todayMeals = (await DB.getAll('meals'))
        .filter(m => m.date === todayISO())
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

      this.loading = false;

      this.$watch('currentView', async view => {
        if (view === 'history') await this.loadHistory();
      });
    },

    async _loadMasterData() {
      this.exercises = (await DB.getAll('exercises')).sort((a, b) => a.name.localeCompare(b.name));
      this.presets = (await DB.getAll('presets')).sort((a, b) => a.name.localeCompare(b.name));
    },

    exerciseName(id) {
      return this.exercises.find(e => e.id === id)?.name || '(deleted exercise)';
    },
    isCardio(exerciseId) {
      return this.exercises.find(e => e.id === exerciseId)?.muscleGroup === 'Cardio';
    },
    targetLabel(pe) {
      return pe.targetDuration != null ? `${pe.targetDuration} min` : `${pe.targetSets}×${pe.targetReps}`;
    },
    setLabel(set) {
      return set.duration != null ? `${set.duration} min` : `${set.reps}×${set.weight}`;
    },

    // ---------- Theme / Settings ----------
    _applyTheme(theme) {
      document.documentElement.setAttribute('data-theme', theme);
      this.settings.theme = theme;
    },
    async toggleTheme() {
      this._applyTheme(this.settings.theme === 'dark' ? 'light' : 'dark');
      await DB.put('settings', this.settings);
    },
    async setUnit(unit) {
      this.settings.unit = unit;
      await DB.put('settings', this.settings);
    },
    async exportData() {
      const data = await DB.exportAll();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `gym-tracker-backup-${todayISO()}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      this.settings.lastBackupAt = new Date().toISOString();
      await DB.put('settings', this.settings);
    },
    backupReminder() {
      if (!this.settings.lastBackupAt) return 'Never backed up — storage can be cleared without warning.';
      const days = Math.floor((Date.now() - new Date(this.settings.lastBackupAt)) / 86400000);
      if (days < 14) return `Last backup: ${days === 0 ? 'today' : days + 'd ago'}`;
      return `Last backup ${days}d ago — export a fresh copy.`;
    },
    async importData(event) {
      const file = event.target.files[0];
      if (!file) return;
      const text = await file.text();
      const data = JSON.parse(text);
      await DB.importAll(data);
      await this._loadMasterData();
      this.settings = await DB.get('settings', 'prefs');
      event.target.value = '';
      alert('Import complete.');
    },
    async clearAllData() {
      if (!confirm('Delete ALL workouts, exercises, presets and meals? This cannot be undone.')) return;
      await DB.importAll({});
      await DB.seed();
      this.exercises = [];
      this.presets = [];
      this.activeSession = null;
      this.todayMeals = [];
      this.historySessions = [];
      this.historyMeals = [];
    },

    // ---------- Exercise library ----------
    openExerciseModal(ex) {
      this.exerciseForm = ex
        ? { ...ex }
        : { id: null, name: '', muscleGroup: 'Other', equipment: 'Free Weights', notes: '' };
      this.showExerciseModal = true;
    },
    async saveExercise() {
      if (!this.exerciseForm.name.trim()) return;
      const record = { ...this.exerciseForm, id: this.exerciseForm.id || DB.genId('ex') };
      await DB.put('exercises', record);
      await this._loadMasterData();
      this.showExerciseModal = false;
    },
    async deleteExercise(id) {
      if (!confirm('Delete this exercise? It will remain in past workout history.')) return;
      await DB.delete('exercises', id);
      await this._loadMasterData();
    },

    // ---------- Presets (workout plans) ----------
    openPresetModal(preset) {
      this.presetForm = preset
        ? { ...preset, exercises: preset.exercises.map(e => ({ ...e })) }
        : { id: null, name: '', exercises: [] };
      this.presetPickerExerciseId = '';
      this.showPresetModal = true;
    },
    addExerciseToPresetForm() {
      if (!this.presetPickerExerciseId) return;
      this.presetForm.exercises.push(
        this.isCardio(this.presetPickerExerciseId)
          ? { exerciseId: this.presetPickerExerciseId, targetDuration: 20 }
          : { exerciseId: this.presetPickerExerciseId, targetSets: 3, targetReps: 10 }
      );
      this.presetPickerExerciseId = '';
    },
    removeExerciseFromPresetForm(idx) {
      this.presetForm.exercises.splice(idx, 1);
    },
    moveExerciseInPresetForm(idx, dir) {
      const arr = this.presetForm.exercises;
      const target = idx + dir;
      if (target < 0 || target >= arr.length) return;
      [arr[idx], arr[target]] = [arr[target], arr[idx]];
    },
    async savePreset() {
      if (!this.presetForm.name.trim() || !this.presetForm.exercises.length) return;
      const record = { ...this.presetForm, id: this.presetForm.id || DB.genId('preset') };
      await DB.put('presets', record);
      await this._loadMasterData();
      this.showPresetModal = false;
    },
    async deletePreset(id) {
      if (!confirm('Delete this workout preset?')) return;
      await DB.delete('presets', id);
      await this._loadMasterData();
    },

    // ---------- Workout generator ----------
    openGenerator() {
      this.generatorForm = { muscleGroups: [], duration: 45 };
      this.generatedWorkout = null;
      this.generatorError = '';
      this.generatorStep = 'form';
      this.showGenerator = true;
    },
    toggleGeneratorMuscleGroup(mg) {
      const list = this.generatorForm.muscleGroups;
      const idx = list.indexOf(mg);
      if (idx === -1) list.push(mg); else list.splice(idx, 1);
    },
    generateWorkout() {
      const duration = Math.max(5, this.generatorForm.duration || 45);
      const groups = this.generatorForm.muscleGroups;
      const strengthGroups = groups.filter(g => g !== 'Cardio');
      const wantsCardio = groups.includes('Cardio');

      let cardioMinutes = 0;
      if (wantsCardio && strengthGroups.length) cardioMinutes = Math.min(20, Math.round(duration / 3));
      else if (wantsCardio) cardioMinutes = duration;
      let strengthMinutes = duration - cardioMinutes;

      const MIN_PER_EXERCISE = 7;
      const pools = strengthGroups.map(g => this._shuffle(this.exercises.filter(e => e.muscleGroup === g)));
      const picked = [];
      let round = 0;
      while (strengthMinutes >= MIN_PER_EXERCISE && pools.some(p => p.length > round)) {
        for (const pool of pools) {
          if (strengthMinutes < MIN_PER_EXERCISE) break;
          const ex = pool[round];
          if (!ex) continue;
          picked.push({ exerciseId: ex.id, targetSets: 3, targetReps: 10 });
          strengthMinutes -= MIN_PER_EXERCISE;
        }
        round++;
      }

      if (cardioMinutes > 0) {
        const cardioPool = this._shuffle(this.exercises.filter(e => e.muscleGroup === 'Cardio'));
        if (cardioPool.length) picked.push({ exerciseId: cardioPool[0].id, targetDuration: cardioMinutes });
      }

      if (!picked.length) {
        this.generatorError = 'No exercises available for the selected muscle groups — add some in Plans → Exercises.';
        return;
      }
      this.generatorError = '';
      this.generatedWorkout = { name: `Generated Workout — ${duration} min`, exercises: picked };
      this.generatorStep = 'preview';
    },
    regenerateWorkout() {
      this.generateWorkout();
    },
    removeGeneratedExercise(idx) {
      this.generatedWorkout.exercises.splice(idx, 1);
    },
    addExerciseToGeneratedWorkout() {
      if (!this.generatorAddExerciseId) return;
      this.generatedWorkout.exercises.push(
        this.isCardio(this.generatorAddExerciseId)
          ? { exerciseId: this.generatorAddExerciseId, targetDuration: 20 }
          : { exerciseId: this.generatorAddExerciseId, targetSets: 3, targetReps: 10 }
      );
      this.generatorAddExerciseId = '';
    },
    _shuffle(arr) {
      const a = [...arr];
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    },
    async startGeneratedWorkout() {
      await this.startSession(this.generatedWorkout);
      this.showGenerator = false;
      this.generatedWorkout = null;
      this.generatorStep = 'form';
    },
    saveGeneratedAsPreset() {
      this.openPresetModal({ id: null, name: this.generatedWorkout.name, exercises: this.generatedWorkout.exercises });
      this.showGenerator = false;
    },

    // ---------- Active workout session ----------
    async _loadSessionHints() {
      const doneSessions = (await DB.getAll('sessions'))
        .filter(s => s.status === 'done' && s.id !== this.activeSession.id)
        .sort((a, b) => b.finishedAt.localeCompare(a.finishedAt));
      const hints = {};
      for (const entry of this.activeSession.entries) {
        if (hints[entry.exerciseId]) continue;
        for (const s of doneSessions) {
          const match = s.entries.find(e => e.exerciseId === entry.exerciseId);
          if (match && match.sets.length) { hints[entry.exerciseId] = match.sets; break; }
        }
      }
      this.sessionHints = hints;
    },
    hintFor(exerciseId) {
      const sets = this.sessionHints[exerciseId];
      if (!sets || !sets.length) return null;
      return sets.map(s => this.setLabel(s)).join(', ');
    },
    async startSession(preset) {
      const session = {
        id: DB.genId('session'),
        presetId: preset.id,
        presetName: preset.name,
        date: todayISO(),
        startedAt: new Date().toISOString(),
        finishedAt: null,
        status: 'active',
        notes: '',
        entries: [],
      };
      for (const pe of preset.exercises) {
        const entry = { exerciseId: pe.exerciseId, sets: [] };
        if (pe.targetDuration != null) entry.targetDuration = pe.targetDuration;
        else { entry.targetSets = pe.targetSets; entry.targetReps = pe.targetReps; }
        session.entries.push(entry);
      }
      await DB.put('sessions', session);
      this.activeSession = session;
      this._startTimer();
      await this._loadSessionHints();
    },
    async addExerciseToActiveSession() {
      if (!this.addExercisePickerId) return;
      this.activeSession.entries.push(
        this.isCardio(this.addExercisePickerId)
          ? { exerciseId: this.addExercisePickerId, targetDuration: 20, sets: [] }
          : { exerciseId: this.addExercisePickerId, targetSets: 3, targetReps: 10, sets: [] }
      );
      this.addExercisePickerId = '';
      this.showAddExercisePicker = false;
      await this.saveActiveSession();
      await this._loadSessionHints();
    },
    async addSet(entryIdx) {
      const entry = this.activeSession.entries[entryIdx];
      const last = entry.sets[entry.sets.length - 1];
      if (entry.targetDuration != null) {
        entry.sets.push({ duration: last ? last.duration : entry.targetDuration });
      } else {
        entry.sets.push({
          reps: last ? last.reps : entry.targetReps,
          weight: last ? last.weight : 0,
        });
      }
      await this.saveActiveSession();
    },
    async removeSet(entryIdx, setIdx) {
      this.activeSession.entries[entryIdx].sets.splice(setIdx, 1);
      await this.saveActiveSession();
    },
    async saveActiveSession() {
      if (!this.activeSession) return;
      await DB.put('sessions', this.activeSession);
    },
    async finishSession() {
      this.activeSession.status = 'done';
      this.activeSession.finishedAt = new Date().toISOString();
      await DB.put('sessions', this.activeSession);
      this._stopTimer();
      this.activeSession = null;
      this.sessionHints = {};
    },
    async discardSession() {
      if (!confirm('Discard this workout? Nothing will be saved.')) return;
      await DB.delete('sessions', this.activeSession.id);
      this._stopTimer();
      this.activeSession = null;
      this.sessionHints = {};
    },
    _startTimer() {
      this._stopTimer();
      const tick = () => {
        this.elapsed = formatDuration(Date.now() - new Date(this.activeSession.startedAt).getTime());
      };
      tick();
      this._timer = setInterval(tick, 1000);
    },
    _stopTimer() {
      if (this._timer) clearInterval(this._timer);
      this._timer = null;
    },

    // ---------- Meals ----------
    openMealModal(meal) {
      this.mealForm = meal
        ? { ...meal }
        : { id: null, date: todayISO(), type: 'Breakfast', description: '', calories: null, protein: null };
      this.showMealModal = true;
    },
    async saveMeal() {
      if (!this.mealForm.description.trim()) return;
      const record = {
        ...this.mealForm,
        id: this.mealForm.id || DB.genId('meal'),
        createdAt: this.mealForm.createdAt || new Date().toISOString(),
      };
      await DB.put('meals', record);
      if (record.date === todayISO()) {
        this.todayMeals = (await DB.getAll('meals'))
          .filter(m => m.date === todayISO())
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      }
      this.showMealModal = false;
    },
    async deleteMeal(id) {
      if (!confirm('Delete this meal entry?')) return;
      await DB.delete('meals', id);
      this.todayMeals = this.todayMeals.filter(m => m.id !== id);
      this.historyMeals = this.historyMeals.filter(m => m.id !== id);
    },

    // ---------- History ----------
    async loadHistory() {
      this.historySessions = (await DB.getAll('sessions'))
        .filter(s => s.status === 'done')
        .sort((a, b) => b.finishedAt.localeCompare(a.finishedAt));
      this.historyMeals = (await DB.getAll('meals'))
        .sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
    },
    async deleteSession(id) {
      if (!confirm('Delete this workout from history?')) return;
      await DB.delete('sessions', id);
      this.historySessions = this.historySessions.filter(s => s.id !== id);
    },
    sessionSummary(session) {
      const totalSets = session.entries.reduce((sum, e) => sum + e.sets.length, 0);
      const parts = [`${session.entries.length} exercise${session.entries.length === 1 ? '' : 's'}`];
      if (totalSets) parts.push(`${totalSets} set${totalSets === 1 ? '' : 's'}`);
      const duration = this.sessionDurationLabel(session);
      if (duration) parts.push(duration);
      return parts.join(' · ');
    },
    sessionDurationLabel(session) {
      if (!session.finishedAt || !session.startedAt) return null;
      const mins = Math.round((new Date(session.finishedAt) - new Date(session.startedAt)) / 60000);
      return mins > 0 ? `${mins} min` : null;
    },
    progressExercises() {
      const ids = new Set();
      for (const s of this.historySessions) for (const e of s.entries) ids.add(e.exerciseId);
      return this.exercises.filter(ex => ids.has(ex.id));
    },
    progressRows() {
      if (!this.progressExerciseId) return [];
      return this.historySessions
        .filter(s => s.entries.some(e => e.exerciseId === this.progressExerciseId))
        .map(s => ({ date: s.date, entry: s.entries.find(e => e.exerciseId === this.progressExerciseId) }));
    },

    formatDate,
  };
}
