import './UI.css';
import { isUnlocked } from './ProgressManager.js';
import { getKeyLabel } from './Controls.js';

function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    Object.assign(node, props);
    for (const child of children) node.append(child);
    return node;
}

const SNOWMAN_SVG = `
<svg viewBox="0 0 24 28" width="18" height="21" aria-hidden="true">
  <rect x="6" y="1" width="12" height="3.5" rx="1.2" fill="#234"/>
  <rect x="4" y="4.2" width="16" height="1.8" rx="0.9" fill="#234"/>
  <circle cx="12" cy="10.2" r="4.6" fill="currentColor"/>
  <circle cx="10.4" cy="9.4" r="0.8" fill="#234"/>
  <circle cx="13.6" cy="9.4" r="0.8" fill="#234"/>
  <polygon points="12,10.5 16,11.3 12,12.1" fill="#f97316"/>
  <circle cx="12" cy="20.2" r="6.6" fill="currentColor"/>
  <circle cx="12" cy="18.2" r="0.85" fill="#234"/>
  <circle cx="12" cy="21.2" r="0.85" fill="#234"/>
</svg>`;

function keyChip(keyText, descText) {
    return el('span', { className: 'hud-key-item' }, [
        el('kbd', { textContent: keyText }),
        el('span', { textContent: descText }),
    ]);
}

function makeGamepadFooter() {
    return el('div', { className: 'menu-footer-hint' }, [
        keyChip('左摇杆 / 十字键', '选择'),
        keyChip('A', '确认'),
        keyChip('B', '返回'),
    ]);
}

class UI {
    constructor(actions) {
        this.actions = actions;
        this.device = actions.initialDevice || 'keyboard';
        this.currentState = null;
        this.selectedButton = null;
        this.loadingFadingOut = false;
        this.lastHudCache = { rounds: '', keysBar: '', prompt: '' };
        this.levelGrid = el('div', { className: 'level-grid' });
        this.guideControlsEl = el('div', { className: 'guide-controls' });

        // HUD 三区：左上状态卡 / 右上极简暂停角标 / 底部按状态动态引导
        this.hudLevelEl = el('div', { className: 'hud-level-name' });
        this.hudRoundsEl = el('div', { className: 'hud-rounds' });
        this.hudTimerEl = el('div', { className: 'hud-timer' });
        this.hudKeysEl = el('div', { className: 'hud-keys hidden' });
        this.hudPauseHintEl = el('div', { className: 'hud-pause-hint' });
        this.hudPromptEl = el('div', { className: 'hud-prompt hidden' });

        const hudLayer = el('div', { className: 'hud-layer' }, [
            el('div', { className: 'hud-status' }, [
                this.hudLevelEl,
                this.hudRoundsEl,
                el('div', { className: 'hud-meta-row' }, [
                    this.hudTimerEl,
                    this.hudKeysEl,
                ]),
            ]),
            this.hudPauseHintEl,
            this.hudPromptEl,
        ]);

        this.screens = {
            loading: el('div', { className: 'overlay loading-screen' }, [
                el('div', { className: 'loading-card' }, [
                    el('h1', { className: 'loading-title', textContent: '（一个精妙的标题）' }),
                    el('div', { className: 'loading-bar-track' }, [
                        this.loadingBarFill = el('div', { className: 'loading-bar-fill' }),
                    ]),
                    el('div', { className: 'loading-meta' }, [
                        this.loadingStatusEl = el('span', { className: 'loading-status', textContent: '正在加载场景资源…' }),
                        this.loadingPercentEl = el('span', { className: 'loading-percent', textContent: '0%' }),
                    ]),
                    this.loadingTipEl = el('div', { className: 'loading-tip hidden' }),
                    this.loadingRetryBtn = el('button', {
                        className: 'loading-retry hidden',
                        textContent: '重试加载',
                        onclick: actions.retryLoad,
                    }),
                ]),
                makeGamepadFooter(),
            ]),
            menu: el('div', { className: 'overlay' }, [
                el('h1', { textContent: '（一个精妙的标题）' }),
                el('button', { textContent: '开始游戏', onclick: actions.selectLevel }),
                el('button', { textContent: '设置', onclick: actions.openSettings }),
                el('button', { textContent: '操作说明', onclick: actions.guide }),
                makeGamepadFooter(),
            ]),
            levelSelect: el('div', { className: 'overlay' }, [
                el('h2', { textContent: '选择关卡' }),
                this.levelGrid,
                el('div', { className: 'row' }, [
                    el('button', { className: 'secondary', textContent: '返回', onclick: actions.backToMenu }),
                    el('button', { className: 'secondary', textContent: '清除进度', onclick: actions.clearProgress }),
                ]),
                makeGamepadFooter(),
            ]),
            settings: el('div', { className: 'overlay' }, [
                el('h2', { textContent: '设置' }),
                el('div', { className: 'settings-label', textContent: '声音' }),
                el('div', { className: 'row' }, [
                    this.bgmBtn = el('button', { onclick: actions.toggleBgm }),
                    this.sfxBtn = el('button', { onclick: actions.toggleSfx }),
                ]),
                el('div', { className: 'settings-label', textContent: '关卡' }),
                this.unlockAllBtn = el('button', { onclick: actions.toggleUnlockAll }),
                el('button', { className: 'secondary', textContent: '返回', onclick: actions.backFromSettings }),
                makeGamepadFooter(),
            ]),
            paused: el('div', { className: 'overlay' }, [
                el('h2', { textContent: '已暂停' }),
                el('button', { textContent: '继续', onclick: actions.resume }),
                el('button', { textContent: '重新开始本关', onclick: actions.restart }),
                el('button', { textContent: '设置', onclick: actions.openSettings }),
                el('button', { textContent: '返回选关', onclick: actions.selectLevel }),
                makeGamepadFooter(),
            ]),
            win: el('div', { className: 'overlay' }, [
                el('h2', { textContent: '通关！' }),
                this.nextButton = el('button', { textContent: '下一关', onclick: actions.nextLevel }),
                el('button', { textContent: '再玩一次', onclick: actions.restart }),
                el('button', { textContent: '返回选关', onclick: actions.selectLevel }),
                makeGamepadFooter(),
            ]),
            lose: el('div', { className: 'overlay' }, [
                el('h2', { textContent: '失败！' }),
                el('button', { textContent: '重试最后一轮', onclick: actions.retry }),
                el('button', { textContent: '重新开始本关', onclick: actions.restart }),
                el('button', { textContent: '返回选关', onclick: actions.selectLevel }),
                makeGamepadFooter(),
            ]),
            playing: hudLayer,
            guide: el('div', { className: 'overlay' }, [
                el('h2', { textContent: '操作说明' }),
                el('p', {}, [
                    '在有限的回合内抵达终点告示牌。每回合的行动会被分身记录，并在后续回合重演。', el('br'),
                    '踩住彩色压力板可打开同色门（离开即关）；拾取钥匙可永久打开一扇金色门。无法拾取已被分身预定的钥匙。',
                ]),
                this.guideControlsEl,
                el('button', { textContent: '返回', onclick: actions.backToMenu }),
                makeGamepadFooter(),
            ]),
        };

        for (const screen of Object.values(this.screens)) {
            document.body.append(screen);
        }
        this.setAudioState(actions.initialBgm ?? true, actions.initialSfx ?? true);
        this.setUnlockAllState(actions.initialUnlockAll ?? false);
        this.setDevice(this.device);
    }

