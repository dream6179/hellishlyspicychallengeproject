import {
    GAME_URL,
    ITEM_DEFS,
    KO_HP_BONUS_PER_POINT,
    MAX_PLATES_PER_ROUND,
    ROUND_CONFIGS,
    getComboMultiplier,
} from './constants.js?v=20261211l';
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
} from './state.js?v=20261211l';
import { soundEngine } from './audio.js?v=20261211l';
import { decideAiAction } from './ai.js?v=20261211l';
import {
    MultiplayerClient,
    generateRoomCode,
    getRandomNickname,
    getSavedNickname,
    isValidRoomCode,
} from './multiplayer.js?v=20261211l';
import {
    closeChopsticksModal,
    closeMultiplayerModal,
    closeSettingsModal,
    dom,
    formatViews,
    hideMpDisconnectBanner,
    hideMpTurnTimer,
    openChopsticksModal,
    openMultiplayerModal,
    openSettingsModal,
    refreshHomeMenu,
    renderGame,
    renderTutorialItemsCatalog,
    setDirectorMessage,
    setMpLobbyError,
    showGameScreen,
    showHomeScreen,
    showMpJoinPanel,
    showMpWaitingPanel,
    showResultScreen,
    showStageFx,
    showToast,
    switchSettingsTab,
    syncSettingsModalUI,
    updateMpDisconnectBanner,
    updateMpTurnTimer,
    updateRematchUI,
} from './ui.js?v=20261211l';

let gameMode = 'single'; // 'single' | 'multiplayer'
let gameState = null;
let aiTimeoutId = null;
let lastResultSummary = null;
let deferredInstallPrompt = null;

// 多人模式執行期狀態
let mpClient = null;
let mpRoomCode = '';
let mpTurnDeadline = null;
let mpDisconnectDeadline = null;
let mpTimerIntervalId = null;
let mpEventChain = Promise.resolve();
let mpSessionEpoch = 0;

function markPwaInstalledUI() {
    if (!dom.btnInstallPwa) return;
    dom.btnInstallPwa.textContent = '✅ 已安裝為獨立 App';
    dom.btnInstallPwa.disabled = true;
}

function setupPwa() {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').catch(() => {});
    }

    const isStandalone =
        window.matchMedia?.('(display-mode: standalone)')?.matches ||
        window.navigator?.standalone === true;
    if (isStandalone) {
        markPwaInstalledUI();
    }

    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredInstallPrompt = e;
        if (dom.btnInstallPwa) {
            dom.btnInstallPwa.disabled = false;
            dom.btnInstallPwa.textContent = '📲 安裝為 App (PWA)';
        }
    });

    window.addEventListener('appinstalled', () => {
        deferredInstallPrompt = null;
        markPwaInstalledUI();
        showToast('🎉 已成功安裝《地獄辣度挑戰企劃》到主畫面！');
    });
}

async function handleInstallPwa() {
    soundEngine.playClick();
    if (!deferredInstallPrompt) {
        const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
        const hint = isIos
            ? '請點擊 Safari 下方「分享」圖示 → 選擇「加入主畫面」即可安裝！'
            : '請點擊瀏覽器右上角選單 → 選擇「加入主畫面 / 安裝應用程式」即可安裝！';
        showToast(hint, 3800);
        return;
    }
    try {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') {
            markPwaInstalledUI();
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
    renderGame(gameState, handlePlayerItemClick, false, mpRoomCode);
}

/**
 * 執行自動存檔（僅限單人模式，且於玩家可自由操作、未凍結且無動畫鎖時觸發）
 */
function tryAutoSave() {
    if (gameMode !== 'single' || !gameState) return;
    if (
        gameState.phase === 'playing' &&
        !gameState.isAnimating &&
        gameState.turn === 'player' &&
        !gameState.player.isFrozen
    ) {
        saveGameState(gameState);
    }
}

function stopMpTimers() {
    if (mpTimerIntervalId) {
        clearInterval(mpTimerIntervalId);
        mpTimerIntervalId = null;
    }
    mpTurnDeadline = null;
    mpDisconnectDeadline = null;
    hideMpTurnTimer();
    hideMpDisconnectBanner();
}

function startMpTimerLoop() {
    if (mpTimerIntervalId) clearInterval(mpTimerIntervalId);
    mpTimerIntervalId = setInterval(() => {
        if (gameMode !== 'multiplayer' || !gameState || gameState.phase !== 'playing') {
            stopMpTimers();
            return;
        }
        const now = Date.now();
        if (mpDisconnectDeadline) {
            hideMpTurnTimer();
            const left = (mpDisconnectDeadline - now) / 1000;
            updateMpDisconnectBanner(left);
            return;
        }
        hideMpDisconnectBanner();
        if (mpTurnDeadline) {
            const left = (mpTurnDeadline - now) / 1000;
            updateMpTurnTimer(left, gameState.turn === 'player', 40);
        } else {
            hideMpTurnTimer();
        }
    }, 250);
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
        isMultiplayer: false,
        opponentName: gameState.ai.name,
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
        isMultiplayer: false,
    });
}

