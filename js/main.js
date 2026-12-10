import {
    GAME_URL,
    ITEM_DEFS,
    KO_HP_BONUS_PER_POINT,
    MAX_PLATES_PER_ROUND,
    ROUND_CONFIGS,
    getComboMultiplier,
} from './constants.js?v=20261211h';
import {
    canUseItem,
    checkNoWaterBan,
    clearAllHints,
    clearSavedGameState,
    createInitialGameState,
    generatePlateQueue,
    grantRandomItems,
    loadSavedGameState,
    randInt,
    saveGameState,
    shiftHintsOnPop,
    shuffleArray,
    updateHighScoreIfNeeded,
    updateHintsOnInvertFirst,
} from './state.js?v=20261211h';
import { soundEngine } from './audio.js?v=20261211h';
import { decideAiAction } from './ai.js?v=20261211h';
import {
    closeChopsticksModal,
    closeSettingsModal,
    dom,
    formatViews,
    openChopsticksModal,
    openSettingsModal,
    refreshHomeMenu,
    renderGame,
    renderTutorialItemsCatalog,
    setDirectorMessage,
    showGameScreen,
    showHomeScreen,
    showResultScreen,
    showStageFx,
    showToast,
    switchSettingsTab,
    syncSettingsModalUI,
} from './ui.js?v=20261211h';

let gameState = null;
let aiTimeoutId = null;
let lastResultSummary = null;
let deferredInstallPrompt = null;

function setupPwa() {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').catch(() => {});
    }

    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredInstallPrompt = e;
        dom.btnInstallPwa?.classList.remove('hidden');
    });

    window.addEventListener('appinstalled', () => {
        deferredInstallPrompt = null;
        dom.btnInstallPwa?.classList.add('hidden');
        showToast('🎉 已成功安裝《地獄辣度挑戰企劃》到主畫面！');
    });
}

async function handleInstallPwa() {
    soundEngine.playClick();
    if (!deferredInstallPrompt) {
        showToast('請透過瀏覽器選單「加入主畫面 / 安裝應用程式」進行安裝！', 3200);
        return;
    }
    try {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') {
            dom.btnInstallPwa?.classList.add('hidden');
        }
        deferredInstallPrompt = null;
    } catch {
        // ignore
    }
}

function tryLockPortraitOrientation() {
    try {
        const lockFn = window.screen?.orientation?.lock;
        if (typeof lockFn === 'function') {
            const res = lockFn.call(window.screen.orientation, 'portrait');
            if (res && typeof res.catch === 'function') {
                res.catch(() => {});
            }
        }
    } catch {
        // 部分行動瀏覽器非全螢幕下不允許鎖定方向，安全忽略
    }
}

function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function clearPendingAiTimer() {
    if (aiTimeoutId) {
        clearTimeout(aiTimeoutId);
        aiTimeoutId = null;
    }
}

function syncBgmTension() {
    if (!gameState) {
        soundEngine.setTenseMode(false);
        return;
    }
    const tense =
        gameState.round === 3 &&
        (gameState.player.noWaterBan || gameState.ai.noWaterBan);
    soundEngine.setTenseMode(tense);
}

function renderCurrent() {
    if (!gameState) return;
    renderGame(gameState, handlePlayerItemClick, false);
}

/**
 * 執行自動存檔（僅於玩家可自由操作、未凍結且無動畫鎖時觸發）
 */
function tryAutoSave() {
    if (!gameState) return;
    if (
        gameState.phase === 'playing' &&
        !gameState.isAnimating &&
        gameState.turn === 'player' &&
        !gameState.player.isFrozen
    ) {
        saveGameState(gameState);
    }
}

/**
 * 上新盤：明牌揭開餐蓋 2 秒 -> 蓋上轉盤洗牌 -> 進入操作期
 */
