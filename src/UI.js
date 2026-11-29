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
        this.levelGrid = el('div', { className: 'level-grid' });
        this.screens = {
            menu: el('div', { className: 'overlay' }, [
                el('h1', { textContent: '门' }),
                el('button', { textContent: '开始游戏', onclick: actions.selectLevel }),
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
            paused: el('div', { className: 'overlay' }, [
                el('h2', { textContent: '已暂停' }),
                el('button', { textContent: '继续', onclick: actions.resume }),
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
    }

    show(state) {
        for (const [name, screen] of Object.entries(this.screens)) {
            screen.classList.toggle('hidden', name !== state);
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