/**
 * 多人模式終局結算（絕不覆寫單人存檔與單人最高觀看數）
 */
function finishMultiplayerGame(finalState) {
    stopMpTimers();
    gameState = finalState;
    gameState.phase = 'ended';
    gameState.isAnimating = false;
    soundEngine.setTenseMode(false);

    const isTie = finalState.winner === 'tie';
    const isWin = finalState.winner === 'player';
    soundEngine.playFanfare(isWin || isTie);

    lastResultSummary = {
        isMultiplayer: true,
        opponentName: finalState.ai.name,
        isWin,
        isTie,
        isNewRecord: false,
        playerViews: finalState.player.views,
        aiViews: finalState.ai.views,
        maxComboMult: getComboMultiplier(finalState.player.maxCombo || 0).toFixed(1),
        spicyFedCount: finalState.player.spicyFedCount || 0,
        tastyEaten: finalState.player.tastyEaten || 0,
        koBonusViews: finalState.player.koBonusViews || 0,
    };

    renderCurrent();
    showResultScreen({
        state: finalState,
        isWin,
        isTie,
        reason: finalState.winReason || '對局結束！',
        isNewRecord: false,
        isMultiplayer: true,
    });
}

/**
 * 依序播放多人伺服器回傳的事件動畫，完成後套用最新遮罩 state 並解除操作鎖
 */