async function startNewPlate(announcePrefix = '') {
    clearPendingAiTimer();
    gameState.isAnimating = true;
    gameState.spicyMultiplier = 1;
    gameState.player.isFrozen = false;
    gameState.ai.isFrozen = false;
    clearAllHints(gameState);

    const cfg = ROUND_CONFIGS[gameState.round];
    const generated = generatePlateQueue(gameState.round);
    gameState.queue = generated.queue;
    gameState.initialSpicyCount = generated.spicyCount;
    gameState.initialTastyCount = generated.tastyCount;

    if (cfg.itemsPerPlate > 0) {
        grantRandomItems(gameState.player, cfg.itemsPerPlate);
        grantRandomItems(gameState.ai, cfg.itemsPerPlate);
    }

    syncBgmTension();

    // 暫時以未洗牌明牌順序展示（先集中顯示超辣與美味，再轉盤洗牌）
    const previewQueue = [];
    for (let i = 0; i < generated.spicyCount; i++) previewQueue.push('spicy');
    for (let i = 0; i < generated.tastyCount; i++) previewQueue.push('tasty');
    const finalShuffled = gameState.queue;
    gameState.queue = previewQueue;

    setDirectorMessage(
        `${announcePrefix}Round ${gameState.round} 第 ${gameState.plateCount} 盤【${cfg.dishName}】明牌公開：${generated.spicyCount} 顆超辣、${generated.tastyCount} 顆美味！`
    );
    dom.clocheCover.classList.add('hidden');
    renderGame(gameState, handlePlayerItemClick, true);

    await wait(2000);
    if (!gameState || gameState.phase !== 'playing') return;

    // 蓋上餐蓋並旋轉洗牌
    gameState.queue = finalShuffled;
    dom.clocheLabel.textContent = '蓋上餐蓋旋轉洗牌中...';
    dom.clocheCover.classList.remove('hidden');
    dom.turntableStage.classList.add('is-spinning');
    soundEngine.playWheelSpin();
    renderCurrent();

    await wait(700);
    if (!gameState || gameState.phase !== 'playing') return;

    dom.turntableStage.classList.remove('is-spinning');
    dom.clocheCover.classList.add('hidden');
    gameState.isAnimating = false;

    setDirectorMessage(
        gameState.turn === 'player'
            ? '洗牌完成！輪到你操作，可使用道具或選擇「自己先吃 / 請對手吃」。'
            : '洗牌完成！現在輪到辣王挑戰者思考下一步...'
    );
    renderCurrent();
    tryAutoSave();

    if (gameState.turn === 'ai') {
        scheduleAiTurn();
    }
}

/**
 * 推進至下一道菜 (Round + 1)
 */
async function advanceToNextRound(reasonMsg) {
    gameState.isAnimating = true;
    renderCurrent();
    showStageFx(`進入 Round ${gameState.round + 1}！`, 'info');
    setDirectorMessage(`${reasonMsg} 即將進入下一道地獄料理！`);

    await wait(1400);
    if (!gameState || gameState.phase !== 'playing') return;

    gameState.round += 1;
    gameState.plateCount = 1;
    gameState.turn = 'player';
    gameState.spicyMultiplier = 1;

    const nextCfg = ROUND_CONFIGS[gameState.round];
    gameState.player.maxHp = nextCfg.maxHp;
    gameState.player.hp = nextCfg.maxHp;
    gameState.player.combo = 0;
    gameState.player.isFrozen = false;

    gameState.ai.maxHp = nextCfg.maxHp;
    gameState.ai.hp = nextCfg.maxHp;
    gameState.ai.combo = 0;
    gameState.ai.isFrozen = false;

    await startNewPlate(`🎉 進入新關卡！`);
}

/**
 * 結束整場企劃，清除對局存檔並更新歷史最高分
 */
function finishGame(winnerKey, reason) {
    clearPendingAiTimer();
    gameState.phase = 'ended';
    gameState.isAnimating = false;
    gameState.winner = winnerKey;
    gameState.winReason = reason;

    clearSavedGameState();
    const isNewRecord = updateHighScoreIfNeeded(gameState.player.views);
    soundEngine.setTenseMode(false);

    const isTie = winnerKey === 'tie';
    const isWin = winnerKey === 'player';
    soundEngine.playFanfare(isWin || isTie);

    lastResultSummary = {
        isWin,
        isTie,
        isNewRecord,
        playerViews: gameState.player.views,
        aiViews: gameState.ai.views,
        maxComboMult: getComboMultiplier(gameState.player.maxCombo || 0).toFixed(1),
        spicyFedCount: gameState.player.spicyFedCount || 0,
        tastyEaten: gameState.player.tastyEaten || 0,
        koBonusViews: gameState.player.koBonusViews || 0,
    };

    renderCurrent();
    showResultScreen({
        state: gameState,
        isWin,
        isTie,
        reason,
        isNewRecord,
    });
}

