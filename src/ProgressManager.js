const STORAGE_KEY = 'replay-game-progress'; 

export function loadProgress() {
    try {
        const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
        if (data && Array.isArray(data.completed)) {
            return {
                completed: new Set(data.completed),
                unlockAll: Boolean(data.unlockAll),
            };
        }
    } catch { }
    return { completed: new Set(), unlockAll: false };
}

export function saveProgress(progress) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
            completed: [...progress.completed],
            unlockAll: Boolean(progress.unlockAll),
        }));
    } catch { }
}

export function clearProgress(progress) {
    progress.completed.clear();
    saveProgress(progress);
}

export function setUnlockAll(progress, enabled) {
    progress.unlockAll = Boolean(enabled);
    saveProgress(progress);
}

export function isUnlocked(levels, index, progress) {
    return Boolean(progress.unlockAll) || index == 0 || progress.completed.has(levels[index - 1].id);
}

