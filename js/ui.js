import {
    ITEM_DEFS,
    MAX_ITEMS,
    MAX_PLATES_PER_ROUND,
    ROUND_CONFIGS,
    getComboMultiplier,
} from './constants.js?v=20261211k';
import {
    canUseItem,
    getHighScore,
    getStealableIndices,
    loadSavedGameState,
} from './state.js?v=20261211k';

export const dom = {
    homeScreen: document.getElementById('home-screen'),
    gameScreen: document.getElementById('game-screen'),
    resultScreen: document.getElementById('result-screen'),
    topbarRoundInfo: document.getElementById('topbar-round-info'),
    roomPill: document.getElementById('room-pill'),
    roundPill: document.getElementById('round-pill'),
    platePill: document.getElementById('plate-pill'),
    btnIngameSettings: document.getElementById('btn-ingame-settings'),
    btnBackHome: document.getElementById('btn-back-home'),

    homeHighscoreValue: document.getElementById('home-highscore-value'),
    btnNewGame: document.getElementById('btn-new-game'),
    btnContinueGame: document.getElementById('btn-continue-game'),
    continueSubtext: document.getElementById('continue-subtext'),
    btnMultiplayer: document.getElementById('btn-multiplayer'),
    btnTutorialSettings: document.getElementById('btn-tutorial-settings'),
    btnInstallPwa: document.getElementById('btn-install-pwa'),

    aiPanel: document.getElementById('ai-panel'),
    aiAvatar: document.getElementById('ai-avatar'),
    aiName: document.getElementById('ai-name'),
    aiTurnBadge: document.getElementById('ai-turn-badge'),
    aiStatusTags: document.getElementById('ai-status-tags'),
    aiViews: document.getElementById('ai-views'),
    aiCombo: document.getElementById('ai-combo'),
    aiHpBar: document.getElementById('ai-hp-bar'),
    aiHpText: document.getElementById('ai-hp-text'),
    aiItemsGrid: document.getElementById('ai-items-grid'),

    playerPanel: document.getElementById('player-panel'),
    playerAvatar: document.getElementById('player-avatar'),
    playerName: document.getElementById('player-name'),
    playerTurnBadge: document.getElementById('player-turn-badge'),
    playerStatusTags: document.getElementById('player-status-tags'),
    playerViews: document.getElementById('player-views'),
    playerCombo: document.getElementById('player-combo'),
    playerHpBar: document.getElementById('player-hp-bar'),
    playerHpText: document.getElementById('player-hp-text'),
    playerItemsGrid: document.getElementById('player-items-grid'),

    directorMessage: document.getElementById('director-message'),
    chiliOilBadge: document.getElementById('chili-oil-badge'),
    plateSpicyEmoji: document.getElementById('plate-spicy-emoji'),
    plateTastyEmoji: document.getElementById('plate-tasty-emoji'),
    remainingSpicy: document.getElementById('remaining-spicy'),
    remainingTasty: document.getElementById('remaining-tasty'),
    remainingTotal: document.getElementById('remaining-total'),
    mpTurnTimerWrap: document.getElementById('mp-turn-timer-wrap'),
    mpTimerLabel: document.getElementById('mp-timer-label'),
    mpTimerSeconds: document.getElementById('mp-timer-seconds'),
    mpTimerFill: document.getElementById('mp-timer-fill'),
    mpDisconnectBanner: document.getElementById('mp-disconnect-banner'),
    mpDisconnectSeconds: document.getElementById('mp-disconnect-seconds'),
    turntableStage: document.getElementById('turntable-stage'),
    clocheCover: document.getElementById('cloche-cover'),
    clocheLabel: document.getElementById('cloche-label'),
    dishQueue: document.getElementById('dish-queue'),
    stageFxLayer: document.getElementById('stage-fx-layer'),

    btnEatSelf: document.getElementById('btn-eat-self'),
    btnFeedOpponent: document.getElementById('btn-feed-opponent'),

    modalSettings: document.getElementById('modal-settings'),
    btnCloseSettings: document.getElementById('btn-close-settings'),
    tabBtnTutorial: document.getElementById('tab-btn-tutorial'),
    tabBtnSettings: document.getElementById('tab-btn-settings'),
    tabBtnAbout: document.getElementById('tab-btn-about'),
    tabPanelTutorial: document.getElementById('tab-panel-tutorial'),
    tabPanelSettings: document.getElementById('tab-panel-settings'),
    tabPanelAbout: document.getElementById('tab-panel-about'),
    tutorialItemsList: document.getElementById('tutorial-items-list'),
    sliderBgm: document.getElementById('slider-bgm'),
    sliderSfx: document.getElementById('slider-sfx'),
    bgmVolumeLabel: document.getElementById('bgm-volume-label'),
    sfxVolumeLabel: document.getElementById('sfx-volume-label'),
    btnMuteBgm: document.getElementById('btn-mute-bgm'),
    btnMuteSfx: document.getElementById('btn-mute-sfx'),
    btnShareGame: document.getElementById('btn-share-game'),

    modalChopsticks: document.getElementById('modal-chopsticks'),
    btnCancelChopsticks: document.getElementById('btn-cancel-chopsticks'),
    chopsticksChoices: document.getElementById('chopsticks-choices'),

    modalMultiplayer: document.getElementById('modal-multiplayer'),
    btnCloseMp: document.getElementById('btn-close-mp'),
    mpJoinPanel: document.getElementById('mp-join-panel'),
    mpWaitingPanel: document.getElementById('mp-waiting-panel'),
    mpNicknameInput: document.getElementById('mp-nickname-input'),
    mpRoomInput: document.getElementById('mp-room-input'),
    btnMpRandomName: document.getElementById('btn-mp-random-name'),
    btnMpRandomRoom: document.getElementById('btn-mp-random-room'),
    mpLobbyError: document.getElementById('mp-lobby-error'),
    btnMpConnect: document.getElementById('btn-mp-connect'),
    mpWaitingRoomCode: document.getElementById('mp-waiting-room-code'),
    btnMpCopyCode: document.getElementById('btn-mp-copy-code'),
    btnMpCopyLink: document.getElementById('btn-mp-copy-link'),
    btnMpCancelWait: document.getElementById('btn-mp-cancel-wait'),

    resultBadge: document.getElementById('result-badge'),
    resultTitle: document.getElementById('result-title'),
    resultReason: document.getElementById('result-reason'),
    resultPlayerRole: document.getElementById('result-player-role'),
    resultAiRole: document.getElementById('result-ai-role'),
    resultPlayerViews: document.getElementById('result-player-views'),
    resultAiViews: document.getElementById('result-ai-views'),
    resultNewRecord: document.getElementById('result-new-record'),
    resultRematchStatus: document.getElementById('result-rematch-status'),
    resultReplayTitle: document.getElementById('result-replay-title'),
    resultReplaySub: document.getElementById('result-replay-sub'),
    statPlayerKoBonus: document.getElementById('stat-player-ko-bonus'),
    statAiKoBonus: document.getElementById('stat-ai-ko-bonus'),
    statPlayerMaxCombo: document.getElementById('stat-player-max-combo'),
    statAiMaxCombo: document.getElementById('stat-ai-max-combo'),
    statPlayerPlays: document.getElementById('stat-player-plays'),
    statAiPlays: document.getElementById('stat-ai-plays'),
    statPlayerItems: document.getElementById('stat-player-items'),
    statHighscore: document.getElementById('stat-highscore'),
    btnResultReplay: document.getElementById('btn-result-replay'),
    btnResultShare: document.getElementById('btn-result-share'),
    btnResultHome: document.getElementById('btn-result-home'),

    toastContainer: document.getElementById('toast-container'),
};