/**
 * 處理「自己先吃 / 請對手吃」後的完整五步結算時序
 */
async function resolveEatAction(actorKey, mode) {
    if (!gameState || gameState.phase !== 'playing') return;

    gameState.isAnimating = true;
    renderCurrent();

    const opponentKey = actorKey === 'player' ? 'ai' : 'player';
    const actor = gameState[actorKey];
    const opponent = gameState[opponentKey];
    const eaterKey = mode === 'eatSelf' ? actorKey : opponentKey;
    const eater = gameState[eaterKey];

    const dish = gameState.queue.shift();
    shiftHintsOnPop(gameState);

    let nextTurn = opponentKey;

    // ① 結算當前料理吃掉後的結果
    if (mode === 'eatSelf') {
        if (dish === 'tasty') {
            const mult = getComboMultiplier(actor.combo);
            const gained = Math.round(1000 * mult);
            actor.views += gained;
            actor.combo += 1;
            actor.tastyEaten = (actor.tastyEaten || 0) + 1;
            actor.maxCombo = Math.max(actor.maxCombo || 0, actor.combo);
            nextTurn = opponentKey; // 吃到正常料理不連莊，依然輪換給對手

            soundEngine.playCrunchTasty();
            setTimeout(() => soundEngine.playScoreTick(), 180);
            showStageFx(`😋 美味！+${formatViews(gained)} 觀看數 (${getComboMultiplier(actor.combo).toFixed(1)}x)`, 'tasty');
            setDirectorMessage(`${actor.name}自己吃下美味料理，觀看數 +${formatViews(gained)}，回合換給${opponent.name}！`);
        } else {
            const dmg = 1 * gameState.spicyMultiplier;
            eater.hp = Math.max(0, eater.hp - dmg);
            actor.views += 300;
            actor.combo = 0;
            gameState.spicyMultiplier = 1;
            nextTurn = opponentKey;

            soundEngine.playSpicyAlarm();
            showStageFx(`🔥 噴火啦！-${dmg} 耐辣 (+300 效果獎)`, 'spicy');
            setDirectorMessage(`${actor.name}吃到超辣料理扣 ${dmg} 點耐辣！獲得 300 效果觀看數。`);
        }
    } else {
        // feedOpponent：自身 combo 重置且固定交給對手
        actor.combo = 0;
        nextTurn = opponentKey;

        if (dish === 'spicy') {
            const dmg = 1 * gameState.spicyMultiplier;
            const bonus = gameState.spicyMultiplier > 1 ? 1000 : 0;
            const gained = 1500 + bonus;
            opponent.hp = Math.max(0, opponent.hp - dmg);
            actor.views += gained;
            actor.spicyFedCount = (actor.spicyFedCount || 0) + 1;
            gameState.spicyMultiplier = 1;

            if (actorKey === 'player') {
                soundEngine.playPrankSuccess();
            } else {
                soundEngine.playSpicyAlarm();
            }
            showStageFx(`😈 整人成功！對手 -${dmg} 耐辣 (+${formatViews(gained)} 觀看數)`, 'tasty');
            setDirectorMessage(`${actor.name}成功請${opponent.name}吃超辣！觀看數狂飆 +${formatViews(gained)}！`);
        } else {
            soundEngine.playCrunchTasty();
            showStageFx(`😅 安全過關！對手吃到美味`, 'info');
            setDirectorMessage(`${actor.name}請客失敗，${opponent.name}爽吃一顆美味料理！`);
        }
    }

    // 檢查 Round 3 全場禁水令觸發（一方觸發，雙方同時生效）
    const newlyBanned = checkNoWaterBan(gameState);
    if (newlyBanned.length > 0) {
        syncBgmTension();
        soundEngine.playWarningBan();
        showToast('🚫 導播舉牌：「乾爹鮮奶喝完了！」全場禁水令生效，雙方鮮奶永久失效！', 3400);
    }

    renderCurrent();
    await wait(950);
    if (!gameState || gameState.phase !== 'playing') return;

    // ② 檢查是否有人 hp <= 0
    await handlePostConsumptionFlow(nextTurn);
}

/**
 * 吃掉或被攝影師移除一顆料理後的共通檢查流程（步驟 ② ~ ⑤）
 */
