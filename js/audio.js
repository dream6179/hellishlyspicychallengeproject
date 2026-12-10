import { loadSettings, saveSettings } from './state.js?v=20261211d';

/**
 * 純 Web Audio API 綜藝風格 BGM 與互動音效合成器
 */
class SoundEngine {
    constructor() {
        this.ctx = null;
        this.bgmGain = null;
        this.sfxGain = null;
        this.settings = loadSettings();

        this.bgmTimer = null;
        this.isBgmPlaying = false;
        this.bgmStep = 0;
        this.isTense = false; // true 時由 110 BPM 加速至 135 BPM
        this.nextNoteTime = 0;
    }

    init() {
        try {
            if (!this.ctx) {
                const AudioCtx = window.AudioContext || window.webkitAudioContext;
                if (!AudioCtx) return false;
                this.ctx = new AudioCtx();

                this.bgmGain = this.ctx.createGain();
                this.sfxGain = this.ctx.createGain();
                this.bgmGain.connect(this.ctx.destination);
                this.sfxGain.connect(this.ctx.destination);
                this._applyVolumes();
            }
            if (this.ctx.state === 'suspended') {
                this.ctx.resume().catch(() => {});
            }
            return true;
        } catch (err) {
            console.warn('AudioContext 初始化失敗，將以靜音模式繼續:', err);
            return false;
        }
    }

    _applyVolumes() {
        if (!this.ctx || !this.bgmGain || !this.sfxGain) return;
        try {
            const now = this.ctx.currentTime;
            const bgmVal = this.settings.bgmMuted ? 0 : this.settings.bgmVolume * 0.28;
            const sfxVal = this.settings.sfxMuted ? 0 : this.settings.sfxVolume * 0.7;
            this.bgmGain.gain.setTargetAtTime(bgmVal, now, 0.02);
            this.sfxGain.gain.setTargetAtTime(sfxVal, now, 0.02);
        } catch {
            // 忽略特定行動瀏覽器音量設定異常
        }
    }

    getSettings() {
        return { ...this.settings };
    }

    updateSettings(partial) {
        this.settings = { ...this.settings, ...partial };
        saveSettings(this.settings);
        this._applyVolumes();
    }

    setTenseMode(tense) {
        this.isTense = Boolean(tense);
    }

    startBgm() {
        if (!this.init()) return;
        if (this.isBgmPlaying) return;
        this.isBgmPlaying = true;
        this.bgmStep = 0;
        this.nextNoteTime = this.ctx.currentTime + 0.05;
        this._scheduleBgmLoop();
    }

    stopBgm() {
        this.isBgmPlaying = false;
        if (this.bgmTimer) {
            clearTimeout(this.bgmTimer);
            this.bgmTimer = null;
        }
    }

    _scheduleBgmLoop() {
        if (!this.isBgmPlaying || !this.ctx) return;
        try {
            const lookaheadSec = 0.14;
            const bpm = this.isTense ? 135 : 110;
            const stepDuration = 60 / bpm / 2; // 八分音符節拍

            // 若裝置切回前景造成時間落後過多，直接重對齊避免一次補排程大量音符卡死
            if (this.nextNoteTime < this.ctx.currentTime - 0.5) {
                this.nextNoteTime = this.ctx.currentTime + 0.05;
            }

            while (this.nextNoteTime < this.ctx.currentTime + lookaheadSec) {
                this._playBgmStep(this.bgmStep, this.nextNoteTime, stepDuration);
                this.nextNoteTime += stepDuration;
                this.bgmStep = (this.bgmStep + 1) % 16;
            }

            this.bgmTimer = setTimeout(() => this._scheduleBgmLoop(), 50);
        } catch {
            this.stopBgm();
        }
    }