export function formatViews(n) {
    return Number(n || 0).toLocaleString('en-US');
}

export function showToast(message, durationMs = 2400) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    dom.toastContainer.appendChild(el);
    setTimeout(() => {
        el.remove();
    }, durationMs);
}

export function showStageFx(text, variant = 'info') {
    const el = document.createElement('div');
    el.className = `fx-popup fx-${variant}`;
    el.textContent = text;
    dom.stageFxLayer.replaceChildren(el);
    setTimeout(() => {
        if (el.parentNode === dom.stageFxLayer) {
            el.remove();
        }
    }, 1150);
}

export function setDirectorMessage(text) {
    dom.directorMessage.textContent = text;
}

export function showHomeScreen() {
    dom.homeScreen.classList.remove('hidden');
    dom.gameScreen.classList.add('hidden');
    dom.resultScreen.classList.add('hidden');
    dom.topbarRoundInfo.classList.add('hidden');
    dom.btnBackHome.classList.add('hidden');
    refreshHomeMenu();
}

export function showGameScreen() {
    dom.homeScreen.classList.add('hidden');
    dom.gameScreen.classList.remove('hidden');
    dom.resultScreen.classList.add('hidden');
    dom.topbarRoundInfo.classList.remove('hidden');
    dom.btnBackHome.classList.remove('hidden');
}

