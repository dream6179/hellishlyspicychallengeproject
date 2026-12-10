import {
    MAX_ITEMS,
    ROUND_CONFIGS,
    ITEM_POOL,
    ITEM_WEIGHTS,
    STORAGE_KEYS,
} from './constants.js?v=20261211g';

/**
 * 產生 [min, max] 之間的隨機整數
 */
export function randInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Fisher-Yates 洗牌演算法（回傳新陣列）
 */
export function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

/**
 * 建立單方玩家初始結構
 */
function createParticipant(id, name, maxHp) {
    return {
        id,
        name,
        hp: maxHp,
        maxHp,
        views: 0,
        combo: 0,
        maxCombo: 0,
        koBonusViews: 0,
        koCount: 0,
        tastyEaten: 0,
        spicyFedCount: 0,
        itemsUsed: 0,
        items: [],
        isFrozen: false,
        noWaterBan: false,
        hints: {}, // { [index]: 'spicy' | 'tasty' }
    };
}

/**
 * 產生指定 Round 的一盤料理佇列
 */
export function generatePlateQueue(round) {
    const cfg = ROUND_CONFIGS[round];
    const total = randInt(cfg.minTotal, cfg.maxTotal);
    const spicyCount = Math.min(randInt(cfg.minSpicy, cfg.maxSpicy), total - 1);
    const tastyCount = total - spicyCount;

    const queue = [];
    for (let i = 0; i < spicyCount; i++) queue.push('spicy');
    for (let i = 0; i < tastyCount; i++) queue.push('tasty');

    return {
        queue: shuffleArray(queue),
        spicyCount,
        tastyCount,
    };
}

/**
 * 依 ITEM_WEIGHTS 加權隨機抽取一件道具
 */
export function pickWeightedItem() {
    const totalWeight = ITEM_POOL.reduce((sum, id) => sum + (ITEM_WEIGHTS[id] ?? 1), 0);
    let roll = Math.random() * totalWeight;
    for (const id of ITEM_POOL) {
        roll -= ITEM_WEIGHTS[id] ?? 1;
        if (roll < 0) return id;
    }
    return ITEM_POOL[ITEM_POOL.length - 1];
}

/**
 * 為指定角色補發加權隨機道具（補滿上限 MAX_ITEMS 為止）
 */
export function grantRandomItems(participant, count) {
    const added = [];
    for (let i = 0; i < count; i++) {
        if (participant.items.length >= MAX_ITEMS) break;
        const itemId = pickWeightedItem();
        participant.items.push(itemId);
        added.push(itemId);
    }
    return added;
}

/**
 * 建立全新遊戲狀態
 */
export function createInitialGameState() {
    const cfg = ROUND_CONFIGS[1];
    return {
        version: 1,
        round: 1,
        plateCount: 1,
        turn: 'player', // 'player' | 'ai'
        phase: 'playing', // 'playing' | 'ended'
        isAnimating: false,
        spicyMultiplier: 1,
        queue: [],
        initialSpicyCount: 0,
        initialTastyCount: 0,
        player: createParticipant('player', '你 (主頻道)', cfg.maxHp),
        ai: createParticipant('ai', '辣王挑戰者 (對手)', cfg.maxHp),
        winner: null,
        winReason: '',
    };
}

/**
 * 檢查某角色當前是否可合法使用指定道具
 */
export function canUseItem(state, actorKey, itemId) {
    const actor = state[actorKey];
    const opponentKey = actorKey === 'player' ? 'ai' : 'player';
    const opponent = state[opponentKey];

    if (!state.queue || state.queue.length === 0) return false;

    switch (itemId) {
        case 'sponsor_milk':
            if (actor.hp >= actor.maxHp) return false;
            if (state.round === 3 && actor.noWaterBan) return false;
            return true;

        case 'chili_oil':
            return state.spicyMultiplier < 2;

        case 'shaved_ice':
            return !opponent.isFrozen;

        case 'chopsticks':
            return getStealableIndices(state, actorKey).length > 0;

        case 'spoon':
        case 'cameraman':
        case 'magic_powder':
        case 'director_cue':
        case 'shuffle_plate':
            return true;

        default:
            return false;
    }
}

/**
 * 取得使用搶鏡頭神筷時，對手桌上可偷取並立即合法發動的道具索引列表
 */
export function getStealableIndices(state, actorKey) {
    const opponentKey = actorKey === 'player' ? 'ai' : 'player';
    const opponent = state[opponentKey];
    const indices = [];

    opponent.items.forEach((itemId, idx) => {
        if (itemId === 'chopsticks') return;
        if (canUseItemWithoutChopsticksRecursion(state, actorKey, itemId)) {
            indices.push(idx);
        }
    });

    return indices;
}