function enqueueMultiplayerEvents(events, nextState, turnDeadline, isReconnect = false) {
    const epoch = mpSessionEpoch;
    mpEventChain = mpEventChain.then(async () => {
        if (gameMode !== 'multiplayer' || epoch !== mpSessionEpoch) return;

        // 重連直接瞬間同步最新狀態
        if (isReconnect) {
            gameState = nextState;
            gameState.isAnimating = false;
            syncBgmTension();
            showGameScreen();
            renderCurrent();
            mpTurnDeadline = turnDeadline;
            startMpTimerLoop();
            setDirectorMessage('已重新連線並同步最新戰況！');
            return;
        }

        if (!gameState) {
            gameState = nextState;
        }
        gameState.isAnimating = true;
        renderCurrent();

        const actorLabel = (key) => (key === 'player' ? nextState.player.name : nextState.ai.name);
        const oppLabel = (key) => (key === 'player' ? nextState.ai.name : nextState.player.name);

        for (const ev of events || []) {
            if (gameMode !== 'multiplayer' || epoch !== mpSessionEpoch) return;

            switch (ev.kind) {
                case 'ITEM_STOLEN': {
                    const def = ITEM_DEFS[ev.stolenItemId];
                    soundEngine.playItemUse();
                    showToast(`🥢 ${actorLabel(ev.actor)}偷走了對手的【${def?.name || '道具'}】並立即發動！`);
                    await wait(650);
                    break;
                }

                case 'ITEM_USED': {
                    const actorName = actorLabel(ev.actor);
                    const isSelf = ev.actor === 'player';
                    if (ev.itemId === 'spoon') {
                        soundEngine.playItemUse();
                        if (isSelf && ev.secretDish) {
                            const lbl = ev.secretDish === 'spicy' ? '🔥 超辣料理' : '🧀 美味料理';
                            showStageFx(`🥄 第 1 顆是：${lbl}`, ev.secretDish === 'spicy' ? 'spicy' : 'tasty');
                            setDirectorMessage(`你用偷聞小湯匙偷看第 1 顆：確認是【${lbl}】！`);
                        } else {
                            showStageFx(`🥄 ${actorName}偷聞了第 1 顆…`, 'info');
                            setDirectorMessage(`${actorName}使用了偷聞小湯匙查看第 1 顆料理！`);
                        }
                    } else if (ev.itemId === 'cameraman') {
                        const isSpicy = ev.revealedDish === 'spicy';
                        if (isSpicy) soundEngine.playSpicyAlarm();
                        else soundEngine.playCrunchTasty();
                        const lbl = isSpicy ? '🔥 超辣料理' : '🧀 美味料理';
                        showStageFx(`🎥 攝影師吃掉 ${lbl}！(+200)`, isSpicy ? 'spicy' : 'tasty');
                        setDirectorMessage(`${actorName}把第 1 顆塞給攝影師吃，結果是【${lbl}】！觀看數 +200。`);
                    } else if (ev.itemId === 'shaved_ice') {
                        soundEngine.playFreezeDing();
                        showStageFx(`🍧 ${oppLabel(ev.actor)} 被凍結下回合！`, 'info');
                        setDirectorMessage(`${actorName}端出巨無霸挫冰！${oppLabel(ev.actor)}下回合將跳過。`);
                    } else if (ev.itemId === 'chili_oil') {
                        soundEngine.playItemUse();
                        showStageFx('🌶️ 辣度加倍！本顆 2x 傷害！', 'spicy');
                        setDirectorMessage(`${actorName}淋上隱藏版辣油！本顆若為超辣造成 2 點傷害！`);
                    } else if (ev.itemId === 'sponsor_milk') {
                        soundEngine.playMilkGulp();
                        showStageFx('🥛 喝鮮奶解辣！耐辣 +1', 'tasty');
                        setDirectorMessage(`${actorName}喝下贊助商鮮奶，回復 1 點耐辣值！`);
                    } else if (ev.itemId === 'magic_powder') {
                        soundEngine.playItemUse();
                        showStageFx('🧂 偷偷撒入整人調料粉！', 'info');
                        setDirectorMessage(`${actorName}對第 1 顆撒了整人調料粉，屬性已暗中反轉！`);
                    } else if (ev.itemId === 'director_cue') {
                        soundEngine.playItemUse();
                        if (isSelf && ev.secretDish !== undefined) {
                            const lbl = ev.secretDish === 'spicy' ? '🔥 超辣' : '🧀 美味';
                            showStageFx(`📱 第 #${ev.secretIndex + 1} 顆是 ${lbl}！`, ev.secretDish === 'spicy' ? 'spicy' : 'tasty');
                            setDirectorMessage(`導播暗號卡密報：盤面第 ${ev.secretIndex + 1} 顆是【${lbl}】！`);
                        } else {
                            showStageFx(`📱 ${actorName}收到導播暗號！`, 'info');
                            setDirectorMessage(`${actorName}查看了導播暗號卡，記下了某顆料理情報。`);
                        }
                    } else if (ev.itemId === 'shuffle_plate') {
                        dom.turntableStage.classList.add('is-spinning');
                        soundEngine.playWheelSpin();
                        showStageFx('🎰 轉盤大洗牌！', 'info');
                        setDirectorMessage(`${actorName}轉動中央轉盤，剩餘料理重新洗牌！`);
                        await wait(680);
                        dom.turntableStage.classList.remove('is-spinning');
                        break;
                    }
                    await wait(700);
                    break;
                }

                case 'DISH_EATEN': {
                    const actorName = actorLabel(ev.actor);
                    const oppName = oppLabel(ev.actor);
                    const timeoutPrefix = ev.isAutoTimeout ? '⏱️ 回合超時！' : '';
                    if (ev.mode === 'eatSelf') {
                        if (ev.dish === 'tasty') {
                            soundEngine.playCrunchTasty();
                            setTimeout(() => soundEngine.playScoreTick(), 180);
                            showStageFx(
                                `😋 美味！+${formatViews(ev.gainedViews)} (${getComboMultiplier(ev.newCombo).toFixed(1)}x)`,
                                'tasty'
                            );
                            setDirectorMessage(`${timeoutPrefix}${actorName}吃下美味料理，觀看數 +${formatViews(ev.gainedViews)}，換邊！`);
                        } else {
                            soundEngine.playSpicyAlarm();
                            showStageFx(`🔥 噴火啦！-${ev.dmg} 耐辣 (+300)`, 'spicy');
                            setDirectorMessage(`${timeoutPrefix}${actorName}吃到超辣扣 ${ev.dmg} 點耐辣！獲得 300 效果獎。`);
                        }
                    } else {
                        if (ev.dish === 'spicy') {
                            if (ev.actor === 'player') soundEngine.playPrankSuccess();
                            else soundEngine.playSpicyAlarm();
                            showStageFx(`😈 整人成功！-${ev.dmg} 耐辣 (+${formatViews(ev.gainedViews)})`, 'tasty');
                            setDirectorMessage(`${actorName}成功請${oppName}吃超辣！觀看數狂飆 +${formatViews(ev.gainedViews)}！`);
                        } else {
                            soundEngine.playCrunchTasty();
                            showStageFx('😅 安全過關！對手吃到美味', 'info');
                            setDirectorMessage(`${actorName}請客失敗，${oppName}安全吃下美味料理！`);
                        }
                    }
                    await wait(900);
                    break;
                }

                case 'NO_WATER_BAN': {
                    soundEngine.setTenseMode(true);
                    soundEngine.playWarningBan();
                    showToast('🚫 導播舉牌：「乾爹鮮奶喝完了！」全場禁水令生效，雙方鮮奶永久失效！', 3400);
                    await wait(700);
                    break;
                }

                case 'KO_BONUS': {
                    soundEngine.playScoreTick();
                    showStageFx(
                        `🏆 KO 加分！剩餘 ${ev.remainingHp} 耐辣 +${formatViews(ev.koBonus)}`,
                        ev.survivor === 'player' ? 'tasty' : 'info'
                    );
                    showToast(
                        `🔥 ${actorLabel(ev.survivor)}擊倒對手！剩餘 ${ev.remainingHp} 點耐辣額外 +${formatViews(ev.koBonus)} 觀看數！`,
                        2800
                    );
                    await wait(900);
                    break;
                }

                case 'ROUND_CHANGE': {
                    showStageFx(`進入 Round ${ev.round} · ${ev.dishName}！`, 'info');
                    setDirectorMessage(`${ev.reason} 即將進入 Round ${ev.round}【${ev.dishName}】！`);
                    await wait(1200);
                    break;
                }

                case 'NEW_PLATE': {
                    const previewQueue = [
                        ...Array(ev.spicyCount).fill('spicy'),
                        ...Array(ev.tastyCount).fill('tasty'),
                    ];
                    const previewState = {
                        ...nextState,
                        round: ev.round,
                        plateCount: ev.plateCount,
                        queue: previewQueue,
                        isAnimating: true,
                    };
                    setDirectorMessage(
                        `Round ${ev.round} 第 ${ev.plateCount} 盤【${ev.dishName}】明牌公開：${ev.spicyCount} 顆超辣、${ev.tastyCount} 顆美味！`
                    );
                    dom.clocheCover.classList.add('hidden');
                    renderGame(previewState, handlePlayerItemClick, true, mpRoomCode);
                    await wait(2000);
                    if (gameMode !== 'multiplayer' || epoch !== mpSessionEpoch) return;

                    dom.clocheLabel.textContent = '蓋上餐蓋旋轉洗牌中...';
                    dom.clocheCover.classList.remove('hidden');
                    dom.turntableStage.classList.add('is-spinning');
                    soundEngine.playWheelSpin();
                    renderGame({ ...nextState, isAnimating: true }, handlePlayerItemClick, false, mpRoomCode);
                    await wait(700);
                    if (gameMode !== 'multiplayer' || epoch !== mpSessionEpoch) return;

                    dom.turntableStage.classList.remove('is-spinning');
                    dom.clocheCover.classList.add('hidden');
                    break;
                }

                case 'FREEZE_SKIP': {
                    soundEngine.playFreezeDing();
                    showStageFx(`❄️ ${actorLabel(ev.target)} Brain Freeze 跳過回合！`, 'info');
                    setDirectorMessage(`${actorLabel(ev.target)}觸發 Brain Freeze 凍結，跳過本回合並解除！`);
                    await wait(850);
                    break;
                }

                case 'GAME_OVER': {
                    finishMultiplayerGame(nextState);
                    return;
                }
            }
        }

        if (gameMode !== 'multiplayer' || epoch !== mpSessionEpoch) return;
        if (nextState.phase === 'ended') {
            finishMultiplayerGame(nextState);
            return;
        }

        gameState = nextState;
        gameState.isAnimating = false;
        syncBgmTension();
        setDirectorMessage(
            gameState.turn === 'player'
                ? '輪到你的回合！可使用道具，或決定自己先吃／請對手吃。'
                : `輪到 ${gameState.ai.name} 思考下一步...`
        );
        renderCurrent();
        mpTurnDeadline = turnDeadline;
        startMpTimerLoop();
    });
}