export function showResultScreen({ state, isWin, isTie, reason, isNewRecord, isMultiplayer = false }) {
    dom.homeScreen.classList.add('hidden');
    dom.gameScreen.classList.add('hidden');
    dom.resultScreen.classList.remove('hidden');
    dom.topbarRoundInfo.classList.add('hidden');
    dom.btnBackHome.classList.remove('hidden');

    if (isTie) {
        dom.resultBadge.textContent = isMultiplayer ? '🤝 雙人連線平手' : '🤝 平手加碼特別企劃';
        dom.resultTitle.textContent = '雙方觀看數完全平手！';
    } else if (isWin) {
        dom.resultBadge.textContent = isMultiplayer ? '🏆 雙人對決大獲全勝' : '🏆 企劃大獲全勝';
        dom.resultTitle.textContent = '恭喜成為本集《耐辣王》！';
    } else {
        dom.resultBadge.textContent = isMultiplayer ? '🌶️ 雙人對決惜敗' : '🌶️ 挑戰遺憾落敗';
        dom.resultTitle.textContent = `${state.ai.name}奪下本集《耐辣王》！`;
    }

    dom.resultPlayerRole.textContent = `🤩 ${state.player.name}`;
    dom.resultAiRole.textContent = `😎 ${state.ai.name}`;
    dom.resultReason.textContent = reason;
    dom.resultPlayerViews.textContent = formatViews(state.player.views);
    dom.resultAiViews.textContent = formatViews(state.ai.views);
    dom.resultNewRecord.classList.toggle('hidden', isMultiplayer || !isNewRecord);

    dom.statPlayerKoBonus.textContent = `+${formatViews(state.player.koBonusViews || 0)}`;
    dom.statAiKoBonus.textContent = `對手：+${formatViews(state.ai.koBonusViews || 0)}`;

    dom.statPlayerMaxCombo.textContent = `${getComboMultiplier(state.player.maxCombo || 0).toFixed(1)}x`;
    dom.statAiMaxCombo.textContent = `對手：${getComboMultiplier(state.ai.maxCombo || 0).toFixed(1)}x`;

    dom.statPlayerPlays.textContent = `${state.player.tastyEaten || 0} / ${state.player.spicyFedCount || 0}`;
    dom.statAiPlays.textContent = `對手：${state.ai.tastyEaten || 0} / ${state.ai.spicyFedCount || 0}`;

    dom.statPlayerItems.textContent = `${state.player.itemsUsed || 0} 次`;
    dom.statHighscore.textContent = isMultiplayer
        ? '多人連線對戰不計入單人最高分'
        : `最高紀錄：${formatViews(getHighScore())}`;

    dom.resultRematchStatus.classList.add('hidden');
    dom.resultRematchStatus.textContent = '';
    dom.btnResultReplay.disabled = false;
    if (isMultiplayer) {
        dom.resultReplayTitle.textContent = '再拍一集 (Rematch)';
        dom.resultReplaySub.textContent = '雙方同意即可立即重開 Round 1';
    } else {
        dom.resultReplayTitle.textContent = '再拍一集 (New Game)';
        dom.resultReplaySub.textContent = '立即重開 Round 1 挑戰更高觀看數';
    }
}