    _playBgmStep(step, time, stepDuration) {
        if (!this.ctx || !this.bgmGain) return;

        // 輕快俏皮的 C 大調綜藝節目循環旋律 (MIDI 轉頻率)
        const normalMelody = [
            72, 0, 76, 79, 84, 0, 79, 76,
            74, 0, 77, 81, 79, 0, 76, 74,
        ];
        // 禁水令張力模式：帶入小調緊張感與高八度切分音
        const tenseMelody = [
            72, 75, 79, 0, 84, 79, 78, 75,
            72, 75, 79, 82, 84, 0, 83, 79,
        ];
        const bassLine = [
            48, 0, 55, 0, 48, 0, 55, 0,
            45, 0, 52, 0, 43, 0, 55, 0,
        ];

        const melody = this.isTense ? tenseMelody : normalMelody;
        const leadMidi = melody[step];
        const bassMidi = bassLine[step];

        if (leadMidi > 0) {
            this._playTone({
                freq: this._midiToFreq(leadMidi),
                type: this.isTense ? 'square' : 'triangle',
                startTime: time,
                duration: stepDuration * 0.78,
                gainPeak: this.isTense ? 0.14 : 0.22,
                dest: this.bgmGain,
            });
        }

        if (bassMidi > 0) {
            this._playTone({
                freq: this._midiToFreq(bassMidi),
                type: 'sine',
                startTime: time,
                duration: stepDuration * 0.9,
                gainPeak: 0.24,
                dest: this.bgmGain,
            });
        }

        // 輕微打擊節奏 (Hi-hat 感)
        if (step % 2 === 1) {
            this._playNoiseBurst({
                startTime: time,
                duration: 0.03,
                gainPeak: this.isTense ? 0.09 : 0.045,
                filterFreq: 6500,
                dest: this.bgmGain,
            });
        }
    }

    _midiToFreq(midi) {
        return 440 * Math.pow(2, (midi - 69) / 12);
    }

    _playTone({ freq, endFreq = null, type = 'sine', startTime, duration, gainPeak = 0.3, dest }) {
        if (!this.ctx || !dest) return;
        try {
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = type;
            osc.frequency.setValueAtTime(freq, startTime);
            if (endFreq !== null) {
                osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);
            }

            gain.gain.setValueAtTime(0.0001, startTime);
            gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.012);
            gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

