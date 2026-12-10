/**
 * Server-Authoritative 遊戲規則引擎
 * 與前端 js/constants.js、js/state.js 規則 100% 對齊
 */

export const MAX_ITEMS = 6;
export const MAX_PLATES_PER_ROUND = 3;
export const KO_HP_BONUS_PER_POINT = 1000;

export const ROUND_CONFIGS = {
    1: {
        round: 1,
        dishName: '脆皮章魚燒',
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
        maxHp: 6,
        itemsPerPlate: 3,
        minTotal: 6,
        maxTotal: 8,
        minSpicy: 3,
        maxSpicy: 4,
    },
};

export const ITEM_WEIGHTS = {
    spoon: 28,
    director_cue: 24,
    cameraman: 14,
    chili_oil: 12,
    shaved_ice: 10,
    sponsor_milk: 10,
    magic_powder: 10,
    chopsticks: 8,
    shuffle_plate: 4,
};

export const ITEM_POOL = Object.keys(ITEM_WEIGHTS);
export const COMBO_MULTIPLIERS = [1.0, 1.5, 2.0, 2.5];

export function getComboMultiplier(combo) {
    const idx = Math.min(Math.max(0, combo), COMBO_MULTIPLIERS.length - 1);
    return COMBO_MULTIPLIERS[idx];
}

export function randInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

export function pickWeightedItem() {
    const totalWeight = ITEM_POOL.reduce((sum, id) => sum + (ITEM_WEIGHTS[id] ?? 1), 0);
    let roll = Math.random() * totalWeight;
    for (const id of ITEM_POOL) {
        roll -= ITEM_WEIGHTS[id] ?? 1;
        if (roll < 0) return id;
    }
    return ITEM_POOL[ITEM_POOL.length - 1];
}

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

function createParticipant(seat, name, maxHp) {
    return {
        id: seat,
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
        hints: {},
    };
}

export function otherSeat(seat) {
    return seat === 'p1' ? 'p2' : 'p1';
}

/**
 * 初始化多人對局狀態，並裝好 Round 1 第 1 盤
 */
export function createMatchState(p1Name, p2Name) {
    const cfg = ROUND_CONFIGS[1];
    const firstTurn = Math.random() < 0.5 ? 'p1' : 'p2';
    const state = {
        version: 1,
        round: 1,
        plateCount: 1,
        turn: firstTurn,
        lastRoundFirstTurn: firstTurn,
        phase: 'playing',
        spicyMultiplier: 1,
        queue: [],
        initialSpicyCount: 0,
        initialTastyCount: 0,
        revealedSpicyCount: 0,
        revealedTastyCount: 0,
        p1: createParticipant('p1', p1Name, cfg.maxHp),
        p2: createParticipant('p2', p2Name, cfg.maxHp),
        winner: null, // 'p1' | 'p2' | 'tie' | null
        winReason: '',
    };
    const plateEvent = setupNewPlate(state, true);
    return { state, initialEvents: [plateEvent] };
}

export function setupNewPlate(state, isInitial = false) {
    const cfg = ROUND_CONFIGS[state.round];
    const generated = generatePlateQueue(state.round);

    state.queue = generated.queue;
    state.initialSpicyCount = generated.spicyCount;
    state.initialTastyCount = generated.tastyCount;
    state.revealedSpicyCount = 0;
    state.revealedTastyCount = 0;
    state.spicyMultiplier = 1;
    state.p1.isFrozen = false;
    state.p2.isFrozen = false;
    state.p1.hints = {};
    state.p2.hints = {};

    if (cfg.itemsPerPlate > 0) {
        grantRandomItems(state.p1, cfg.itemsPerPlate);
        grantRandomItems(state.p2, cfg.itemsPerPlate);
    }

    return {
        kind: 'NEW_PLATE',
        round: state.round,
        plateCount: state.plateCount,
        dishName: cfg.dishName,
        spicyCount: generated.spicyCount,
        tastyCount: generated.tastyCount,
        isNewRound: isInitial,
    };
}

export function getStealableIndices(state, actorSeat) {
    const opponent = state[otherSeat(actorSeat)];
    const indices = [];
    opponent.items.forEach((itemId, idx) => {
        if (itemId === 'chopsticks') return;
        if (canUseItem(state, actorSeat, itemId)) {
            indices.push(idx);
        }
    });
    return indices;
}