export function updateRematchUI({ selfReady, opponentReady, opponentConnected }) {
    if (!opponentConnected) {
        dom.resultRematchStatus.textContent = '⚠️ 對手已離開房間，請返回首頁或重新配對';
        dom.resultRematchStatus.classList.remove('hidden');
        dom.btnResultReplay.disabled = true;
        return;
    }
    if (selfReady && !opponentReady) {
        dom.resultRematchStatus.textContent = '⏳ 已送出再戰請求，等待對手確認中...';
        dom.resultRematchStatus.classList.remove('hidden');
        dom.btnResultReplay.disabled = true;
    } else if (!selfReady && opponentReady) {
        dom.resultRematchStatus.textContent = '🔥 對手已要求再拍一集！點擊下方按鈕立即開戰';
        dom.resultRematchStatus.classList.remove('hidden');
        dom.btnResultReplay.disabled = false;
    }
}

export function openMultiplayerModal() {
    dom.modalMultiplayer.classList.remove('hidden');
}

export function closeMultiplayerModal() {
    dom.modalMultiplayer.classList.add('hidden');
}

export function showMpJoinPanel() {
    dom.mpJoinPanel.classList.remove('hidden');
    dom.mpWaitingPanel.classList.add('hidden');
    dom.btnMpConnect.disabled = false;
}

export function showMpWaitingPanel(roomCode) {
    dom.mpJoinPanel.classList.add('hidden');
    dom.mpWaitingPanel.classList.remove('hidden');
    dom.mpWaitingRoomCode.textContent = roomCode;
}

export function setMpLobbyError(msg) {
    if (!msg) {
        dom.mpLobbyError.classList.add('hidden');
        dom.mpLobbyError.textContent = '';
        return;
    }
    dom.mpLobbyError.textContent = msg;
    dom.mpLobbyError.classList.remove('hidden');
}

export function updateMpTurnTimer(secondsLeft, isPlayerTurn, maxSeconds = 40) {
    const clamped = Math.max(0, Math.min(maxSeconds, Math.ceil(secondsLeft)));
    const pct = Math.max(0, Math.min(100, (secondsLeft / maxSeconds) * 100));
    dom.mpTurnTimerWrap.classList.remove('hidden');
    dom.mpTurnTimerWrap.classList.toggle('is-urgent', clamped <= 10);
    dom.mpTimerLabel.textContent = isPlayerTurn ? '⏱️ 你的回合倒數' : '⏱️ 對手思考倒數';
    dom.mpTimerSeconds.textContent = `${clamped}s`;
    dom.mpTimerFill.style.width = `${pct}%`;
}

export function hideMpTurnTimer() {
    dom.mpTurnTimerWrap.classList.add('hidden');
}

export function updateMpDisconnectBanner(secondsLeft) {
    const clamped = Math.max(0, Math.ceil(secondsLeft));
    dom.mpDisconnectSeconds.textContent = String(clamped);
    dom.mpDisconnectBanner.classList.remove('hidden');
}

export function hideMpDisconnectBanner() {
    dom.mpDisconnectBanner.classList.add('hidden');
}

export function refreshHomeMenu() {
    dom.homeHighscoreValue.textContent = formatViews(getHighScore());

    const saved = loadSavedGameState();
    if (saved) {
        dom.btnContinueGame.disabled = false;
        dom.continueSubtext.textContent = `Round ${saved.round} - 觀看數 ${formatViews(saved.player.views)}`;
    } else {
        dom.btnContinueGame.disabled = true;
        dom.continueSubtext.textContent = '尚無進行中的存檔';
    }
}

export function renderTutorialItemsCatalog() {
    const fragment = document.createDocumentFragment();
    for (const item of Object.values(ITEM_DEFS)) {
        const card = document.createElement('div');
        card.className = 'tutorial-item-card';

        const emoji = document.createElement('span');
        emoji.className = 'tutorial-item-emoji';
        emoji.textContent = item.emoji;

        const info = document.createElement('div');
        const name = document.createElement('div');
        name.className = 'tutorial-item-name';
        name.textContent = item.name;
        const desc = document.createElement('div');
        desc.className = 'tutorial-item-desc';
        desc.textContent = item.desc;

        info.append(name, desc);
        card.append(emoji, info);
        fragment.appendChild(card);
    }
    dom.tutorialItemsList.replaceChildren(fragment);
}

