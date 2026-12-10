export const GAME_URL = 'https://hellishlyspicychallengeproject.x778888778.com';

export const STORAGE_KEYS = {
    SAVE: 'spicy_challenge_save_v1',
    HIGH_SCORE: 'spicy_challenge_highscore_v1',
    SETTINGS: 'spicy_challenge_settings_v1',
};

export const MAX_ITEMS = 6;
export const MAX_PLATES_PER_ROUND = 3;
export const KO_HP_BONUS_PER_POINT = 1000;

export const ROUND_CONFIGS = {
    1: {
        round: 1,
        dishName: '脆皮章魚燒',
        dishEmoji: '🐙',
        spicyEmoji: '🔥',
        tastyEmoji: '🧀',
        maxHp: 3,
        itemsPerPlate: 0,
        minTotal: 3,
        maxTotal: 4,
        minSpicy: 1,
        maxSpicy: 2,
    },
    2: {
        round: 2,
        dishName: '超辣壽司',
        dishEmoji: '🍣',
        spicyEmoji: '🔥',
        tastyEmoji: '🍣',
        maxHp: 5,
        itemsPerPlate: 2,
        minTotal: 5,
        maxTotal: 6,
        minSpicy: 2,
        maxSpicy: 3,
    },
    3: {
        round: 3,
        dishName: '魔鬼辣漢堡',
        dishEmoji: '🍔',
        spicyEmoji: '🌶️',
        tastyEmoji: '🍔',
        maxHp: 6,
        itemsPerPlate: 3,
        minTotal: 6,
        maxTotal: 8,
        minSpicy: 3,
        maxSpicy: 4,
    },
};

export const ITEM_DEFS = {
    spoon: {
        id: 'spoon',
        name: '偷聞小湯匙',
        emoji: '🥄',
        shortDesc: '偷看目前第 1 顆料理',
        desc: '偷看當前第 1 顆料理是美味還是超辣（僅自己可見）。',
    },
    cameraman: {
        id: 'cameraman',
        name: '餵攝影師吃',
        emoji: '🎥',
        shortDesc: '移除第 1 顆並 +200 觀看數',
        desc: '將當前第 1 顆塞給攝影師吃並公開結果，觀看數 +200，不中斷連擊且保留行動權。',
    },
    shaved_ice: {
        id: 'shaved_ice',
        name: '巨無霸挫冰',
        emoji: '🍧',
        shortDesc: '凍結對手下個回合',
        desc: '讓對手觸發 Brain Freeze，跳過對手下一個回合（若對手已凍結則不可重複使用）。',
    },
    chili_oil: {
        id: 'chili_oil',
        name: '隱藏版辣油',
        emoji: '🌶️',
        shortDesc: '本顆超辣傷害加倍 (2點)',
        desc: '將當前料理的辣度倍率設為 2 倍（若為超辣則扣 2 滴血；單顆不可重複疊加）。',
    },
    sponsor_milk: {
        id: 'sponsor_milk',
        name: '贊助商鮮奶',
        emoji: '🥛',
        shortDesc: '回復 1 點耐辣值',
        desc: '喝牛奶解辣，回復 1 點耐辣值（滿血或 Round 3 觸發禁水令時禁用）。',
    },
    magic_powder: {
        id: 'magic_powder',
        name: '整人調料粉',
        emoji: '🧂',
        shortDesc: '反轉第 1 顆美味/超辣屬性',
        desc: '暗中反轉當前第 1 顆料理屬性（美味 ↔ 超辣，不公開結果）。',
    },
    director_cue: {
        id: 'director_cue',
        name: '導播暗號卡',
        emoji: '📱',
        shortDesc: '窺探盤面第 X 顆屬性',
        desc: '隨機揭露剩餘盤面中「第 X 顆」料理是美味或超辣（若剩餘 > 1 顆則避開第 1 顆）。',
    },
    chopsticks: {
        id: 'chopsticks',
        name: '搶鏡頭神筷',
        emoji: '🥢',
        shortDesc: '偷取對手道具並立即使用',
        desc: '從對手桌上偷取一件自己當前可合法發動的道具並立即使用（不可偷取搶鏡頭神筷）。',
    },
    shuffle_plate: {
        id: 'shuffle_plate',
        name: '轉盤重洗',
        emoji: '🎰',
        shortDesc: '重新隨機洗牌剩餘料理',
        desc: '轉動中央餐盤，將剩餘所有料理重新隨機洗牌（雙方已知暗號將重置）。',
    },
};

export const ITEM_POOL = Object.keys(ITEM_DEFS);

/**
 * 道具發放權重（傾斜偷看情報類，壓低轉盤重洗比例以維持策略博弈）
 */
export const ITEM_WEIGHTS = {
    spoon: 28,         // 偷聞小湯匙（高機率情報卡）
    director_cue: 24,  // 導播暗號卡（高機率情報卡）
    cameraman: 14,     // 餵攝影師吃
    chili_oil: 12,     // 隱藏版辣油
    shaved_ice: 10,    // 巨無霸挫冰
    sponsor_milk: 10,  // 贊助商鮮奶
    magic_powder: 10,  // 整人調料粉
    chopsticks: 8,     // 搶鏡頭神筷
    shuffle_plate: 4,  // 轉盤重洗（低機率減少洗牌洗掉情報）
};

export const COMBO_MULTIPLIERS = [1.0, 1.5, 2.0, 2.5];

export function getComboMultiplier(combo) {
    const idx = Math.min(Math.max(0, combo), COMBO_MULTIPLIERS.length - 1);
    return COMBO_MULTIPLIERS[idx];
}
