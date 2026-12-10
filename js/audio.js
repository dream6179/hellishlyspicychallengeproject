import { loadSettings, saveSettings } from './state.js?v=20261211e';

const EXTERNAL_BGM_URL = 'assets/bgm.mp3';
const EXTERNAL_TENSE_BGM_URL = 'assets/bgm-tense.mp3';

/**
 * 雙軌音樂音效引擎：
 * 1. 若專案內放有 assets/bgm.mp3（可選 assets/bgm-tense.mp3），自動優先播放外部長版音樂
 * 2. 若未放入外部音檔，自動退回內建 64 拍（A-B-A-C 四樂句＋和弦伴奏）Web Audio API 合成 BGM
 * 3. 所有互動音效皆由 Web Audio API 即時合成，零外部依賴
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
        this.isTense = false; // true 時由 110 BPM 加速至 135 BPM（或外部音檔加速 1.16x）
        this.nextNoteTime = 0;

        // 外部長版音樂支援
        this.externalBgm = null;
        this.externalTenseBgm = null;
        this.externalMode = 'unknown'; // 'unknown' | 'ready' | 'unavailable'
        this.hasExternalTense = false;
        this._probeExternalAudio();
    }

    _probeExternalAudio() {
        if (typeof window === 'undefined' || typeof fetch !== 'function') {
            this.externalMode = 'unavailable';
            return;
        }
        fetch(EXTERNAL_BGM_URL, { method: 'HEAD' })
            .then((res) => {
                if (!res.ok) {
                    this.externalMode = 'unavailable';
                    return;
                }
                const audio = new Audio(EXTERNAL_BGM_URL);
                audio.loop = true;
                audio.preload = 'auto';
                this.externalBgm = audio;
                this.externalMode = 'ready';
                this._applyVolumes();

                if (this.isBgmPlaying) {
                    this._stopSynthLoopOnly();
                    this._playExternalTrack();
                }

                // 順便探測可選的緊張版長音樂
                return fetch(EXTERNAL_TENSE_BGM_URL, { method: 'HEAD' }).then((tRes) => {
                    if (tRes.ok) {
                        const tenseAudio = new Audio(EXTERNAL_TENSE_BGM_URL);
                        tenseAudio.loop = true;
                        tenseAudio.preload = 'auto';
                        this.externalTenseBgm = tenseAudio;
                        this.hasExternalTense = true;
                        this._applyVolumes();
                    }
                });
            })
            .catch(() => {
                this.externalMode = 'unavailable';
            });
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
        const bgmLinear = this.settings.bgmMuted ? 0 : this.settings.bgmVolume;
        const sfxLinear = this.settings.sfxMuted ? 0 : this.settings.sfxVolume;

        if (this.externalBgm) {
            this.externalBgm.volume = Math.min(1, Math.max(0, bgmLinear * 0.65));
        }
        if (this.externalTenseBgm) {
            this.externalTenseBgm.volume = Math.min(1, Math.max(0, bgmLinear * 0.65));
        }

        if (!this.ctx || !this.bgmGain || !this.sfxGain) return;
        try {
            const now = this.ctx.currentTime;
            this.bgmGain.gain.setTargetAtTime(bgmLinear * 0.28, now, 0.02);
            this.sfxGain.gain.setTargetAtTime(sfxLinear * 0.7, now, 0.02);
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
        const nextTense = Boolean(tense);
        if (this.isTense === nextTense) return;
        this.isTense = nextTense;

        if (this.externalMode === 'ready' && this.isBgmPlaying) {
            this._playExternalTrack();
        }
    }

    _playExternalTrack() {
        if (this.externalMode !== 'ready' || !this.externalBgm) return;
        try {
            if (this.isTense && this.hasExternalTense && this.externalTenseBgm) {
                this.externalBgm.pause();
                this.externalTenseBgm.playbackRate = 1.0;
                this.externalTenseBgm.play().catch(() => {});
            } else {
                if (this.externalTenseBgm) this.externalTenseBgm.pause();
                this.externalBgm.playbackRate = this.isTense ? 1.16 : 1.0;
                this.externalBgm.play().catch(() => {});
            }
        } catch {
            // 外部音軌播放失敗時自動回退內建合成器
            this.externalMode = 'unavailable';
            this._startSynthLoop();
        }
    }

    _stopSynthLoopOnly() {
        if (this.bgmTimer) {
            clearTimeout(this.bgmTimer);
            this.bgmTimer = null;
        }
    }

    _startSynthLoop() {
        if (!this.init()) return;
        this._stopSynthLoopOnly();
        this.bgmStep = 0;
        this.nextNoteTime = this.ctx.currentTime + 0.05;
        this._scheduleBgmLoop();
    }

    startBgm() {
        this.init();
        if (this.isBgmPlaying) return;
        this.isBgmPlaying = true;

        if (this.externalMode === 'ready') {
            this._playExternalTrack();
        } else {
            this._startSynthLoop();
        }
    }

    stopBgm() {
        this.isBgmPlaying = false;
        this._stopSynthLoopOnly();
        try {
            this.externalBgm?.pause();
            this.externalTenseBgm?.pause();
        } catch {
            // ignore
        }
    }

    _scheduleBgmLoop() {
        if (!this.isBgmPlaying || !this.ctx || this.externalMode === 'ready') return;
        try {
            const lookaheadSec = 0.14;
            const bpm = this.isTense ? 135 : 112;
            const stepDuration = 60 / bpm / 2; // 八分音符節拍

            // 若裝置切回前景造成時間落後過多，直接重對齊避免一次補排程大量音符卡死
            if (this.nextNoteTime < this.ctx.currentTime - 0.5) {
                this.nextNoteTime = this.ctx.currentTime + 0.05;
            }

            while (this.nextNoteTime < this.ctx.currentTime + lookaheadSec) {
                this._playBgmStep(this.bgmStep, this.nextNoteTime, stepDuration);
                this.nextNoteTime += stepDuration;
                this.bgmStep = (this.bgmStep + 1) % 64;
            }

            this.bgmTimer = setTimeout(() => this._scheduleBgmLoop(), 50);
        } catch {
            this.stopBgm();
        }
    }

    _playBgmStep(step, time, stepDuration) {
        if (!this.ctx || !this.bgmGain) return;

        // 64 拍四樂句 (A-B-A-C) 明亮輕快綜藝主旋律
        const normalMelody = [
            // A 句：輕快開場 (C - G)
            72, 0, 76, 79, 84, 0, 79, 76,
            74, 0, 79, 83, 81, 79, 76, 0,
            // B 句：活潑跳躍 (Am - Em - F - G)
            81, 0, 84, 81, 79, 0, 76, 79,
            77, 79, 81, 0, 79, 0, 74, 0,
            // A' 句：主題回歸變奏 (C - E7/G# - Am)
            72, 74, 76, 79, 84, 0, 86, 84,
            83, 0, 79, 76, 81, 0, 76, 0,
            // C 句：歡樂收尾轉折 (F - C - Dm7 - G7)
            77, 0, 81, 84, 79, 0, 76, 72,
            74, 77, 79, 83, 84, 0, 0, 0,
        ];

        // 禁水令張力模式 64 拍（C 小調＋切分高張力節奏）
        const tenseMelody = [
            72, 75, 79, 0, 84, 79, 78, 75,
            74, 77, 79, 82, 83, 0, 79, 0,
            72, 75, 79, 84, 87, 0, 84, 82,
            80, 79, 77, 75, 74, 0, 79, 74,
            72, 0, 75, 79, 84, 82, 80, 79,
            77, 79, 80, 84, 83, 0, 79, 75,
            72, 75, 79, 82, 84, 86, 87, 0,
            86, 84, 83, 79, 84, 0, 79, 0,
        ];

        // 貝斯低音進行（每 8 拍換和弦，對應 8 個和弦）
        const chordRoots = [48, 43, 45, 41, 48, 45, 41, 43];
        const chordIdx = Math.floor(step / 8);
        const root = chordRoots[chordIdx];
        const beatInBar = step % 8;

        const melody = this.isTense ? tenseMelody : normalMelody;
        const leadMidi = melody[step];

        if (leadMidi > 0) {
            this._playTone({
                freq: this._midiToFreq(leadMidi),
                type: this.isTense ? 'square' : 'triangle',
                startTime: time,
                duration: stepDuration * 0.78,
                gainPeak: this.isTense ? 0.13 : 0.21,
                dest: this.bgmGain,
            });
        }

        // 律動貝斯（第 0、3、4、6 拍跳動）
        if (beatInBar === 0 || beatInBar === 4) {
            this._playTone({
                freq: this._midiToFreq(root),
                type: 'sine',
                startTime: time,
                duration: stepDuration * 0.9,
                gainPeak: 0.24,
                dest: this.bgmGain,
            });
        } else if (beatInBar === 3 || beatInBar === 6) {
            this._playTone({
                freq: this._midiToFreq(root + 7),
                type: 'sine',
                startTime: time,
                duration: stepDuration * 0.65,
                gainPeak: 0.16,
                dest: this.bgmGain,
            });
        }

        // 輕柔和弦墊音（每小節第 2、6 拍反拍點綴）
        if (beatInBar === 2 || beatInBar === 6) {
            const third = this.isTense ? 15 : 16;
            this._playTone({
                freq: this._midiToFreq(root + third),
                type: 'sine',
                startTime: time,
                duration: stepDuration * 0.55,
                gainPeak: 0.08,
                dest: this.bgmGain,
            });
        }

        // 輕快打擊節奏 (底鼓 + 反拍 Hi-hat)
        if (beatInBar === 0 || beatInBar === 4) {
            this._playTone({
                freq: 135,
                endFreq: 48,
                type: 'sine',
                startTime: time,
                duration: 0.075,
                gainPeak: 0.16,
                dest: this.bgmGain,
            });
        }
        if (step % 2 === 1) {
            this._playNoiseBurst({
                startTime: time,
                duration: 0.028,
                gainPeak: this.isTense ? 0.085 : 0.04,
                filterFreq: 6800,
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
        this._playTone({ freq: 587, type: 'triangle', startTime: t + 0.14, duration: 0.09, gainPeak: 0.25, dest: this.sfxGain });
        this._playTone({ freq: 880, type: 'triangle', startTime: t + 0.21, duration: 0.16, gainPeak: 0.28, dest: this.sfxGain });
    }

    /** 吃到超辣的噴火警報聲 */
    playSpicyAlarm() {
        if (!this.init()) return;
        const t = this.ctx.currentTime;
        this._playNoiseBurst({ startTime: t, duration: 0.28, gainPeak: 0.38, filterFreq: 700, dest: this.sfxGain });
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