async function handlePostConsumptionFlow(intendedNextTurn) {
    // ② 檢查是否有人 hp <= 0（KO 時依勝方剩餘耐辣值給予額外觀看數加分）
    if (gameState.player.hp <= 0 || gameState.ai.hp <= 0) {
        const knockedOut = gameState.player.hp <= 0 ? 'player' : 'ai';
        const survivor = knockedOut === 'player' ? 'ai' : 'player';
        const remainingHp = Math.max(0, gameState[survivor].hp);
        const koBonus = remainingHp * KO_HP_BONUS_PER_POINT;

        if (koBonus > 0) {
            gameState[survivor].views += koBonus;
            gameState[survivor].koBonusViews = (gameState[survivor].koBonusViews || 0) + koBonus;
            gameState[survivor].koCount = (gameState[survivor].koCount || 0) + 1;
            soundEngine.playScoreTick();
            showStageFx(
                `🏆 KO 加分！剩餘 ${remainingHp} 耐辣 +${formatViews(koBonus)} 觀看數`,
                survivor === 'player' ? 'tasty' : 'info'
            );
            showToast(
                `🔥 ${gameState[survivor].name}擊倒對手！依剩餘 ${remainingHp} 點耐辣額外 +${formatViews(koBonus)} 觀看數！`,
                3000
            );
            renderCurrent();
            await wait(950);
            if (!gameState || gameState.phase !== 'playing') return;
        }

        if (gameState.round === 3) {
            // 雙方結算剩餘耐辣值分數後，直接比拚最終總觀看數決定勝負
            let finalWinner = 'tie';
            let finalReason = '';
            if (gameState.player.views > gameState.ai.views) {
                finalWinner = 'player';
                finalReason = `${gameState[knockedOut].name}在 Round 3 耐辣歸零，${gameState[survivor].name}結算剩餘 ${remainingHp} 點耐辣加分 (+${formatViews(koBonus)}) 後，你以更高總觀看數勝出！`;
            } else if (gameState.ai.views > gameState.player.views) {
                finalWinner = 'ai';
                finalReason = `${gameState[knockedOut].name}在 Round 3 耐辣歸零，${gameState[survivor].name}結算剩餘 ${remainingHp} 點耐辣加分 (+${formatViews(koBonus)}) 後，對手以更高總觀看數勝出！`;
            } else {
                finalWinner = 'tie';
                finalReason = `${gameState[knockedOut].name}在 Round 3 耐辣歸零，結算剩餘 ${remainingHp} 點耐辣加分 (+${formatViews(koBonus)}) 後，雙方總觀看數竟然完全平手！`;
            }
            finishGame(finalWinner, finalReason);
            return;
        }

        await advanceToNextRound(
            `${gameState[knockedOut].name}在 Round ${gameState.round} 耐辣值歸零！${gameState[survivor].name}獲得剩餘耐辣加分 +${formatViews(koBonus)}！`
        );
        return;
    }

    // ③ 檢查盤面是否已空 (queue.length === 0)
    if (gameState.queue.length === 0) {
        if (gameState.plateCount < MAX_PLATES_PER_ROUND) {
            gameState.plateCount += 1;
            gameState.turn = intendedNextTurn;
            await startNewPlate(`🍽️ 盤面已吃光！換上第 ${gameState.plateCount} 盤！`);
            return;
        }

        // 第 3 盤已吃完且無人淘汰
        if (gameState.round < 3) {
            await advanceToNextRound(`第 ${MAX_PLATES_PER_ROUND} 盤完食雙方皆撐住！`);
            return;
        }

        // Round 3 第 3 盤結束 -> 節目總結算
        if (gameState.player.views > gameState.ai.views) {
            finishGame('player', '三道菜全數完食！你的頻道總觀看數勝出，榮登本集《耐辣王》！');
        } else if (gameState.ai.views > gameState.player.views) {
            finishGame('ai', '三道菜全數完食！對手的總觀看數略勝一籌！');
        } else {
            finishGame('tie', '三道菜全數完食！雙方總觀看數竟然一模一樣！');
        }
        return;
    }

    // ④ 切換行動方，若新行動方被凍結則跳過並解除
    gameState.turn = intendedNextTurn;
    if (gameState[gameState.turn].isFrozen) {
        const frozenActor = gameState[gameState.turn];
        soundEngine.playFreezeDing();
        showStageFx(`❄️ ${frozenActor.name} Brain Freeze 跳過回合！`, 'info');
        setDirectorMessage(`${frozenActor.name}觸發 Brain Freeze 凍結，跳過這回合並解除凍結！`);
        renderCurrent();

        await wait(950);
        if (!gameState || gameState.phase !== 'playing') return;

        frozenActor.isFrozen = false;
        gameState.turn = gameState.turn === 'player' ? 'ai' : 'player';
    }

    // ⑤ 解除 isAnimating 並執行 Auto-Save
    gameState.isAnimating = false;
    setDirectorMessage(
        gameState.turn === 'player'
            ? '輪到你的回合！可自由使用道具，或決定自己先吃／請對手吃。'
            : '輪到辣王挑戰者（對手）思考中...'
    );
    renderCurrent();
    tryAutoSave();

    if (gameState.turn === 'ai') {
        scheduleAiTurn();
    }
}