export function syncSettingsModalUI(settings) {
    const bgmPct = Math.round(settings.bgmVolume * 100);
    const sfxPct = Math.round(settings.sfxVolume * 100);
    dom.sliderBgm.value = String(bgmPct);
    dom.sliderSfx.value = String(sfxPct);
    dom.bgmVolumeLabel.textContent = `${bgmPct}%`;
    dom.sfxVolumeLabel.textContent = `${sfxPct}%`;

    dom.btnMuteBgm.textContent = settings.bgmMuted ? '🔇 已靜音' : '🔊 開啟';
    dom.btnMuteBgm.classList.toggle('muted', Boolean(settings.bgmMuted));

    dom.btnMuteSfx.textContent = settings.sfxMuted ? '🔇 已靜音' : '🔊 開啟';
    dom.btnMuteSfx.classList.toggle('muted', Boolean(settings.sfxMuted));
}

export function openSettingsModal(defaultTab = 'tutorial') {
    switchSettingsTab(defaultTab);
    dom.modalSettings.classList.remove('hidden');
}

export function closeSettingsModal() {
    dom.modalSettings.classList.add('hidden');
}

export function switchSettingsTab(tab) {
    const isTutorial = tab === 'tutorial';
    const isSettings = tab === 'settings';
    const isAbout = tab === 'about';

    dom.tabBtnTutorial.classList.toggle('active', isTutorial);
    dom.tabBtnSettings.classList.toggle('active', isSettings);
    dom.tabBtnAbout.classList.toggle('active', isAbout);

    dom.tabBtnTutorial.setAttribute('aria-selected', String(isTutorial));
    dom.tabBtnSettings.setAttribute('aria-selected', String(isSettings));
    dom.tabBtnAbout.setAttribute('aria-selected', String(isAbout));

    dom.tabPanelTutorial.classList.toggle('hidden', !isTutorial);
    dom.tabPanelSettings.classList.toggle('hidden', !isSettings);
    dom.tabPanelAbout.classList.toggle('hidden', !isAbout);
}

function getParticipantAvatar(participant, isAi) {
    if (participant.isFrozen) return '🥶';
    if (participant.hp <= 0) return '🥵';
    if (participant.hp <= 1) return '😰';
    if (participant.combo >= 2) return '🤑';
    return isAi ? '😎' : '🤩';
}

function renderHpBar(container, hp, maxHp) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < maxHp; i++) {
        const pip = document.createElement('div');
        pip.className = 'hp-pip';
        if (i < hp) {
            pip.classList.add('filled');
            if (hp <= 2) pip.classList.add('low');
        }
        frag.appendChild(pip);
    }
    container.replaceChildren(frag);
}

function renderStatusTags(container, participant, round) {
    const frag = document.createDocumentFragment();
    if (participant.isFrozen) {
        const tag = document.createElement('span');
        tag.className = 'status-tag tag-frozen';
        tag.textContent = '❄️ 凍結中 (下回合跳過)';
        frag.appendChild(tag);
    }
    if (round === 3 && participant.noWaterBan) {
        const tag = document.createElement('span');
        tag.className = 'status-tag tag-ban';
        tag.textContent = '🚫 禁水令 (鮮奶永久失效)';
        frag.appendChild(tag);
    }
    container.replaceChildren(frag);
}