    show(state) {
        this.currentState = state;
        for (const [name, screen] of Object.entries(this.screens)) {
            if (name === 'loading' && this.loadingFadingOut && state !== 'loading') continue;
            screen.classList.toggle('hidden', name !== state);
        }
        if (this.device === 'gamepad') {
            this.setSelected(this.getSelectableButtons()[0] ?? null);
        } else {
            this.setSelected(null);
        }
    }

    updateLoading({ progress = 0, loadedCount = 0, totalCount = 0, failedItems = [], slow = false } = {}) {
        const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100);
        const hasError = failedItems.length > 0;

        this.loadingBarFill.style.width = `${pct}%`;
        this.loadingBarFill.classList.toggle('error', hasError);
        this.loadingPercentEl.textContent = `${pct}%`;

        if (hasError) {
            this.loadingStatusEl.textContent = `有 ${failedItems.length} 项资源加载失败`;
            this.loadingTipEl.textContent = `失败项：${failedItems.join('、')}，请检查网络后重试`;
            this.loadingTipEl.classList.remove('hidden');
            this.loadingRetryBtn.classList.remove('hidden');
            if (this.currentState === 'loading' && this.device === 'gamepad') {
                this.setSelected(this.loadingRetryBtn);
            }
        } else if (loadedCount >= totalCount && totalCount > 0) {
            this.loadingStatusEl.textContent = '场景准备就绪';
            this.loadingTipEl.classList.add('hidden');
            this.loadingRetryBtn.classList.add('hidden');
        } else {
            this.loadingStatusEl.textContent = `正在加载场景资源（${loadedCount}/${totalCount}）…`;
            if (slow) {
                this.loadingTipEl.textContent = '首次加载雪夜场景约 13 MB，请耐心稍候…';
                this.loadingTipEl.classList.remove('hidden');
            } else {
                this.loadingTipEl.classList.add('hidden');
            }
            this.loadingRetryBtn.classList.add('hidden');
        }
    }

    fadeOutLoading() {
        const screen = this.screens.loading;
        if (!screen || screen.classList.contains('hidden')) return;
        this.loadingFadingOut = true;
        screen.classList.add('fade-out');
        window.setTimeout(() => {
            this.loadingFadingOut = false;
            screen.classList.remove('fade-out');
            screen.classList.add('hidden');
        }, 400);
    }

    setAudioState(bgmEnabled, sfxEnabled) {
        this.bgmBtn.textContent = `音乐：${bgmEnabled ? '开' : '关'}`;
        this.bgmBtn.classList.toggle('active-option', bgmEnabled);
        this.sfxBtn.textContent = `音效：${sfxEnabled ? '开' : '关'}`;
        this.sfxBtn.classList.toggle('active-option', sfxEnabled);
    }

    setUnlockAllState(unlockAll) {
        this.unlockAllBtn.textContent = `解锁全部关卡：${unlockAll ? '开' : '关'}`;
        this.unlockAllBtn.classList.toggle('active-option', unlockAll);
    }

    setDevice(device) {
        this.device = device;
        document.body.classList.toggle('input-gamepad', device === 'gamepad');
        this.refreshGuideControls();
        if (device === 'gamepad') {
            this.setSelected(this.getSelectableButtons()[0] ?? null);
        } else {
            this.setSelected(null);
        }
    }

    refreshGuideControls() {
        const d = this.device;
        const rows = [
            [getKeyLabel('move', d), '移动角色'],
            [getKeyLabel('look', d), '转动视角'],
            [getKeyLabel('primary', d), '开始本回合 / 拾取钥匙 / 开门'],
            [getKeyLabel('endRound', d), '提前结束本回合'],
            [getKeyLabel('rewind', d), '重试本回合 / 撤销上一回合'],
            [getKeyLabel('pause', d), '暂停 / 继续'],
        ];
        this.guideControlsEl.replaceChildren(
            ...rows.map(([key, desc]) => el('div', { className: 'guide-control-row' }, [
                el('kbd', { textContent: key }),
                el('span', { textContent: desc }),
            ]))
        );
    }

    getSelectableButtons() {
        const screen = this.screens[this.currentState];
        if (!screen || this.currentState === 'playing') return [];
        return [...screen.querySelectorAll('button')].filter(
            btn => !btn.disabled && !btn.classList.contains('hidden')
        );
    }

    setSelected(btn) {
        if (this.selectedButton) this.selectedButton.classList.remove('selected');
        this.selectedButton = this.device === 'gamepad' ? btn : null;
        if (this.selectedButton) {
            this.selectedButton.classList.add('selected');
            this.selectedButton.scrollIntoView({ block: 'nearest' });
        }
    }

    moveSelection(dx, dy) {
        if (this.device !== 'gamepad') return;
        const buttons = this.getSelectableButtons();
        if (!buttons.length) return;
        if (!buttons.includes(this.selectedButton)) {
            this.setSelected(buttons[0]);
            return;
        }
        const cur = this.selectedButton.getBoundingClientRect();
        const cx = cur.left + cur.width / 2, cy = cur.top + cur.height / 2;
        let best = null, bestScore = Infinity;

        for (const btn of buttons) {
            if (btn === this.selectedButton) continue;
            const r = btn.getBoundingClientRect();
            const vx = (r.left + r.width / 2) - cx;
            const vy = (r.top + r.height / 2) - cy;

            if (dx !== 0) {
                if (Math.abs(vy) < cur.height * 0.75 && vx * dx > 4) {
                    const score = vx * dx;
                    if (score < bestScore) { bestScore = score; best = btn; }
                }
            } else if (dy !== 0) {
                if (vy * dy > cur.height * 0.5) {
                    const score = (vy * dy) * 4 + Math.abs(vx);
                    if (score < bestScore) { bestScore = score; best = btn; }
                }
            }
        }
        if (best) this.setSelected(best);
    }

    confirmSelection() {
        if (this.device !== 'gamepad') return;
        const buttons = this.getSelectableButtons();
        if (!buttons.length) return;
        const target = buttons.includes(this.selectedButton) ? this.selectedButton : buttons[0];
        target.click();
    }

    cancelSelection() {
        if (this.device !== 'gamepad') return;
        if (this.currentState === 'levelSelect' || this.currentState === 'guide') {
            this.actions.backToMenu();
        } else if (this.currentState === 'settings') {
            this.actions.backFromSettings();
        } else if (this.currentState === 'paused') {
            this.actions.resume();
        }
    }

    refreshLevelSelect(levels, progress) {
        const buttons = levels.map((level, index) => {
            const unlocked = isUnlocked(levels, index, progress);
            const completed = progress.completed.has(level.id);
            const button = el('button', {
                className: 'level-button' + (completed ? ' completed' : ''),
                disabled: !unlocked,
                title: unlocked ? level.name : '通关前一关后解锁',
                onclick: () => this.actions.startLevel(index),
            }, [
                el('span', { className: 'level-number', textContent: String(index + 1) }),
                el('span', { className: 'level-name', textContent: unlocked ? level.name : '未解锁' }),
            ]);
            if (completed) {
                button.append(el('span', { className: 'level-badge', textContent: '✓' }));
            }
            return button;
        });
        this.levelGrid.replaceChildren(...buttons);
    }

    setNextLevelAvailable(available) {
        this.nextButton.classList.toggle('hidden', !available);
    }

    updateHud({
        levelName,
        round,
        totalRounds,
        recording,
        remainingSec,
        keyCount,
        hasKeys,
        canPickKey,
        canOpenDoor,
        nearLockedKeyDoor,
        pointerLocked,
        entering = false,
    }) {
        if (this.hudLevelEl.textContent !== levelName) {
            this.hudLevelEl.textContent = levelName;
        }

        // 左上角：小雪人回合指示（已录分身 / 当前回合 / 剩余回合）
        const roundsKey = `${round}/${totalRounds}/${recording}`;
        if (this.lastHudCache.rounds !== roundsKey) {
            this.lastHudCache.rounds = roundsKey;
            const items = [];
            for (let i = 0; i < totalRounds; i++) {
                const stateClass = i < round ? 'used' : (i === round ? 'current' : 'remaining');
                const icon = el('span', {
                    className: `hud-snowman ${stateClass}`,
                    title: i < round ? '已记录分身' : (i === round ? '当前回合' : '剩余回合'),
                });
                icon.innerHTML = SNOWMAN_SVG;
                items.push(icon);
            }
            this.hudRoundsEl.replaceChildren(...items);
        }

        // 倒计时（等宽补零，不抖动）
        const clamped = Math.max(0, remainingSec);
        const timerText = `${clamped.toFixed(1).padStart(4, '0')}s`;
        if (this.hudTimerEl.textContent !== timerText) {
            this.hudTimerEl.textContent = timerText;
        }
        this.hudTimerEl.classList.toggle('urgent', recording && clamped <= 5);
        this.hudTimerEl.classList.toggle('idle', !recording);

        // 钥匙数（本关有钥匙时才显示）
        this.hudKeysEl.classList.toggle('hidden', !hasKeys);
        if (hasKeys) {
            const keyText = `钥匙 × ${keyCount}`;
            if (this.hudKeysEl.textContent !== keyText) {
                this.hudKeysEl.textContent = keyText;
            }
        }

        // 右上角：仅保留极简暂停角标
        const d = this.device;
        if (this.lastHudCache.keysBar !== d) {
            this.lastHudCache.keysBar = d;
            this.hudPauseHintEl.replaceChildren(keyChip(getKeyLabel('pause', d), '暂停'));
        }

        // 底部居中：完全按当前状态只展示必要引导
        const canCancel = !recording && round > 0;
        const promptKey = `${d}|${Boolean(entering)}|${recording}|${canCancel}|${Boolean(canPickKey)}|${Boolean(canOpenDoor)}|${Boolean(nearLockedKeyDoor)}|${Boolean(pointerLocked)}`;
        if (this.lastHudCache.prompt !== promptKey) {
            this.lastHudCache.prompt = promptKey;
            this.hudPromptEl.classList.remove('accent', 'subtle');
            if (entering) {
                this.hudPromptEl.classList.add('hidden');
                return;
            }
            if (!recording) {
                const nodes = [keyChip(getKeyLabel('primary', d), '开始本回合')];
                if (canCancel) nodes.push(keyChip(getKeyLabel('rewind', d), '撤销上一回合'));
                this.hudPromptEl.replaceChildren(...nodes);
            } else if (canPickKey) {
                this.hudPromptEl.replaceChildren(keyChip(getKeyLabel('primary', d), '拾取钥匙'));
                this.hudPromptEl.classList.add('accent');
            } else if (canOpenDoor) {
                this.hudPromptEl.replaceChildren(keyChip(getKeyLabel('primary', d), '开门'));
                this.hudPromptEl.classList.add('accent');
            } else if (nearLockedKeyDoor) {
                this.hudPromptEl.replaceChildren(el('span', { textContent: '需要钥匙开启' }));
                this.hudPromptEl.classList.add('subtle');
            } else if (d === 'keyboard' && !pointerLocked) {
                this.hudPromptEl.replaceChildren(el('span', { textContent: '点击画面控制视角' }));
                this.hudPromptEl.classList.add('subtle');
            } else {
                this.hudPromptEl.replaceChildren(
                    keyChip(getKeyLabel('endRound', d), '结束本轮'),
                    keyChip(getKeyLabel('rewind', d), '重试'),
                );
                this.hudPromptEl.classList.add('subtle');
            }
            this.hudPromptEl.classList.remove('hidden');
        }
    }
}

export { UI };
