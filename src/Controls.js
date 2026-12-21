// 统一键位与文案配置（InputHandler / LevelManager / UI 全部从此读取）
export const CONTROLS = Object.freeze({
    primary: {
        code: 'Space',
        gpButton: 0, // A
        label: { keyboard: 'Space', gamepad: 'A' },
    },
    endRound: {
        code: 'KeyE',
        gpButton: 2, // X
        label: { keyboard: 'E', gamepad: 'X' },
    },
    rewind: {
        code: 'KeyR',
        gpButton: 1, // B
        label: { keyboard: 'R', gamepad: 'B' },
    },
    pause: {
        code: 'Escape',
        gpButton: 9, // Start
        label: { keyboard: 'Esc', gamepad: 'Start' },
    },
    move: {
        label: { keyboard: 'WASD', gamepad: '左摇杆 / 十字键' },
    },
    look: {
        label: { keyboard: '鼠标', gamepad: '右摇杆' },
    },
    zoom: {
        label: { keyboard: '鼠标滚轮', gamepad: 'LB / RB' },
    },
});

export function getKeyLabel(action, device = 'keyboard') {
    const entry = CONTROLS[action];
    if (!entry) return '';
    return entry.label[device === 'gamepad' ? 'gamepad' : 'keyboard'];
}