function renderItemsRow(container, participant, isPlayer, state, onUsePlayerItem) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < MAX_ITEMS; i++) {
        const itemId = participant.items[i];
        if (!itemId) {
            const empty = document.createElement('div');
            empty.className = 'item-slot empty';
            empty.textContent = '—';
            frag.appendChild(empty);
            continue;
        }

        const def = ITEM_DEFS[itemId];
        if (isPlayer) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'item-slot item-slot-btn';
            const usable =
                state.phase === 'playing' &&
                !state.isAnimating &&
                state.turn === 'player' &&
                canUseItem(state, 'player', itemId);
            btn.disabled = !usable;
            btn.title = `${def.name}：${def.desc}`;

            const em = document.createElement('span');
            em.className = 'item-emoji';
            em.textContent = def.emoji;
            const nm = document.createElement('span');
            nm.className = 'item-name';
            nm.textContent = def.name;

            btn.append(em, nm);
            btn.addEventListener('click', () => onUsePlayerItem(i));
            frag.appendChild(btn);
        } else {
            const box = document.createElement('button');
            box.type = 'button';
            box.className = 'item-slot item-slot-ai';
            box.title = `${def.name}：${def.desc}`;
            box.setAttribute('aria-label', `對手道具：${def.name}`);

            const em = document.createElement('span');
            em.className = 'item-emoji';
            em.textContent = def.emoji;
            const nm = document.createElement('span');
            nm.className = 'item-name';
            nm.textContent = def.name;

            box.append(em, nm);
            box.addEventListener('click', () => {
                showToast(`對手道具：${def.emoji} ${def.name} — ${def.shortDesc}`, 2200);
            });
            frag.appendChild(box);
        }
    }
    container.replaceChildren(frag);
}

export function renderGame(state, onUsePlayerItem, revealAll = false, roomCode = '') {
    const cfg = ROUND_CONFIGS[state.round];
    if (state.isMultiplayer && roomCode) {
        dom.roomPill.textContent = `房號 ${roomCode}`;
        dom.roomPill.classList.remove('hidden');
    } else {
        dom.roomPill.classList.add('hidden');
    }
    dom.roundPill.textContent = `Round ${state.round}/3 · ${cfg.dishName}`;
    dom.platePill.textContent = `第 ${state.plateCount} / ${MAX_PLATES_PER_ROUND} 盤`;

    // AI / 對手面板
    dom.aiName.textContent = state.ai.name;
    dom.aiAvatar.textContent = getParticipantAvatar(state.ai, true);
    dom.aiViews.textContent = formatViews(state.ai.views);
    const aiMult = getComboMultiplier(state.ai.combo);
    dom.aiCombo.textContent = `${aiMult.toFixed(1)}x`;
    dom.aiCombo.classList.toggle('combo-hot', state.ai.combo >= 1);
    dom.aiHpText.textContent = `${state.ai.hp} / ${state.ai.maxHp}`;
    renderHpBar(dom.aiHpBar, state.ai.hp, state.ai.maxHp);
    renderStatusTags(dom.aiStatusTags, state.ai, state.round);
    dom.aiPanel.classList.toggle('is-active-turn', state.turn === 'ai' && state.phase === 'playing');
    dom.aiPanel.classList.toggle('is-frozen', state.ai.isFrozen);
    dom.aiTurnBadge.classList.toggle('hidden', state.turn !== 'ai');
    renderItemsRow(dom.aiItemsGrid, state.ai, false, state, onUsePlayerItem);

    // 玩家面板
    dom.playerName.textContent = state.player.name;
    dom.playerAvatar.textContent = getParticipantAvatar(state.player, false);
    dom.playerViews.textContent = formatViews(state.player.views);
    const playerMult = getComboMultiplier(state.player.combo);
    dom.playerCombo.textContent = `${playerMult.toFixed(1)}x`;
    dom.playerCombo.classList.toggle('combo-hot', state.player.combo >= 1);
    dom.playerHpText.textContent = `${state.player.hp} / ${state.player.maxHp}`;
    renderHpBar(dom.playerHpBar, state.player.hp, state.player.maxHp);
    renderStatusTags(dom.playerStatusTags, state.player, state.round);
    dom.playerPanel.classList.toggle('is-active-turn', state.turn === 'player' && state.phase === 'playing');
    dom.playerPanel.classList.toggle('is-frozen', state.player.isFrozen);
    dom.playerTurnBadge.classList.toggle('hidden', state.turn !== 'player');
    renderItemsRow(dom.playerItemsGrid, state.player, true, state, onUsePlayerItem);

    // 中央盤面計數（多人模式採用 Server 裁剪後的公開計數，避免洩漏調料粉反轉）
    let spicyLeft = 0;
    let tastyLeft = 0;
    if (state.isMultiplayer && !revealAll) {
        spicyLeft = state.publicRemainingSpicy ?? 0;
        tastyLeft = state.publicRemainingTasty ?? 0;
    } else {
        for (const d of state.queue) {
            if (d === 'spicy') spicyLeft++;
            else tastyLeft++;
        }
    }
    dom.plateSpicyEmoji.textContent = cfg.spicyEmoji;
    dom.plateTastyEmoji.textContent = cfg.tastyEmoji;
    dom.remainingSpicy.textContent = String(spicyLeft);
    dom.remainingTasty.textContent = String(tastyLeft);
    dom.remainingTotal.textContent = String(state.queue.length);
    dom.chiliOilBadge.classList.toggle('hidden', state.spicyMultiplier <= 1);

    // 料理佇列節點
    const queueFrag = document.createDocumentFragment();
    state.queue.forEach((dishType, idx) => {
        const node = document.createElement('div');
        node.className = 'dish-node';
        if (idx === 0 && !revealAll) node.classList.add('is-next');

        const idxLabel = document.createElement('span');
        idxLabel.className = 'dish-index';
        idxLabel.textContent = `#${idx + 1}`;

        const icon = document.createElement('span');
        icon.className = 'dish-icon';

        const hintTag = document.createElement('span');
        hintTag.className = 'dish-hint-tag';

        const playerHint = state.player.hints?.[idx];
        const visibleType = revealAll ? dishType : playerHint;

        if (visibleType === 'spicy') {
            node.classList.add('revealed-spicy');
            icon.textContent = cfg.spicyEmoji;
            hintTag.classList.add('hint-spicy');
            hintTag.textContent = '超辣';
        } else if (visibleType === 'tasty') {
            node.classList.add('revealed-tasty');
            icon.textContent = cfg.tastyEmoji;
            hintTag.classList.add('hint-tasty');
            hintTag.textContent = '美味';
        } else {
            icon.textContent = cfg.dishEmoji;
            hintTag.classList.add('hint-unknown');
            hintTag.textContent = idx === 0 ? '下一口' : '未知';
        }

        node.append(idxLabel, icon, hintTag);
        queueFrag.appendChild(node);
    });
    dom.dishQueue.replaceChildren(queueFrag);

    // 主行動按鈕鎖定
    const canAct = state.phase === 'playing' && !state.isAnimating && state.turn === 'player' && state.queue.length > 0;
    dom.btnEatSelf.disabled = !canAct;
    dom.btnFeedOpponent.disabled = !canAct;
}