/**
 * 執行道具效果（玩家與 AI 共用同一套核心結算）
 */
async function executeItemUse(actorKey, itemIndex, stealIndex = null) {
    if (!gameState || gameState.phase !== 'playing') return;
    const rawItemId = gameState[actorKey].items[itemIndex];
    if (!rawItemId || !canUseItem(gameState, actorKey, rawItemId)) return;

    gameState.isAnimating = true;
    const opponentKey = actorKey === 'player' ? 'ai' : 'player';
    const actor = gameState[actorKey];
    const opponent = gameState[opponentKey];

    // 消耗手上的該格道具並累計使用次數
    actor.items.splice(itemIndex, 1);
    actor.itemsUsed = (actor.itemsUsed || 0) + 1;
    let effectiveItemId = rawItemId;

    // 若為搶鏡頭神筷，改為偷取並立即發動對手道具
    if (rawItemId === 'chopsticks') {
        const stolenId = opponent.items[stealIndex];
        opponent.items.splice(stealIndex, 1);
        effectiveItemId = stolenId;
        soundEngine.playItemUse();
        showToast(`🥢 ${actor.name}偷走對手的【${ITEM_DEFS[stolenId].name}】並立即發動！`);
    }

    let triggeredPlateCheck = false;

    switch (effectiveItemId) {
        case 'spoon': {
            const firstDish = gameState.queue[0];
            actor.hints[0] = firstDish;
            soundEngine.playItemUse();
            if (actorKey === 'player') {
                const label = firstDish === 'spicy' ? '🔥 超辣料理' : '🧀 美味料理';
                showStageFx(`🥄 第 1 顆是：${label}`, firstDish === 'spicy' ? 'spicy' : 'tasty');
                setDirectorMessage(`你用偷聞小湯匙偷看第 1 顆：確認是【${label}】！`);
            } else {
                showStageFx('🥄 對手偷聞了第 1 顆…', 'info');
                setDirectorMessage(`${actor.name}使用了偷聞小湯匙查看第 1 顆料理！`);
            }
            break;
        }

        case 'cameraman': {
            const removed = gameState.queue.shift();
            shiftHintsOnPop(gameState);
            actor.views += 200;
            triggeredPlateCheck = true;

            if (removed === 'spicy') {
                soundEngine.playSpicyAlarm();
            } else {
                soundEngine.playCrunchTasty();
            }
            const label = removed === 'spicy' ? '🔥 超辣料理' : '🧀 美味料理';
            showStageFx(`🎥 攝影師吃掉 ${label}！(+200 觀看數)`, removed === 'spicy' ? 'spicy' : 'tasty');
            setDirectorMessage(`${actor.name}把第 1 顆塞給攝影師吃，結果是【${label}】！觀看數 +200，連擊不中斷。`);
            break;
        }

        case 'shaved_ice': {
            opponent.isFrozen = true;
            soundEngine.playFreezeDing();
            showStageFx(`🍧 ${opponent.name} 被凍結下回合！`, 'info');
            setDirectorMessage(`${actor.name}端出巨無霸挫冰！${opponent.name}下個回合將觸發 Brain Freeze 跳過。`);
            break;
        }

        case 'chili_oil': {
            gameState.spicyMultiplier = 2;
            soundEngine.playItemUse();
            showStageFx('🌶️ 辣度加倍！本顆 2x 傷害！', 'spicy');
            setDirectorMessage(`${actor.name}淋上隱藏版辣油！當前這顆若為超辣將造成 2 點傷害！`);
            break;
        }

        case 'sponsor_milk': {
            actor.hp = Math.min(actor.maxHp, actor.hp + 1);
            soundEngine.playMilkGulp();
            showStageFx('🥛 喝鮮奶解辣！耐辣 +1', 'tasty');
            setDirectorMessage(`${actor.name}喝下贊助商鮮奶，回復 1 點耐辣值！`);
            break;
        }

        case 'magic_powder': {
            const current = gameState.queue[0];
            gameState.queue[0] = current === 'spicy' ? 'tasty' : 'spicy';
            updateHintsOnInvertFirst(gameState, actorKey);
            soundEngine.playItemUse();
            showStageFx('🧂 偷偷撒入整人調料粉！', 'info');
            setDirectorMessage(`${actor.name}對第 1 顆撒了整人調料粉，屬性已暗中反轉！`);
            break;
        }

        case 'director_cue': {
            let targetIdx = 0;
            if (gameState.queue.length > 1) {
                const unknownCandidates = [];
                const allCandidates = [];
                for (let idx = 1; idx < gameState.queue.length; idx++) {
                    allCandidates.push(idx);
                    if (actor.hints[idx] === undefined) {
                        unknownCandidates.push(idx);
                    }
                }
                const pool = unknownCandidates.length > 0 ? unknownCandidates : allCandidates;
                targetIdx = pool[randInt(0, pool.length - 1)];
            }
            const targetDish = gameState.queue[targetIdx];
            actor.hints[targetIdx] = targetDish;
            soundEngine.playItemUse();

            if (actorKey === 'player') {
                const label = targetDish === 'spicy' ? '🔥 超辣' : '🧀 美味';
                showStageFx(`📱 第 #${targetIdx + 1} 顆是 ${label}！`, targetDish === 'spicy' ? 'spicy' : 'tasty');
                setDirectorMessage(`導播暗號卡密報：盤面第 ${targetIdx + 1} 顆料理是【${label}】！`);
            } else {
                showStageFx('📱 對手收到導播暗號！', 'info');
                setDirectorMessage(`${actor.name}查看了導播暗號卡，記下了某一顆料理的情報。`);
            }
            break;
        }

        case 'shuffle_plate': {
            gameState.queue = shuffleArray(gameState.queue);
            clearAllHints(gameState);
            dom.turntableStage.classList.add('is-spinning');
            soundEngine.playWheelSpin();
            showStageFx('🎰 轉盤大洗牌！', 'info');
            setDirectorMessage(`${actor.name}轉動中央轉盤，剩餘料理順序已全部重新洗牌！`);
            renderCurrent();
            await wait(680);
            dom.turntableStage.classList.remove('is-spinning');
            break;
        }
    }

    renderCurrent();
    await wait(700);
    if (!gameState || gameState.phase !== 'playing') return;

    if (triggeredPlateCheck) {
        // 若攝影師吃掉最後一顆料理，直接走共通檢查流程（保持原本行動權）
        await handlePostConsumptionFlow(actorKey);
        return;
    }

    gameState.isAnimating = false;
    renderCurrent();
    tryAutoSave();

    if (gameState.turn === 'ai') {
        scheduleAiTurn();
    }
}