export function canUseItem(state, actorSeat, itemId) {
    const actor = state[actorSeat];
    const opponent = state[otherSeat(actorSeat)];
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
            return getStealableIndices(state, actorSeat).length > 0;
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

function shiftHintsOnPop(state) {
    for (const seat of ['p1', 'p2']) {
        const oldHints = state[seat].hints || {};
        const nextHints = {};
        for (const [idxStr, val] of Object.entries(oldHints)) {
            const nextIdx = Number(idxStr) - 1;
            if (nextIdx >= 0) nextHints[nextIdx] = val;
        }
        state[seat].hints = nextHints;
    }
}

function updateHintsOnInvertFirst(state, actorSeat) {
    const oppSeat = otherSeat(actorSeat);
    const actorHints = state[actorSeat].hints || {};
    if (actorHints[0] !== undefined) {
        actorHints[0] = actorHints[0] === 'spicy' ? 'tasty' : 'spicy';
    }
    const oppHints = state[oppSeat].hints || {};
    if (oppHints[0] !== undefined) {
        delete oppHints[0];
    }
}

function checkNoWaterBan(state) {
    if (state.round !== 3) return false;
    if (!(state.p1.hp <= 2 || state.p2.hp <= 2)) return false;
    if (state.p1.noWaterBan && state.p2.noWaterBan) return false;
    state.p1.noWaterBan = true;
    state.p2.noWaterBan = true;
    return true;
}

function chooseNextRoundFirstTurn(state) {
    if (state.p1.views < state.p2.views) return 'p1';
    if (state.p2.views < state.p1.views) return 'p2';
    return otherSeat(state.lastRoundFirstTurn || 'p1');
}

function finalizePostConsumption(state, intendedNextTurn, events) {
    // ② 檢查是否有人 hp <= 0
    if (state.p1.hp <= 0 || state.p2.hp <= 0) {
        const knockedOut = state.p1.hp <= 0 ? 'p1' : 'p2';
        const survivor = otherSeat(knockedOut);
        const remainingHp = Math.max(0, state[survivor].hp);
        const koBonus = remainingHp * KO_HP_BONUS_PER_POINT;

        if (koBonus > 0) {
            state[survivor].views += koBonus;
            state[survivor].koBonusViews += koBonus;
            state[survivor].koCount += 1;
            events.push({
                kind: 'KO_BONUS',
                knockedOut,
                survivor,
                remainingHp,
                koBonus,
            });
        }

        if (state.round === 3) {
            let winner = 'tie';
            let winReason = '';
            if (state.p1.views > state.p2.views) {
                winner = 'p1';
                winReason = `${state[knockedOut].name}在 Round 3 耐辣歸零，${state[survivor].name}結算剩餘 ${remainingHp} 點耐辣加分 (+${koBonus.toLocaleString('en-US')}) 後，${state.p1.name}以更高總觀看數奪下《耐辣王》！`;
            } else if (state.p2.views > state.p1.views) {
                winner = 'p2';
                winReason = `${state[knockedOut].name}在 Round 3 耐辣歸零，${state[survivor].name}結算剩餘 ${remainingHp} 點耐辣加分 (+${koBonus.toLocaleString('en-US')}) 後，${state.p2.name}以更高總觀看數奪下《耐辣王》！`;
            } else {
                winner = 'tie';
                winReason = `${state[knockedOut].name}在 Round 3 耐辣歸零，結算剩餘耐辣加分後，雙方總觀看數竟然完全平手！`;
            }
            state.phase = 'ended';
            state.winner = winner;
            state.winReason = winReason;
            events.push({ kind: 'GAME_OVER', winner, winReason });
            return;
        }

        advanceRound(state, events, `${state[knockedOut].name}在 Round ${state.round} 耐辣值歸零！`);
        return;
    }

    // ③ 檢查盤面是否已空
    if (state.queue.length === 0) {
        if (state.plateCount < MAX_PLATES_PER_ROUND) {
            state.plateCount += 1;
            state.turn = intendedNextTurn;
            const plateEvt = setupNewPlate(state, false);
            events.push(plateEvt);
            return;
        }

        if (state.round < 3) {
            advanceRound(state, events, `第 ${MAX_PLATES_PER_ROUND} 盤完食雙方皆存活！`);
            return;
        }

        // Round 3 第 3 盤完食總結算
        let winner = 'tie';
        let winReason = '';
        if (state.p1.views > state.p2.views) {
            winner = 'p1';
            winReason = `三道地獄料理全數完食！${state.p1.name}以更高總觀看數榮登本集《耐辣王》！`;
        } else if (state.p2.views > state.p1.views) {
            winner = 'p2';
            winReason = `三道地獄料理全數完食！${state.p2.name}以更高總觀看數榮登本集《耐辣王》！`;
        } else {
            winner = 'tie';
            winReason = '三道地獄料理全數完食！雙方總觀看數完全平手！';
        }
        state.phase = 'ended';
        state.winner = winner;
        state.winReason = winReason;
        events.push({ kind: 'GAME_OVER', winner, winReason });
        return;
    }

    // ④ 切換行動方與凍結跳過
    state.turn = intendedNextTurn;
    if (state[state.turn].isFrozen) {
        const skippedSeat = state.turn;
        state[skippedSeat].isFrozen = false;
        state.turn = otherSeat(skippedSeat);
        events.push({ kind: 'FREEZE_SKIP', target: skippedSeat });
    }
}

function advanceRound(state, events, reason) {
    state.round += 1;
    state.plateCount = 1;
    state.spicyMultiplier = 1;

    const nextFirst = chooseNextRoundFirstTurn(state);
    state.turn = nextFirst;
    state.lastRoundFirstTurn = nextFirst;

    const cfg = ROUND_CONFIGS[state.round];
    for (const seat of ['p1', 'p2']) {
        state[seat].maxHp = cfg.maxHp;
        state[seat].hp = cfg.maxHp;
        state[seat].combo = 0;
        state[seat].isFrozen = false;
    }

    events.push({
        kind: 'ROUND_CHANGE',
        round: state.round,
        dishName: cfg.dishName,
        reason,
        firstTurn: nextFirst,
    });
    const plateEvt = setupNewPlate(state, true);
    events.push(plateEvt);
}

/**
 * 執行吃料理動作（eatSelf | feedOpponent）
 */
export function applyEatAction(state, actorSeat, mode, isAutoTimeout = false) {
    if (state.phase !== 'playing') {
        return { error: 'MATCH_NOT_ACTIVE' };
    }
    if (state.turn !== actorSeat) {
        return { error: 'NOT_YOUR_TURN' };
    }
    if (mode !== 'eatSelf' && mode !== 'feedOpponent') {
        return { error: 'INVALID_ACTION' };
    }
    if (!state.queue || state.queue.length === 0) {
        return { error: 'EMPTY_PLATE' };
    }

    const oppSeat = otherSeat(actorSeat);
    const actor = state[actorSeat];
    const opponent = state[oppSeat];
    const dish = state.queue.shift();
    shiftHintsOnPop(state);

    if (dish === 'spicy') state.revealedSpicyCount += 1;
    else state.revealedTastyCount += 1;

    const events = [];
    let dmg = 0;
    let gainedViews = 0;

    if (mode === 'eatSelf') {
        if (dish === 'tasty') {
            const mult = getComboMultiplier(actor.combo);
            gainedViews = Math.round(1000 * mult);
            actor.views += gainedViews;
            actor.combo += 1;
            actor.tastyEaten += 1;
            actor.maxCombo = Math.max(actor.maxCombo, actor.combo);
        } else {
            dmg = 1 * state.spicyMultiplier;
            actor.hp = Math.max(0, actor.hp - dmg);
            gainedViews = 300;
            actor.views += gainedViews;
            actor.combo = 0;
            state.spicyMultiplier = 1;
        }
    } else {
        actor.combo = 0;
        if (dish === 'spicy') {
            dmg = 1 * state.spicyMultiplier;
            const bonus = state.spicyMultiplier > 1 ? 1000 : 0;
            gainedViews = 1500 + bonus;
            opponent.hp = Math.max(0, opponent.hp - dmg);
            actor.views += gainedViews;
            actor.spicyFedCount += 1;
            state.spicyMultiplier = 1;
        }
    }

    events.push({
        kind: 'DISH_EATEN',
        actor: actorSeat,
        mode,
        dish,
        dmg,
        gainedViews,
        newCombo: actor.combo,
        isAutoTimeout,
    });

    if (checkNoWaterBan(state)) {
        events.push({ kind: 'NO_WATER_BAN' });
    }

    // 吃到美味同樣輪換給對手
    finalizePostConsumption(state, oppSeat, events);
    return { events };
}

/**
 * 執行使用道具動作
 */
export function applyUseItemAction(state, actorSeat, itemIndex, stealIndex = null) {
    if (state.phase !== 'playing') {
        return { error: 'MATCH_NOT_ACTIVE' };
    }
    if (state.turn !== actorSeat) {
        return { error: 'NOT_YOUR_TURN' };
    }
    if (!Number.isInteger(itemIndex) || itemIndex < 0 || itemIndex >= state[actorSeat].items.length) {
        return { error: 'INVALID_ITEM_INDEX' };
    }

    const actor = state[actorSeat];
    const oppSeat = otherSeat(actorSeat);
    const opponent = state[oppSeat];
    const rawItemId = actor.items[itemIndex];

    if (!canUseItem(state, actorSeat, rawItemId)) {
        return { error: 'ITEM_NOT_USABLE' };
    }

    let effectiveItemId = rawItemId;
    let stolenItemId = null;

    if (rawItemId === 'chopsticks') {
        const stealable = getStealableIndices(state, actorSeat);
        if (!Number.isInteger(stealIndex) || !stealable.includes(stealIndex)) {
            return { error: 'INVALID_STEAL_TARGET' };
        }
        stolenItemId = opponent.items[stealIndex];
        effectiveItemId = stolenItemId;
        opponent.items.splice(stealIndex, 1);
    }

    actor.items.splice(itemIndex, 1);
    actor.itemsUsed += 1;

    const events = [];
    if (rawItemId === 'chopsticks') {
        events.push({
            kind: 'ITEM_STOLEN',
            actor: actorSeat,
            stolenItemId,
        });
    }

    let triggeredPlateCheck = false;

    switch (effectiveItemId) {
        case 'spoon': {
            const firstDish = state.queue[0];
            actor.hints[0] = firstDish;
            events.push({
                kind: 'ITEM_USED',
                actor: actorSeat,
                itemId: 'spoon',
                secretDish: firstDish,
                secretIndex: 0,
            });
            break;
        }
        case 'cameraman': {
            const removed = state.queue.shift();
            shiftHintsOnPop(state);
            if (removed === 'spicy') state.revealedSpicyCount += 1;
            else state.revealedTastyCount += 1;
            actor.views += 200;
            triggeredPlateCheck = true;
            events.push({
                kind: 'ITEM_USED',
                actor: actorSeat,
                itemId: 'cameraman',
                revealedDish: removed,
                gainedViews: 200,
            });
            break;
        }
        case 'shaved_ice': {
            opponent.isFrozen = true;
            events.push({
                kind: 'ITEM_USED',
                actor: actorSeat,
                itemId: 'shaved_ice',
            });
            break;
        }
        case 'chili_oil': {
            state.spicyMultiplier = 2;
            events.push({
                kind: 'ITEM_USED',
                actor: actorSeat,
                itemId: 'chili_oil',
            });
            break;
        }
        case 'sponsor_milk': {
            actor.hp = Math.min(actor.maxHp, actor.hp + 1);
            events.push({
                kind: 'ITEM_USED',
                actor: actorSeat,
                itemId: 'sponsor_milk',
            });
            break;
        }
        case 'magic_powder': {
            state.queue[0] = state.queue[0] === 'spicy' ? 'tasty' : 'spicy';
            updateHintsOnInvertFirst(state, actorSeat);
            events.push({
                kind: 'ITEM_USED',
                actor: actorSeat,
                itemId: 'magic_powder',
            });
            break;
        }
        case 'director_cue': {
            let targetIdx = 0;
            if (state.queue.length > 1) {
                const unknownCandidates = [];
                const allCandidates = [];
                for (let idx = 1; idx < state.queue.length; idx++) {
                    allCandidates.push(idx);
                    if (actor.hints[idx] === undefined) unknownCandidates.push(idx);
                }
                const pool = unknownCandidates.length > 0 ? unknownCandidates : allCandidates;
                targetIdx = pool[randInt(0, pool.length - 1)];
            }
            const targetDish = state.queue[targetIdx];
            actor.hints[targetIdx] = targetDish;
            events.push({
                kind: 'ITEM_USED',
                actor: actorSeat,
                itemId: 'director_cue',
                secretDish: targetDish,
                secretIndex: targetIdx,
            });
            break;
        }
        case 'shuffle_plate': {
            state.queue = shuffleArray(state.queue);
            state.p1.hints = {};
            state.p2.hints = {};
            events.push({
                kind: 'ITEM_USED',
                actor: actorSeat,
                itemId: 'shuffle_plate',
            });
            break;
        }
    }

    if (triggeredPlateCheck) {
        finalizePostConsumption(state, actorSeat, events);
    }

    return { events };
}

/**
 * 嚴格視角映射與防作弊資料裁剪 (State Projection)
 * - 絕不傳送實際 queue 陣列，僅傳佔位長度與公開計數
 * - 僅傳送接收者自己的 hints，清空對手 hints
 * - 將接收者映射為 'player'，對方映射為 'ai'
 */
export function projectStateForSeat(state, viewerSeat) {
    const oppSeat = otherSeat(viewerSeat);
    const selfData = state[viewerSeat];
    const oppData = state[oppSeat];

    const mapSeat = (seat) => {
        if (seat === viewerSeat) return 'player';
        if (seat === oppSeat) return 'ai';
        return seat;
    };

    const queueLength = state.queue.length;
    // 以開盤公開數減去已公開吃掉數計算公開剩餘值，防止調料粉暗中反轉時洩漏情報
    const pubSpicy = Math.min(queueLength, Math.max(0, state.initialSpicyCount - state.revealedSpicyCount));
    const pubTasty = Math.max(0, queueLength - pubSpicy);

    return {
        version: state.version,
        isMultiplayer: true,
        round: state.round,
        plateCount: state.plateCount,
        turn: mapSeat(state.turn),
        phase: state.phase,
        isAnimating: false,
        spicyMultiplier: state.spicyMultiplier,
        queueLength,
        queue: Array(queueLength).fill('unknown'),
        initialSpicyCount: state.initialSpicyCount,
        initialTastyCount: state.initialTastyCount,
        publicRemainingSpicy: pubSpicy,
        publicRemainingTasty: pubTasty,
        player: {
            ...selfData,
            id: 'player',
            items: [...selfData.items],
            hints: { ...selfData.hints },
        },
        ai: {
            ...oppData,
            id: 'ai',
            items: [...oppData.items],
            hints: {}, // 嚴格遮罩對手私密暗號
        },
        winner: mapSeat(state.winner),
        winReason: state.winReason,
    };
}

/**
 * 將事件列依接收者視角映射並裁剪私密窺探資訊
 */
export function projectEventsForSeat(events, viewerSeat) {
    const oppSeat = otherSeat(viewerSeat);
    const mapSeat = (seat) => {
        if (seat === viewerSeat) return 'player';
        if (seat === oppSeat) return 'ai';
        return seat;
    };

    return events.map((ev) => {
        const copy = { ...ev };
        if (copy.actor) copy.actor = mapSeat(copy.actor);
        if (copy.target) copy.target = mapSeat(copy.target);
        if (copy.knockedOut) copy.knockedOut = mapSeat(copy.knockedOut);
        if (copy.survivor) copy.survivor = mapSeat(copy.survivor);
        if (copy.winner) copy.winner = mapSeat(copy.winner);
        if (copy.firstTurn) copy.firstTurn = mapSeat(copy.firstTurn);

        // 嚴格遮罩對手的偷聞／導播暗號卡私密窺探結果
        if (
            copy.kind === 'ITEM_USED' &&
            (copy.itemId === 'spoon' || copy.itemId === 'director_cue') &&
            ev.actor !== viewerSeat
        ) {
            delete copy.secretDish;
            delete copy.secretIndex;
        }
        return copy;
    });
}
