import { canUseItem, getStealableIndices } from './state.js?v=20261211l';

/**
 * 計算 AI 對當前第 1 顆料理 (queue[0]) 為超辣的精確機率 P(spicy)
 * 會扣除 ai.hints 中已知的索引數量以取得更準確的條件機率
 */
export function calculateAiSpicyProbability(state) {
    const queue = state.queue;
    if (!queue || queue.length === 0) return 0;

    const hints = state.ai.hints || {};
    if (hints[0] !== undefined) {
        return hints[0] === 'spicy' ? 1 : 0;
    }

    let totalSpicy = 0;
    for (const item of queue) {
        if (item === 'spicy') totalSpicy++;
    }

    let knownSpicy = 0;
    let knownCount = 0;
    for (const [idxStr, val] of Object.entries(hints)) {
        const idx = Number(idxStr);
        if (idx >= 0 && idx < queue.length) {
            knownCount++;
            if (val === 'spicy') knownSpicy++;
        }
    }

    const unknownTotal = queue.length - knownCount;
    if (unknownTotal <= 0) return totalSpicy / queue.length;

    const unknownSpicy = Math.max(0, totalSpicy - knownSpicy);
    return Math.min(1, Math.max(0, unknownSpicy / unknownTotal));
}

/**
 * 決定 AI 下一步要採取的單一行動
 * @returns {{ type: 'item', itemIndex: number, itemId: string, stealIndex?: number } | { type: 'eatSelf' } | { type: 'feedOpponent' }}
 */
export function decideAiAction(state) {
    const ai = state.ai;
    const player = state.player;
    const pSpicy = calculateAiSpicyProbability(state);
    const knownFirst = ai.hints?.[0]; // 'spicy' | 'tasty' | undefined

    const findItemIndex = (id) =>
        ai.items.findIndex((itemId) => itemId === id && canUseItem(state, 'ai', itemId));

    // 1. 殘血救急：若血量偏低且可使用贊助商鮮奶，優先喝奶保命
    if (ai.hp <= 2 || (ai.hp < ai.maxHp && pSpicy >= 0.5 && state.round >= 2)) {
        const milkIdx = findItemIndex('sponsor_milk');
        if (milkIdx !== -1) {
            return { type: 'item', itemIndex: milkIdx, itemId: 'sponsor_milk' };
        }
    }

    // 2. 確定為美味 (knownFirst === 'tasty' 或推算機率 === 0)
    if (knownFirst === 'tasty' || pSpicy === 0) {
        // 若對手血量危險且自己還沒凍結他、身上又有挫冰，先凍結對手再自己安心連吃也不錯，但優先照規格衝連擊
        return { type: 'eatSelf' };
    }

    // 3. 確定為超辣 (knownFirst === 'spicy' 或推算機率 === 1)
    if (knownFirst === 'spicy' || pSpicy === 1) {
        // 有高連擊且有「餵攝影師吃」-> 優先餵攝影師保連擊
        if (ai.combo >= 1) {
            const camIdx = findItemIndex('cameraman');
            if (camIdx !== -1) {
                return { type: 'item', itemIndex: camIdx, itemId: 'cameraman' };
            }
        }

        // 若有「隱藏版辣油」且尚未上辣油 -> 先使用辣油再推給對手
        const oilIdx = findItemIndex('chili_oil');
        if (oilIdx !== -1) {
            return { type: 'item', itemIndex: oilIdx, itemId: 'chili_oil' };
        }

        // 若對手尚未凍結且有「巨無霸挫冰」，且推給對手不會直接 KO 對手時，先冰起來斷他下回合
        if (!player.isFrozen && player.hp > state.spicyMultiplier) {
            const iceIdx = findItemIndex('shaved_ice');
            if (iceIdx !== -1) {
                return { type: 'item', itemIndex: iceIdx, itemId: 'shaved_ice' };
            }
        }

        return { type: 'feedOpponent' };
    }

    // 4. 未知狀態 (0 < pSpicy < 1)：優先運用探路或輔助道具降低風險
    // 4a. 偷聞小湯匙直接看第 1 顆
    const spoonIdx = findItemIndex('spoon');
    if (spoonIdx !== -1) {
        return { type: 'item', itemIndex: spoonIdx, itemId: 'spoon' };
    }

    // 4b. 若自己殘血 (hp <= 2) 且機率不明，考慮用「搶鏡頭神筷」偷取有利道具（如鮮奶、小湯匙、挫冰）
    const chopIdx = findItemIndex('chopsticks');
    if (chopIdx !== -1) {
        const stealable = getStealableIndices(state, 'ai');
        if (stealable.length > 0) {
            const preferredOrder = ['sponsor_milk', 'spoon', 'shaved_ice', 'cameraman', 'director_cue'];
            for (const targetId of preferredOrder) {
                const match = stealable.find((idx) => player.items[idx] === targetId);
                if (match !== undefined) {
                    // 若偷鮮奶只在真的有扣血時、偷小湯匙直接探路
                    return { type: 'item', itemIndex: chopIdx, itemId: 'chopsticks', stealIndex: match };
                }
            }
        }
    }

    // 4c. 盤面超過 1 顆且有導播暗號卡，先拿後面情報
    if (state.queue.length > 2) {
        const cueIdx = findItemIndex('director_cue');
        if (cueIdx !== -1 && Object.keys(ai.hints || {}).length < state.queue.length - 1) {
            return { type: 'item', itemIndex: cueIdx, itemId: 'director_cue' };
        }
    }

    // 4d. 若自己高連擊 (>= 2) 但超辣機率偏高 (>= 0.45)，用「餵攝影師吃」安全排雷保連擊
    if (ai.combo >= 2 && pSpicy >= 0.45) {
        const camIdx = findItemIndex('cameraman');
        if (camIdx !== -1) {
            return { type: 'item', itemIndex: camIdx, itemId: 'cameraman' };
        }
    }

    // 4e. 若超辣機率過半且對手尚未凍結，考慮用挫冰限制對手下回合
    if (pSpicy >= 0.5 && !player.isFrozen) {
        const iceIdx = findItemIndex('shaved_ice');
        if (iceIdx !== -1) {
            return { type: 'item', itemIndex: iceIdx, itemId: 'shaved_ice' };
        }
    }

    // 4f. 若已經不小心開了辣油或超辣機率極高 (>= 0.65) 且還有辣油可疊？通常未知時不亂開辣油，直接推給對手
    if (state.spicyMultiplier > 1) {
        return { type: 'feedOpponent' };
    }

    // 5. 依 P(spicy) 閾值決定最終行動
    if (pSpicy < 0.5) {
        return { type: 'eatSelf' };
    }
    return { type: 'feedOpponent' };
}