export function openChopsticksModal(state, onSelectTarget) {
    const stealableSet = new Set(getStealableIndices(state, 'player'));
    const frag = document.createDocumentFragment();

    state.ai.items.forEach((itemId, idx) => {
        const def = ITEM_DEFS[itemId];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chopstick-option';
        btn.disabled = !stealableSet.has(idx);

        const emoji = document.createElement('span');
        emoji.style.fontSize = '1.5rem';
        emoji.textContent = def.emoji;

        const body = document.createElement('div');
        const title = document.createElement('div');
        title.style.fontWeight = '800';
        title.style.fontSize = '0.9rem';
        title.textContent = def.name;
        const sub = document.createElement('div');
        sub.style.fontSize = '0.75rem';
        sub.style.color = 'var(--text-muted)';
        sub.textContent = stealableSet.has(idx) ? def.shortDesc : '目前條件不符，無法偷取發動';

        body.append(title, sub);
        btn.append(emoji, body);
        btn.addEventListener('click', () => {
            closeChopsticksModal();
            onSelectTarget(idx);
        });
        frag.appendChild(btn);
    });

    dom.chopsticksChoices.replaceChildren(frag);
    dom.modalChopsticks.classList.remove('hidden');
}

export function closeChopsticksModal() {
    dom.modalChopsticks.classList.add('hidden');
}