/**
 * 排程 AI 下一步行動
 */
function scheduleAiTurn() {
    clearPendingAiTimer();
    if (!gameState || gameState.phase !== 'playing' || gameState.turn !== 'ai') return;

    aiTimeoutId = setTimeout(async () => {
        if (!gameState || gameState.phase !== 'playing' || gameState.turn !== 'ai' || gameState.isAnimating) {
            return;
        }
        const decision = decideAiAction(gameState);
        if (decision.type === 'item') {
            await executeItemUse('ai', decision.itemIndex, decision.stealIndex ?? null);
        } else if (decision.type === 'eatSelf') {
            await resolveEatAction('ai', 'eatSelf');
        } else {
            await resolveEatAction('ai', 'feedOpponent');
        }
    }, 850);
}

// ================= 玩家互動事件處理 =================

function handlePlayerItemClick(itemIndex) {
    if (!gameState || gameState.phase !== 'playing' || gameState.isAnimating || gameState.turn !== 'player') {
        return;
    }
    const itemId = gameState.player.items[itemIndex];
    if (!itemId || !canUseItem(gameState, 'player', itemId)) return;

    soundEngine.playClick();

    if (itemId === 'chopsticks') {
        openChopsticksModal(gameState, (stealIndex) => {
            executeItemUse('player', itemIndex, stealIndex);
        });
        return;
    }

    executeItemUse('player', itemIndex);
}