            osc.connect(gain);
            gain.connect(dest);
            osc.start(startTime);
            osc.stop(startTime + duration + 0.02);
        } catch {
            // 忽略特定行動瀏覽器音訊節點異常
        }
    }

    _playNoiseBurst({ startTime, duration, gainPeak = 0.2, filterFreq = 2000, dest }) {
        if (!this.ctx || !dest) return;
        try {
            const sampleCount = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
            const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
            const data = buffer.getChannelData(0);
            for (let i = 0; i < sampleCount; i++) {
                data[i] = Math.random() * 2 - 1;
            }

            const src = this.ctx.createBufferSource();
            src.buffer = buffer;

            const filter = this.ctx.createBiquadFilter();
            filter.type = 'highpass';
            filter.frequency.setValueAtTime(filterFreq, startTime);

            const gain = this.ctx.createGain();
            gain.gain.setValueAtTime(gainPeak, startTime);
            gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

            src.connect(filter);
            filter.connect(gain);
            gain.connect(dest);
            src.start(startTime);
            src.stop(startTime + duration + 0.02);
        } catch {
            // 忽略特定行動瀏覽器噪音節點異常
        }
    }

    // ================= 互動音效 (SFX) =================

    playClick() {
        if (!this.init()) return;
        const t = this.ctx.currentTime;
        this._playTone({
            freq: 620,
            endFreq: 880,
            type: 'triangle',
            startTime: t,
            duration: 0.06,
            gainPeak: 0.2,
            dest: this.sfxGain,
        });
    }

    /** 咬下料理的酥脆聲 */
    playCrunchTasty() {
        if (!this.init()) return;
        const t = this.ctx.currentTime;
        this._playNoiseBurst({ startTime: t, duration: 0.06, gainPeak: 0.35, filterFreq: 1800, dest: this.sfxGain });
        this._playNoiseBurst({ startTime: t + 0.07, duration: 0.08, gainPeak: 0.3, filterFreq: 2200, dest: this.sfxGain });
        // 緊接愉悅得分雙音
        this._playTone({ freq: 587, type: 'triangle', startTime: t + 0.14, duration: 0.09, gainPeak: 0.25, dest: this.sfxGain });
        this._playTone({ freq: 880, type: 'triangle', startTime: t + 0.21, duration: 0.16, gainPeak: 0.28, dest: this.sfxGain });
    }

    /** 吃到超辣的噴火警報聲 */
    playSpicyAlarm() {
        if (!this.init()) return;
        const t = this.ctx.currentTime;
        // 噴火氣流噪音
        this._playNoiseBurst({ startTime: t, duration: 0.28, gainPeak: 0.38, filterFreq: 700, dest: this.sfxGain });
        // 雙段警報
        for (let i = 0; i < 2; i++) {
            const offset = i * 0.16;
            this._playTone({
                freq: 820,
                endFreq: 420,
                type: 'sawtooth',
                startTime: t + offset,
                duration: 0.14,
                gainPeak: 0.26,
                dest: this.sfxGain,
            });
        }
    }

    /** 喝鮮奶的咕嚕聲 */
    playMilkGulp() {
        if (!this.init()) return;
        const t = this.ctx.currentTime;
        const notes = [330, 440, 390, 560];
        notes.forEach((f, idx) => {
            this._playTone({
                freq: f,
                endFreq: f * 1.35,
                type: 'sine',
                startTime: t + idx * 0.075,
                duration: 0.07,
                gainPeak: 0.3,
                dest: this.sfxGain,
            });
        });
    }

    /** 吃挫冰的凍結叮聲 */
    playFreezeDing() {
        if (!this.init()) return;
        const t = this.ctx.currentTime;
        [1318.5, 1760, 2093].forEach((f, idx) => {
            this._playTone({
                freq: f,
                type: 'sine',
                startTime: t + idx * 0.055,
                duration: 0.32,
                gainPeak: 0.22,
                dest: this.sfxGain,
            });
        });
    }

    /** 轉盤轉動與洗牌音效 */
    playWheelSpin() {
        if (!this.init()) return;
        const t = this.ctx.currentTime;
        for (let i = 0; i < 8; i++) {
            const delay = i * 0.065 + (i * i) * 0.005;
            this._playTone({
                freq: 460 + (i % 2) * 140,
                type: 'triangle',
                startTime: t + delay,
                duration: 0.04,
                gainPeak: 0.18,
                dest: this.sfxGain,
            });
        }
    }

    /** 得分跳動音效 */
    playScoreTick() {
        if (!this.init()) return;
        const t = this.ctx.currentTime;
        this._playTone({
            freq: 987.77,
            endFreq: 1318.51,
            type: 'sine',
            startTime: t,
            duration: 0.08,
            gainPeak: 0.18,
            dest: this.sfxGain,
        });
    }

    /** 使用一般道具音效 */
    playItemUse() {
        if (!this.init()) return;
        const t = this.ctx.currentTime;
        this._playTone({ freq: 523.25, type: 'triangle', startTime: t, duration: 0.08, gainPeak: 0.22, dest: this.sfxGain });
        this._playTone({ freq: 783.99, type: 'triangle', startTime: t + 0.06, duration: 0.12, gainPeak: 0.25, dest: this.sfxGain });
    }

    /** 禁水令警示聲 */
    playWarningBan() {
        if (!this.init()) return;
        const t = this.ctx.currentTime;
        [311.13, 277.18, 246.94].forEach((f, idx) => {
            this._playTone({
                freq: f,
                type: 'sawtooth',
                startTime: t + idx * 0.12,
                duration: 0.11,
                gainPeak: 0.2,
                dest: this.sfxGain,
            });
        });
    }

    /** 勝利 / 節目結算音效 */
    playFanfare(isWin) {
        if (!this.init()) return;
        const t = this.ctx.currentTime;
        const notes = isWin ? [523.25, 659.25, 783.99, 1046.5] : [392, 349.23, 311.13, 261.63];
        notes.forEach((f, idx) => {
            this._playTone({
                freq: f,
                type: isWin ? 'triangle' : 'sawtooth',
                startTime: t + idx * 0.13,
                duration: idx === notes.length - 1 ? 0.45 : 0.12,
                gainPeak: 0.26,
                dest: this.sfxGain,
            });
        });
    }
}

export const soundEngine = new SoundEngine();
