export default {
    levelName: "关卡 7",
    maxAgent: 2,
    maxRoundTime: 22,
    // 坐标 (x, z) 必须是 platformInterval 的整数倍
    platformInfo: [
        { x: -7, z: -7 },
        { x: 0, z: -7 },
        { x: 7, z: -7 },
        { x: -7, z: 0 },
        { x: 0, z: 0 },
        { x: 7, z: 0 },
        { x: -7, z: 7 },
        { x: 0, z: 7 },
        { x: 7, z: 7 },
    ],
    // u 和 v 是 platform 的索引，要求 u 和 v 在 x 方向或 z 方向上坐标相同
    // c 是 road 数目，允许 1 或 2 两种取值（也许之后会增加）
    roadInfo: [
        { u: 8, v: 7, c: 1 }, // 0: 敞开
        { u: 7, v: 6, c: 1 }, // 1: 敞开
        { u: 6, v: 3, c: 1 }, // 2: 敞开
        { u: 3, v: 4, c: 1 }, // 3: 蓝门
        { u: 8, v: 5, c: 1 }, // 4: 敞开
        { u: 5, v: 4, c: 1 }, // 5: 绿门
        { u: 5, v: 2, c: 1 }, // 6: 红门
        { u: 4, v: 1, c: 1 }, // 7: 红门 + 金门
    ],
    // i 是 door 所在 road 的索引（注意索引展开），d 是 door 在 road 的位置 [-1, 1]，
    // p 是开门需要的 pressure plate，p = -1 表示这扇门需要用钥匙打开，其他情况 p 是非负整数
    doorInfo: [
        { i: 3, d: 0, p: 0 },    // 蓝门 (3-4)
        { i: 5, d: 0, p: 1 },    // 绿门 (5-4)
        { i: 6, d: 0, p: 2 },    // 红门 (5-2)
        { i: 7, d: 0.5, p: 2 },  // 红门 (4-1)
        { i: 7, d: -0.5, p: -1 },// 金门 (4-1)
    ],
    // i 是 pressure plate 所在 platform 的索引，x 和 z 是其相对 platform 的坐标
    // 一个 pressure plate 可以对应多扇门（本质上允许 and 门，不允许 or 门）
    pressurePlateInfo: [
        { i: 6, x: 0, z: 0 }, // 0: 蓝板
        { i: 4, x: 0, z: 0 }, // 1: 绿板
        { i: 5, x: 0, z: 0 }, // 2: 红板
    ],
    // i 是 key 所在 platform 的索引，x 和 z 是其相对 platform 的坐标，y 默认为 1
    keyInfo: [
        { i: 2, x: 0, z: 0 },
    ],
    // i 是出生点/终点所在 platform 的索引，x 和 z 是其相对 platform 的坐标
    // 每一轮的出生点不同，避免重叠
    startPoint: [
        { i: 8, x: 0, z: 1.4, facing: Math.PI },
        { i: 8, x: -1, z: 1.4, facing: Math.PI },
        { i: 8, x: 1, z: 1.4, facing: Math.PI },
    ],
    endPoint: { i: 1, x: 0, z: 0, facing: Math.PI },
};