async function handleNewGame() {
    tryLockPortraitOrientation();
    clearSavedGameState();
    gameState = createInitialGameState();
    showGameScreen();

    try {
        soundEngine.init();
        soundEngine.playClick();
        soundEngine.startBgm();
    } catch {
        // 忽略行動瀏覽器音訊解鎖例外
    }

    await startNewPlate('🎬 新企劃開拍！');
}

function handleContinueGame() {
    const saved = loadSavedGameState();
    if (!saved) {
        refreshHomeMenu();
        return;
    }
    tryLockPortraitOrientation();

    gameState = saved;
    gameState.isAnimating = false;
    showGameScreen();

    try {
        soundEngine.init();
        soundEngine.playClick();
        soundEngine.startBgm();
        syncBgmTension();
    } catch {
        // 忽略行動瀏覽器音訊解鎖例外
    }

    setDirectorMessage(`歡迎回到現場！目前 Round ${gameState.round} 第 ${gameState.plateCount} 盤，輪到你操作。`);
    renderCurrent();

    if (gameState.turn === 'ai') {
        scheduleAiTurn();
    }
}

async function shareContent({ title, text, toastSuccess }) {
    if (navigator.share) {
        try {
            await navigator.share({
                title,
                text,
                url: GAME_URL,
            });
            return;
        } catch (err) {
            if (err && err.name === 'AbortError') return;
        }
    }

    const fullCopyText = `${text}\n${GAME_URL}`;
    try {
        await navigator.clipboard.writeText(fullCopyText);
        showToast(toastSuccess);
    } catch {
        const input = document.createElement('textarea');
        input.value = fullCopyText;
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        input.remove();
        showToast(toastSuccess);
    }
}

async function handleShareGame() {
    soundEngine.playClick();
    await shareContent({
        title: '《地獄辣度挑戰企劃》網頁遊戲',
        text: '🔥 來挑戰《地獄辣度挑戰企劃》！明牌算機率 × 連擊衝流量 × 9 種整人拍片道具，看誰才是真正的《耐辣王》！',
        toastSuccess: '✅ 已複製遊戲推薦文案與連結！',
    });
}

async function handleShareResult() {
    soundEngine.playClick();
    if (!lastResultSummary) {
        await handleShareGame();
        return;
    }

    const r = lastResultSummary;
    const headline = r.isTie
        ? '🤝 我在《地獄辣度挑戰企劃》跟對手殺到觀看數完全平手！'
        : r.isWin
            ? '🏆 我在《地獄辣度挑戰企劃》奪下本集【耐辣王】稱號！'
            : '🌶️ 我在《地獄辣度挑戰企劃》被魔鬼辣逼到噴火，誰來幫我報仇！';

    const recordLine = r.isNewRecord ? '✨ 剛剛還刷新了個人最高觀看數紀錄！\n' : '';
    const koLine = r.koBonusViews > 0 ? ` ｜ 🏆 KO耐辣加分 +${formatViews(r.koBonusViews)}` : '';
    const inviteLine = r.isWin
        ? '你敢來挑戰我的觀看數紀錄嗎？👇'
        : '這局真的太刺激了，快來試試你撐不撐得過魔鬼辣漢堡！👇';

    const resultText =
        `${headline}\n` +
        `📺 本集總觀看數：${formatViews(r.playerViews)}（對手 ${formatViews(r.aiViews)}）\n` +
        recordLine +
        `🔥 最高連擊 ${r.maxComboMult}x ｜ 😈 整人成功 ${r.spicyFedCount} 次 ｜ 😋 美味 ${r.tastyEaten} 顆${koLine}\n` +
        inviteLine;

    await shareContent({
        title: '《地獄辣度挑戰企劃》本集戰績分享',
        text: resultText,
        toastSuccess: '✅ 已複製戰績文案與連結，快傳給朋友炫耀吧！',
    });
}

