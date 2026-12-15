import * as THREE from 'three';
import './UI.css'
import { isUnlocked } from './ProgressManager.js'

function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    Object.assign(node, props);
    for (const child of children) node.append(child);
    return node;
}

class UI {
    constructor(actions) {
        this.actions = actions;
        this.device = actions.initialDevice || 'keyboard';
        this.currentState = null;
        this.selectedButton = null;
        this.levelGrid = el('div', { className: 'level-grid' });
        this.screens = {
            menu: el('div', { className: 'overlay' }, [
                el('h1', { textContent: '门' }),
                el('button', { textContent: '开始游戏', onclick: actions.selectLevel }),
                el('button', { textContent: '设置', onclick: actions.openSettings }),
                el('button', { textContent: '操作说明', onclick: actions.guide }),
            ]),
            levelSelect: el('div', { className: 'overlay' }, [
                el('h2', { textContent: '选择关卡' }),
                this.levelGrid,
                el('div', { className: 'row' }, [
                    el('button', { className: 'secondary', textContent: '返回', onclick: actions.backToMenu }),
                    el('button', { className: 'secondary', textContent: '清除进度', onclick: actions.clearProgress }),
                ]),
            ]),
            settings: el('div', { className: 'overlay' }, [
                el('h2', { textContent: '设置' }),
                el('div', { className: 'settings-label', textContent: '控制设备' }),
                el('div', { className: 'row' }, [
                    this.kbDeviceBtn = el('button', {
                        textContent: '键盘与鼠标',
                        onclick: () => actions.setDevice('keyboard'),
                    }),
                    this.gpDeviceBtn = el('button', {
                        textContent: '手柄控制器',
                        onclick: () => actions.setDevice('gamepad'),
                    }),
                ]),
                this.gamepadStatusEl = el('div', { className: 'settings-hint' }),
                el('div', { className: 'settings-label', textContent: '声音' }),
                el('div', { className: 'row' }, [
                    this.bgmBtn = el('button', { onclick: actions.toggleBgm }),
                    this.sfxBtn = el('button', { onclick: actions.toggleSfx }),
                ]),
                el('button', { className: 'secondary', textContent: '返回', onclick: actions.backFromSettings }),
            ]),
            paused: el('div', { className: 'overlay' }, [
                el('h2', { textContent: '已暂停' }),
                el('button', { textContent: '继续', onclick: actions.resume }),
                el('button', { textContent: '设置', onclick: actions.openSettings }),
                // this.cancelButton = el('button', { textContent: '撤销上一轮', onclick: actions.cancel }),
                // this.retryButton = el('button', { textContent: '重试本轮', onclick: actions.retry }),
                el('button', { textContent: '返回选关', onclick: actions.selectLevel }),
            ]),
            win: el('div', { className: 'overlay' }, [
                el('h2', { textContent: '通关！' }),
                el('button', { textContent: '再玩一次', onclick: actions.restart }),
                this.nextButton = el('button', { textContent: '下一关', onclick: actions.nextLevel }),
                el('button', { textContent: '返回选关', onclick: actions.selectLevel }),
            ]),
            lose: el('div', { className: 'overlay' }, [
                el('h2', { textContent: '失败！' }),
                el('button', { textContent: '重试最后一轮', onclick: actions.retry }),
                el('button', { textContent: '返回选关', onclick: actions.selectLevel }),
            ]),
            playing: el('div', { className: 'hud' }),
            guide: el('div', { className: 'overlay' }, [
                el('h1', {}, ['操作说明']),
                el('p', {}, ['游戏中，玩家需要在有限的回合内到达告示牌标识的终点。', el('br'),
                    '每个回合中，玩家的行为都将被 NPC 记录。下一回合中，NPC 将模仿玩家在上一回合的行为。', el('br'),
                    '当玩家或模仿玩家的 NPC 持续处于某个颜色的压力机关上时，对应颜色的门将会开启。玩家或 NPC 离开机关时，对应颜色的门将会关闭。', el('br'),
                    '当玩家或模仿玩家的 NPC 持有钥匙时，可以消耗钥匙开启任意一扇和钥匙颜色相同的门。玩家不能拾取在本回合将要被 NPC 拾取的钥匙。', el('br'),
                    '灵活运用游戏机制，解开谜题，开启抵达终点的道路吧！', el('br'),
                ]),
                el('button', { textContent: '返回', onclick: actions.backToMenu }),
            ]),
        };

        for (const screen of Object.values(this.screens)) {
            document.body.append(screen);
        }
        this.setAudioState(actions.initialBgm ?? true, actions.initialSfx ?? true);
        this.setDevice(this.device);
    }

    show(state) {
        this.currentState = state;
        for (const [name, screen] of Object.entries(this.screens)) {
            screen.classList.toggle('hidden', name !== state);
        }
        if (state === 'settings') this.refreshGamepadStatus();
        if (this.device === 'gamepad') {
            const defaultBtn = state === 'settings' ? this.gpDeviceBtn : (this.getSelectableButtons()[0] ?? null);
            this.setSelected(defaultBtn);
        } else {
            this.setSelected(null);
        }
    }

    setAudioState(bgmEnabled, sfxEnabled) {
        this.bgmBtn.textContent = `音乐：${bgmEnabled ? '开' : '关'}`;
        this.bgmBtn.classList.toggle('active-option', bgmEnabled);
        this.sfxBtn.textContent = `音效：${sfxEnabled ? '开' : '关'}`;
        this.sfxBtn.classList.toggle('active-option', sfxEnabled);
    }

    setDevice(device) {
        this.device = device;
        document.body.classList.toggle('input-gamepad', device === 'gamepad');
        this.kbDeviceBtn.classList.toggle('active-option', device === 'keyboard');
        this.gpDeviceBtn.classList.toggle('active-option', device === 'gamepad');
        if (device === 'gamepad') {
            const defaultBtn = this.currentState === 'settings' ? this.gpDeviceBtn : (this.getSelectableButtons()[0] ?? null);
            this.setSelected(defaultBtn);
        } else {
            this.setSelected(null);
        }
    }

    refreshGamepadStatus() {
        const gps = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
        const text = gps.length
            ? `已检测到手柄：${gps[0].id}`
            : '未检测到手柄（连接后请按手柄任意键唤醒）';
        if (this.gamepadStatusEl.textContent !== text) {
            this.gamepadStatusEl.textContent = text;
        }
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
                button.append(el('span', { className: 'level-badge', textContent: '√' }));
            }
            return button;
        });
        this.levelGrid.replaceChildren(...buttons);
    }

    setNextLevelAvailable(available) {
        this.nextButton.classList.toggle('hidden', !available);
    }

    setHudText(text, id) {
        this.screens.playing.textContent = text;
    }
}

export { UI };