function ensureMpClient() {
    if (mpClient) return mpClient;
    mpClient = new MultiplayerClient({
        onConnectionChange(status) {
            if (status === 'connecting') {
                dom.btnMpConnect.disabled = true;
                setMpLobbyError('');
            } else if (status === 'reconnecting') {
                showToast('📡 訊號波動，正在嘗試重新連線...', 2200);
            } else if (status === 'disconnected') {
                dom.btnMpConnect.disabled = false;
            }
        },
        onWaiting(msg) {
            mpRoomCode = msg.roomCode;
            showMpWaitingPanel(msg.roomCode);
        },
        onMatchStart(msg) {
            mpSessionEpoch += 1;
            mpEventChain = Promise.resolve();
            mpRoomCode = msg.roomCode;
            gameMode = 'multiplayer';
            gameState = null;
            mpDisconnectDeadline = null;
            hideMpDisconnectBanner();
            closeMultiplayerModal();
            showGameScreen();

            try {
                soundEngine.init();
                soundEngine.startBgm();
            } catch {
                // ignore
            }

            enqueueMultiplayerEvents(msg.events, msg.state, msg.turnDeadline, Boolean(msg.isReconnect));
        },
        onActionResult(msg) {
            if (gameMode !== 'multiplayer') return;
            mpDisconnectDeadline = null;
            hideMpDisconnectBanner();
            enqueueMultiplayerEvents(msg.events, msg.state, msg.turnDeadline, false);
        },
        onOpponentDisconnected(msg) {
            if (gameMode !== 'multiplayer') return;
            mpTurnDeadline = null;
            mpDisconnectDeadline = msg.deadline || Date.now() + 30_000;
            startMpTimerLoop();
            showToast('⚠️ 對手訊號中斷，等待重連（30 秒）...', 3000);
        },
        onOpponentReconnected(msg) {
            if (gameMode !== 'multiplayer') return;
            mpDisconnectDeadline = null;
            hideMpDisconnectBanner();
            if (msg.state) {
                gameState = msg.state;
                gameState.isAnimating = false;
                renderCurrent();
            }
            mpTurnDeadline = msg.turnDeadline;
            startMpTimerLoop();
            showToast('✅ 對手已重新連線，繼續拍片！');
        },
        onOpponentLeft(msg) {
            if (gameMode !== 'multiplayer') return;
            showToast(`🚪 ${msg.message || '對手已離開房間'}`);
            if (gameState && gameState.phase === 'ended') {
                updateRematchUI({ selfReady: false, opponentReady: false, opponentConnected: false });
            }
        },
        onRematchStatus(msg) {
            updateRematchUI(msg);
        },
        onError(err) {
            dom.btnMpConnect.disabled = false;
            const message = err?.message || '多人連線發生錯誤';
            if (!dom.modalMultiplayer.classList.contains('hidden')) {
                setMpLobbyError(message);
                showMpJoinPanel();
            } else {
                showToast(`⚠️ ${message}`, 3200);
                if (gameState && gameMode === 'multiplayer' && gameState.phase === 'playing') {
                    gameState.isAnimating = false;
                    renderCurrent();
                }
            }
        },
    });
    return mpClient;
}