function bindEvents() {
    dom.btnNewGame?.addEventListener('click', handleNewGame);
    dom.btnContinueGame?.addEventListener('click', handleContinueGame);

    dom.btnMultiplayer?.addEventListener('click', () => {
        soundEngine.init();
        soundEngine.playClick();
        showToast('🔒 連線拍片功能籌備中！');
    });

    dom.btnTutorialSettings?.addEventListener('click', () => {
        soundEngine.init();
        soundEngine.playClick();
        openSettingsModal('tutorial');
    });

    dom.btnIngameSettings?.addEventListener('click', () => {
        soundEngine.init();
        soundEngine.playClick();
        openSettingsModal('settings');
    });

    dom.btnBackHome?.addEventListener('click', () => {
        soundEngine.playClick();
        clearPendingAiTimer();
        tryAutoSave();
        gameState = null;
        soundEngine.setTenseMode(false);
        showHomeScreen();
    });

    dom.btnEatSelf?.addEventListener('click', () => {
        if (!gameState || gameState.isAnimating || gameState.turn !== 'player') return;
        soundEngine.playClick();
        resolveEatAction('player', 'eatSelf');
    });

    dom.btnFeedOpponent?.addEventListener('click', () => {
        if (!gameState || gameState.isAnimating || gameState.turn !== 'player') return;
        soundEngine.playClick();
        resolveEatAction('player', 'feedOpponent');
    });

    // Modal 控制
    dom.btnCloseSettings?.addEventListener('click', () => {
        soundEngine.playClick();
        closeSettingsModal();
    });

    dom.tabBtnTutorial?.addEventListener('click', () => {
        soundEngine.playClick();
        switchSettingsTab('tutorial');
    });

    dom.tabBtnSettings?.addEventListener('click', () => {
        soundEngine.playClick();
        switchSettingsTab('settings');
    });

    dom.btnCancelChopsticks?.addEventListener('click', () => {
        soundEngine.playClick();
        closeChopsticksModal();
    });

    dom.btnResultReplay?.addEventListener('click', handleNewGame);
    dom.btnResultShare?.addEventListener('click', handleShareResult);
    dom.btnResultHome?.addEventListener('click', () => {
        soundEngine.playClick();
        gameState = null;
        showHomeScreen();
    });

    // 點擊彈窗背景關閉（僅設定與神筷視窗允許背景關閉）
    dom.modalSettings?.addEventListener('click', (e) => {
        if (e.target === dom.modalSettings) closeSettingsModal();
    });
    dom.modalChopsticks?.addEventListener('click', (e) => {
        if (e.target === dom.modalChopsticks) closeChopsticksModal();
    });

    // 音量滑桿與靜音開關
    dom.sliderBgm?.addEventListener('input', (e) => {
        const vol = Number(e.target.value) / 100;
        soundEngine.updateSettings({ bgmVolume: vol });
        syncSettingsModalUI(soundEngine.getSettings());
    });

    dom.sliderSfx?.addEventListener('input', (e) => {
        const vol = Number(e.target.value) / 100;
        soundEngine.updateSettings({ sfxVolume: vol });
        syncSettingsModalUI(soundEngine.getSettings());
    });

    // 拉動 SFX 滑桿放開時播放測試音效
    dom.sliderSfx?.addEventListener('change', () => {
        soundEngine.playScoreTick();
    });

    dom.btnMuteBgm?.addEventListener('click', () => {
        const cur = soundEngine.getSettings();
        soundEngine.updateSettings({ bgmMuted: !cur.bgmMuted });
        syncSettingsModalUI(soundEngine.getSettings());
    });

    dom.btnMuteSfx?.addEventListener('click', () => {
        const cur = soundEngine.getSettings();
        soundEngine.updateSettings({ sfxMuted: !cur.sfxMuted });
        syncSettingsModalUI(soundEngine.getSettings());
        if (cur.sfxMuted) {
            soundEngine.playScoreTick();
        }
    });

    dom.btnShareGame?.addEventListener('click', handleShareGame);
    dom.btnInstallPwa?.addEventListener('click', handleInstallPwa);
}

function bootstrap() {
    try {
        setupPwa();
        renderTutorialItemsCatalog();
        syncSettingsModalUI(soundEngine.getSettings());
        bindEvents();
        showHomeScreen();
    } catch (err) {
        console.error('初始化遊戲失敗:', err);
        showToast('⚠️ 畫面初始化異常，請重新整理頁面');
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
} else {
    bootstrap();
}