function canUseItemWithoutChopsticksRecursion(state, actorKey, itemId) {
    if (itemId === 'chopsticks') return false;
    return canUseItem(state, actorKey, itemId);
}

/**
 * 當 queue[0] 被移除（吃掉或餵攝影師）時，同步位移雙方的情報索引
 */
export function shiftHintsOnPop(state) {
    for (const key of ['player', 'ai']) {
        const oldHints = state[key].hints || {};
        const nextHints = {};
        for (const [idxStr, val] of Object.entries(oldHints)) {
            const nextIdx = Number(idxStr) - 1;
            if (nextIdx >= 0) {
                nextHints[nextIdx] = val;
            }
        }
        state[key].hints = nextHints;
    }
}

/**
 * 當使用整人調料粉反轉 queue[0] 時，同步更新雙方情報
 */
export function updateHintsOnInvertFirst(state, actorKey) {
    const otherKey = actorKey === 'player' ? 'ai' : 'player';
    const actorHints = state[actorKey].hints || {};
    if (actorHints[0] !== undefined) {
        actorHints[0] = actorHints[0] === 'spicy' ? 'tasty' : 'spicy';
    }
    const otherHints = state[otherKey].hints || {};
    if (otherHints[0] !== undefined) {
        delete otherHints[0];
    }
}

/**
 * 轉盤重洗或換盤時，無條件清空雙方的情報記憶
 */
export function clearAllHints(state) {
    state.player.hints = {};
    state.ai.hints = {};
}

/**
 * 檢查 Round 3 禁水令觸發條件：
 * 只要任一方耐辣值 <= 2，即觸發「全場禁水令」，雙方同時永久鎖定鮮奶
 * 回傳本次新觸發禁水令的角色陣列（首次觸發回傳 ['player', 'ai']）
 */
export function checkNoWaterBan(state) {
    if (state.round !== 3) return [];
    const triggered = state.player.hp <= 2 || state.ai.hp <= 2;
    if (!triggered) return [];

    const newlyBanned = [];
    for (const key of ['player', 'ai']) {
        if (!state[key].noWaterBan) {
            state[key].noWaterBan = true;
            newlyBanned.push(key);
        }
    }
    return newlyBanned;
}

/**
 * 自動存檔（僅在允許存檔時機由外部呼叫）
 */
export function saveGameState(state) {
    try {
        if (!state || state.phase !== 'playing' || state.isAnimating) return;
        const snapshot = {
            ...state,
            isAnimating: false,
            savedAt: Date.now(),
        };
        localStorage.setItem(STORAGE_KEYS.SAVE, JSON.stringify(snapshot));
    } catch (err) {
        console.warn('自動存檔失敗:', err);
    }
}

export function loadSavedGameState() {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.SAVE);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || parsed.phase !== 'playing' || !parsed.player || !parsed.ai) {
            return null;
        }
        parsed.isAnimating = false;
        // 相容舊存檔補齊統計欄位
        for (const key of ['player', 'ai']) {
            const p = parsed[key];
            p.maxCombo = p.maxCombo ?? p.combo ?? 0;
            p.koBonusViews = p.koBonusViews ?? 0;
            p.koCount = p.koCount ?? 0;
            p.tastyEaten = p.tastyEaten ?? 0;
            p.spicyFedCount = p.spicyFedCount ?? 0;
            p.itemsUsed = p.itemsUsed ?? 0;
        }
        return parsed;
    } catch {
        return null;
    }
}

export function clearSavedGameState() {
    try {
        localStorage.removeItem(STORAGE_KEYS.SAVE);
    } catch {
        // ignore
    }
}

export function getHighScore() {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.HIGH_SCORE);
        const val = Number(raw);
        return Number.isFinite(val) && val > 0 ? val : 0;
    } catch {
        return 0;
    }
}

export function updateHighScoreIfNeeded(views) {
    const current = getHighScore();
    if (views > current) {
        try {
            localStorage.setItem(STORAGE_KEYS.HIGH_SCORE, String(views));
        } catch {
            // ignore
        }
        return true;
    }
    return false;
}

export function loadSettings() {
    const defaults = {
        bgmVolume: 0.55,
        sfxVolume: 0.75,
        bgmMuted: false,
        sfxMuted: false,
    };
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
        if (!raw) return defaults;
        return { ...defaults, ...JSON.parse(raw) };
    } catch {
        return defaults;
    }
}

export function saveSettings(settings) {
    try {
        localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
    } catch {
        // ignore
    }
}