function exitMultiplayerSession() {
    mpSessionEpoch += 1;
    mpEventChain = Promise.resolve();
    stopMpTimers();
    if (mpClient) {
        mpClient.leave();
    }
    mpRoomCode = '';
    gameMode = 'single';
    gameState = null;
    soundEngine.setTenseMode(false);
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
            if (gameMode === 'multiplayer') {
                gameState.isAnimating = true;
                renderCurrent();
                mpClient?.sendUseItem(itemIndex, stealIndex);
            } else {
                executeItemUse('player', itemIndex, stealIndex);
            }
        });
        return;
    }

    if (gameMode === 'multiplayer') {
        gameState.isAnimating = true;
        renderCurrent();
        mpClient?.sendUseItem(itemIndex);
        return;
    }

    executeItemUse('player', itemIndex);
}

async function handleNewGame() {
    exitMultiplayerSession();
    gameMode = 'single';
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
    exitMultiplayerSession();
    gameMode = 'single';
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
    const vsLabel = r.isMultiplayer ? `${r.opponentName}` : '對手';
    const headline = r.isTie
        ? `🤝 我在《地獄辣度挑戰企劃》跟${vsLabel}殺到觀看數完全平手！`
        : r.isWin
            ? `🏆 我在《地獄辣度挑戰企劃》擊敗${vsLabel}，奪下本集【耐辣王】稱號！`
            : `🌶️ 我在《地獄辣度挑戰企劃》被魔鬼辣逼到噴火，誰來幫我報仇！`;

    const recordLine = r.isNewRecord ? '✨ 剛剛還刷新了個人最高觀看數紀錄！\n' : '';
    const koLine = r.koBonusViews > 0 ? ` ｜ 🏆 KO耐辣加分 +${formatViews(r.koBonusViews)}` : '';
    const inviteLine = r.isWin
        ? '你敢來挑戰我的觀看數紀錄嗎？👇'
        : '這局真的太刺激了，快來試試你撐不撐得過魔鬼辣漢堡！👇';

    const resultText =
        `${headline}\n` +
        `📺 本集總觀看數：${formatViews(r.playerViews)}（${vsLabel} ${formatViews(r.aiViews)}）\n` +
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
        if (!dom.mpNicknameInput.value) {
            dom.mpNicknameInput.value = getSavedNickname() || getRandomNickname();
        }
        setMpLobbyError('');
        showMpJoinPanel();
        openMultiplayerModal();
    });

    // 多人大廳按鈕事件
    dom.btnCloseMp?.addEventListener('click', () => {
        soundEngine.playClick();
        if (!dom.mpWaitingPanel.classList.contains('hidden')) {
            mpClient?.leave();
        }
        closeMultiplayerModal();
    });

    dom.btnMpRandomName?.addEventListener('click', () => {
        soundEngine.playClick();
        dom.mpNicknameInput.value = getRandomNickname();
    });

    dom.btnMpRandomRoom?.addEventListener('click', () => {
        soundEngine.playClick();
        dom.mpRoomInput.value = generateRoomCode();
        setMpLobbyError('');
    });

    dom.mpRoomInput?.addEventListener('input', (e) => {
        e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
    });

    dom.btnMpConnect?.addEventListener('click', () => {
        tryLockPortraitOrientation();
        soundEngine.init();
        soundEngine.playClick();
        const code = dom.mpRoomInput.value.trim();
        const nick = dom.mpNicknameInput.value.trim() || getRandomNickname();
        if (!isValidRoomCode(code)) {
            setMpLobbyError('請輸入 4～6 位純數字房號（例如 8848）！');
            return;
        }
        setMpLobbyError('');
        const client = ensureMpClient();
        client.connect(code, nick);
    });

    dom.btnMpCopyCode?.addEventListener('click', async () => {
        soundEngine.playClick();
        try {
            await navigator.clipboard.writeText(mpRoomCode);
            showToast(`📋 已複製房號：${mpRoomCode}`);
        } catch {
            showToast(`房號：${mpRoomCode}`);
        }
    });

    dom.btnMpCopyLink?.addEventListener('click', async () => {
        soundEngine.playClick();
        const inviteUrl = `${GAME_URL}/?room=${encodeURIComponent(mpRoomCode)}`;
        const text = `🌶️ 來跟我雙人即時對戰《地獄辣度挑戰企劃》！房號：${mpRoomCode}\n${inviteUrl}`;
        if (navigator.share) {
            try {
                await navigator.share({
                    title: '《地獄辣度挑戰企劃》雙人邀請',
                    text: `來跟我即時對決！輸入房號 ${mpRoomCode} 立即開拍！`,
                    url: inviteUrl,
                });
                return;
            } catch (err) {
                if (err && err.name === 'AbortError') return;
            }
        }
        try {
            await navigator.clipboard.writeText(text);
            showToast('✅ 已複製邀請連結！');
        } catch {
            showToast(`邀請網址：${inviteUrl}`);
        }
    });

    dom.btnMpCancelWait?.addEventListener('click', () => {
        soundEngine.playClick();
        mpClient?.leave();
        showMpJoinPanel();
        closeMultiplayerModal();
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
        if (gameMode === 'multiplayer') {
            exitMultiplayerSession();
        } else {
            tryAutoSave();
            gameState = null;
            soundEngine.setTenseMode(false);
        }
        showHomeScreen();
    });

    dom.btnEatSelf?.addEventListener('click', () => {
        if (!gameState || gameState.isAnimating || gameState.turn !== 'player') return;
        soundEngine.playClick();
        if (gameMode === 'multiplayer') {
            gameState.isAnimating = true;
            renderCurrent();
            mpClient?.sendEat('eatSelf');
            return;
        }
        resolveEatAction('player', 'eatSelf');
    });

    dom.btnFeedOpponent?.addEventListener('click', () => {
        if (!gameState || gameState.isAnimating || gameState.turn !== 'player') return;
        soundEngine.playClick();
        if (gameMode === 'multiplayer') {
            gameState.isAnimating = true;
            renderCurrent();
            mpClient?.sendEat('feedOpponent');
            return;
        }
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

    dom.tabBtnAbout?.addEventListener('click', () => {
        soundEngine.playClick();
        switchSettingsTab('about');
    });

    dom.btnCancelChopsticks?.addEventListener('click', () => {
        soundEngine.playClick();
        closeChopsticksModal();
    });

    dom.btnResultReplay?.addEventListener('click', () => {
        if (gameMode === 'multiplayer') {
            soundEngine.playClick();
            mpClient?.sendRematch();
            updateRematchUI({ selfReady: true, opponentReady: false, opponentConnected: true });
            return;
        }
        handleNewGame();
    });
    dom.btnResultShare?.addEventListener('click', handleShareResult);
    dom.btnResultHome?.addEventListener('click', () => {
        soundEngine.playClick();
        if (gameMode === 'multiplayer') {
            exitMultiplayerSession();
        } else {
            gameState = null;
        }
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

        // 若網址帶有 ?room=xxxx 邀請參數，自動預填並開啟多人大廳
        const roomParam = new URLSearchParams(window.location.search).get('room');
        if (roomParam && isValidRoomCode(roomParam)) {
            dom.mpNicknameInput.value = getSavedNickname() || getRandomNickname();
            dom.mpRoomInput.value = roomParam;
            setMpLobbyError('');
            showMpJoinPanel();
            openMultiplayerModal();
        }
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
